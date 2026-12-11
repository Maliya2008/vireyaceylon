import express from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ALLOWED_IMAGE_EXT,
  MAX_IMAGE_BYTES,
  buildR2Key,
  detectVerifiedImageType,
  fetchPublishedSiteManifest,
  sanitizeR2Key,
  verifyFirebaseAdminRequest,
} from "./r2-auth.js";
import { getR2S3ConfigFromEnv, r2S3Request } from "./r2-s3.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const firebaseConfig = JSON.parse(
  fs.readFileSync(path.join(__dirname, "firebase-applet-config.json"), "utf8")
);

let sharpFn = null;
try {
  const sharpMod = await import("sharp");
  sharpFn = sharpMod.default;
  if (sharpFn && typeof sharpFn.concurrency === "function") {
    sharpFn.concurrency(2);
  }
} catch {
  sharpFn = null;
}

const app = express();
const PORT = 3000;
const HOST = "0.0.0.0";

const ALLOWED_WIDTH_BUCKETS = [480, 720, 1000, 1440];
const R2_CACHE_MAX_BYTES = 48 * 1024 * 1024;
const R2_CACHE_MAX_ITEMS = 80;
const r2MemoryCache = new Map();
let r2MemoryCacheBytes = 0;
const inFlightR2Fetches = new Map();

const DISK_CACHE_DIR = path.join(os.tmpdir(), "vireya-r2-cache-v1");
try {
  fs.mkdirSync(DISK_CACHE_DIR, { recursive: true });
} catch {
  // Ignore if tmpdir is unavailable
}

function normalizeTargetWidth(rawW) {
  const parsed = Number.parseInt(String(rawW || ""), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  for (let i = 0; i < ALLOWED_WIDTH_BUCKETS.length; i++) {
    if (parsed <= ALLOWED_WIDTH_BUCKETS[i]) return ALLOWED_WIDTH_BUCKETS[i];
  }
  return 1440;
}

function getDiskCachePaths(cacheKey) {
  const hash = crypto.createHash("sha256").update(cacheKey).digest("hex").slice(0, 32);
  return {
    dataPath: path.join(DISK_CACHE_DIR, `${hash}.bin`),
    metaPath: path.join(DISK_CACHE_DIR, `${hash}.json`),
  };
}

async function readDiskCacheEntry(cacheKey) {
  try {
    const { dataPath, metaPath } = getDiskCachePaths(cacheKey);
    const [metaRaw, buffer] = await Promise.all([
      fs.promises.readFile(metaPath, "utf8"),
      fs.promises.readFile(dataPath),
    ]);
    const meta = JSON.parse(metaRaw);
    if (!buffer.byteLength || !meta || !meta.contentType) return null;
    return {
      buffer,
      contentType: meta.contentType,
      etag: meta.etag || `"${buffer.byteLength}"`,
    };
  } catch {
    return null;
  }
}

function writeDiskCacheEntry(cacheKey, entry) {
  if (!entry || !entry.buffer || entry.buffer.byteLength > 12 * 1024 * 1024) return;
  const { dataPath, metaPath } = getDiskCachePaths(cacheKey);
  const metaJson = JSON.stringify({ contentType: entry.contentType, etag: entry.etag });
  Promise.all([
    fs.promises.writeFile(dataPath, entry.buffer),
    fs.promises.writeFile(metaPath, metaJson),
  ]).catch(() => {});
}

async function getCachedR2Entry(cacheKey) {
  const entry = r2MemoryCache.get(cacheKey);
  if (entry) {
    r2MemoryCache.delete(cacheKey);
    r2MemoryCache.set(cacheKey, entry);
    return entry;
  }
  const diskEntry = await readDiskCacheEntry(cacheKey);
  if (diskEntry) {
    setCachedR2Entry(cacheKey, diskEntry, false);
    return diskEntry;
  }
  return null;
}

function setCachedR2Entry(cacheKey, entry, persistToDisk = true) {
  if (!entry || !entry.buffer || entry.buffer.byteLength > 12 * 1024 * 1024) return;
  const existing = r2MemoryCache.get(cacheKey);
  if (existing) {
    r2MemoryCacheBytes -= existing.buffer.byteLength;
    r2MemoryCache.delete(cacheKey);
  }
  while (
    (r2MemoryCacheBytes + entry.buffer.byteLength > R2_CACHE_MAX_BYTES ||
      r2MemoryCache.size >= R2_CACHE_MAX_ITEMS) &&
    r2MemoryCache.size > 0
  ) {
    const oldestKey = r2MemoryCache.keys().next().value;
    const oldestVal = r2MemoryCache.get(oldestKey);
    if (oldestVal) r2MemoryCacheBytes -= oldestVal.buffer.byteLength;
    r2MemoryCache.delete(oldestKey);
  }
  r2MemoryCache.set(cacheKey, entry);
  r2MemoryCacheBytes += entry.buffer.byteLength;
  if (persistToDisk) {
    writeDiskCacheEntry(cacheKey, entry);
  }
}

function evictR2CacheForKey(r2Key) {
  for (const cacheKey of Array.from(r2MemoryCache.keys())) {
    if (cacheKey === r2Key || cacheKey.startsWith(`${r2Key}::`)) {
      const val = r2MemoryCache.get(cacheKey);
      if (val) r2MemoryCacheBytes -= val.buffer.byteLength;
      r2MemoryCache.delete(cacheKey);
    }
  }
  for (const w of ["orig", ...ALLOWED_WIDTH_BUCKETS.map((n) => `w=${n}`)]) {
    try {
      const { dataPath, metaPath } = getDiskCachePaths(`${r2Key}::${w}`);
      fs.rmSync(dataPath, { force: true });
      fs.rmSync(metaPath, { force: true });
    } catch {
      // Ignore cleanup errors
    }
  }
}

async function fetchOriginalR2Object(s3, key) {
  const rawCacheKey = `${key}::orig`;
  const cachedRaw = await getCachedR2Entry(rawCacheKey);
  if (cachedRaw) return cachedRaw;

  if (inFlightR2Fetches.has(rawCacheKey)) {
    return inFlightR2Fetches.get(rawCacheKey);
  }

  const fetchPromise = (async () => {
    const r2Res = await r2S3Request({
      ...s3,
      method: "GET",
      key,
    });
    if (!r2Res.ok) {
      const err = new Error(`R2 upstream status ${r2Res.status}`);
      err.status = r2Res.status === 404 ? 404 : 502;
      throw err;
    }
    const arrayBuf = await r2Res.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);
    const contentType = r2Res.headers.get("content-type") || "application/octet-stream";
    const etag = r2Res.headers.get("etag") || `"${key}-${buffer.byteLength}"`;
    const entry = { buffer, contentType, etag };
    setCachedR2Entry(rawCacheKey, entry, true);
    return entry;
  })();

  inFlightR2Fetches.set(rawCacheKey, fetchPromise);
  try {
    return await fetchPromise;
  } finally {
    inFlightR2Fetches.delete(rawCacheKey);
  }
}

async function getOptimizedR2Asset(s3, key, targetWidth) {
  if (!targetWidth || !sharpFn) {
    return fetchOriginalR2Object(s3, key);
  }
  const optCacheKey = `${key}::w=${targetWidth}`;
  const cachedOpt = await getCachedR2Entry(optCacheKey);
  if (cachedOpt) return cachedOpt;

  if (inFlightR2Fetches.has(optCacheKey)) {
    return inFlightR2Fetches.get(optCacheKey);
  }

  const optimizePromise = (async () => {
    const rawEntry = await fetchOriginalR2Object(s3, key);
    try {
      const optimizedBuf = await sharpFn(rawEntry.buffer)
        .rotate()
        .resize({ width: targetWidth, withoutEnlargement: true })
        .webp({ quality: 74, alphaQuality: 80, effort: 2 })
        .toBuffer();

      const useOptimized =
        optimizedBuf.byteLength > 0 && optimizedBuf.byteLength < rawEntry.buffer.byteLength;
      const entry = useOptimized
        ? {
            buffer: optimizedBuf,
            contentType: "image/webp",
            etag: `"${rawEntry.etag.replace(/"/g, "")}-w${targetWidth}"`,
          }
        : rawEntry;
      setCachedR2Entry(optCacheKey, entry, true);
      return entry;
    } catch {
      return rawEntry;
    }
  })();

  inFlightR2Fetches.set(optCacheKey, optimizePromise);
  try {
    return await optimizePromise;
  } finally {
    inFlightR2Fetches.delete(optCacheKey);
  }
}

const BLOCKED_STATIC = new Set([
  "/server.js",
  "/worker.js",
  "/r2-auth.js",
  "/r2-s3.js",
  "/build.js",
  "/wrangler.json",
  "/package.json",
  "/package-lock.json",
  "/bun.lock",
  "/eslint.config.js",
  "/firestore.rules",
  "/firebase-blueprint.json",
  "/security_spec.md",
  "/.env",
  "/.env.example",
]);

app.use((req, res, next) => {
  if (
    BLOCKED_STATIC.has(req.path) ||
    req.path.startsWith("/dist") ||
    req.path.endsWith(".log")
  ) {
    return res.status(404).end();
  }
  next();
});

app.use(
  "/vendor/gsap",
  express.static(path.join(__dirname, "node_modules/gsap/dist"), { maxAge: "7d" })
);
app.use(
  "/vendor/lenis",
  express.static(path.join(__dirname, "node_modules/lenis/dist"), { maxAge: "7d" })
);
app.use("/assets", express.static(path.join(__dirname, "public/assets"), { maxAge: 0 }));

app.use("/r2", async (req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return res.status(405).send("Method not allowed");
  }

  let rawKey = "";
  try {
    rawKey = decodeURIComponent((req.url.split("?")[0] || "").replace(/^\/+/, ""));
  } catch {
    return res.status(400).send("Invalid media key");
  }

  const key = sanitizeR2Key(rawKey);
  if (!key) {
    return res.status(400).send("Invalid media key");
  }

  const s3 = getR2S3ConfigFromEnv(process.env);
  if (!s3) {
    return res.status(503).send("Cloudflare R2 storage is not configured");
  }

  const targetWidth = normalizeTargetWidth(req.query?.w);

  try {
    if (req.method === "HEAD" && !targetWidth) {
      const cached = await getCachedR2Entry(`${key}::orig`);
      if (cached) {
        res.setHeader("Content-Type", cached.contentType);
        res.setHeader("ETag", cached.etag);
        res.setHeader("Content-Length", String(cached.buffer.byteLength));
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("Content-Security-Policy", "default-src 'none'");
        return res.status(200).end();
      }
      const r2Res = await r2S3Request({ ...s3, method: "HEAD", key });
      if (!r2Res.ok) {
        return res.status(r2Res.status === 404 ? 404 : 502).end();
      }
      res.setHeader("Content-Type", r2Res.headers.get("content-type") || "application/octet-stream");
      const etag = r2Res.headers.get("etag");
      if (etag) res.setHeader("ETag", etag);
      const len = r2Res.headers.get("content-length");
      if (len) res.setHeader("Content-Length", len);
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Security-Policy", "default-src 'none'");
      return res.status(200).end();
    }

    const asset = await getOptimizedR2Asset(s3, key, targetWidth);
    res.setHeader("Content-Type", asset.contentType);
    res.setHeader("ETag", asset.etag);
    res.setHeader("Content-Length", String(asset.buffer.byteLength));
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'");

    if (req.headers["if-none-match"] === asset.etag) {
      return res.status(304).end();
    }
    if (req.method === "HEAD") {
      return res.status(200).end();
    }
    return res.status(200).send(asset.buffer);
  } catch (err) {
    const status = err && typeof err.status === "number" ? err.status : 502;
    if (status === 404) return res.status(404).end();
    return res.status(status).send(err.message || "Failed to stream from Cloudflare R2");
  }
});

const SITEMAP_ROUTES = [
  { path: "/", changefreq: "weekly", priority: "1.0" },
  { path: "/vision", changefreq: "monthly", priority: "0.8" },
  { path: "/packages", changefreq: "weekly", priority: "0.9" },
  { path: "/gallery", changefreq: "weekly", priority: "0.8" },
  { path: "/contact", changefreq: "monthly", priority: "0.8" },
];

function resolveRequestOrigin(req) {
  const configured = (process.env.APP_URL || process.env.SITE_URL || "").trim().replace(/\/+$/, "");
  const rawProto = String(req.headers["x-forwarded-proto"] || req.protocol || "https")
    .split(",")[0]
    .trim()
    .toLowerCase();
  const proto = rawProto === "http" || rawProto === "https" ? rawProto : "https";
  const rawHost = String(req.headers["x-forwarded-host"] || req.headers.host || "")
    .split(",")[0]
    .trim();
  if (/^[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(rawHost)) {
    return `${proto}://${rawHost}`;
  }
  return configured || `http://localhost:${PORT}`;
}

function escapeXml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function buildRobotsTxt(origin) {
  return [
    "User-agent: *",
    "Allow: /",
    "Disallow: /admin",
    "Disallow: /admin.html",
    "Disallow: /api/",
    "",
    `Sitemap: ${origin}/sitemap.xml`,
    "",
  ].join("\n");
}

function buildSitemapXml(origin) {
  const lastmod = new Date().toISOString().slice(0, 10);
  const urls = SITEMAP_ROUTES.map(
    (entry) =>
      `  <url>\n` +
      `    <loc>${escapeXml(`${origin}${entry.path}`)}</loc>\n` +
      `    <lastmod>${lastmod}</lastmod>\n` +
      `    <changefreq>${entry.changefreq}</changefreq>\n` +
      `    <priority>${entry.priority}</priority>\n` +
      `  </url>`
  ).join("\n");

  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    `${urls}\n` +
    `</urlset>\n`
  );
}

app.get("/robots.txt", (req, res) => {
  const origin = resolveRequestOrigin(req);
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=3600");
  return res.status(200).send(buildRobotsTxt(origin));
});

app.get("/sitemap.xml", (req, res) => {
  const origin = resolveRequestOrigin(req);
  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=3600");
  return res.status(200).send(buildSitemapXml(origin));
});

app.use(express.static(__dirname, { index: false }));

let manifestCache = { data: null, expiresAt: 0 };
let inFlightManifestPromise = null;

async function refreshManifestNow() {
  if (inFlightManifestPromise) return inFlightManifestPromise;
  inFlightManifestPromise = (async () => {
    const data = await fetchPublishedSiteManifest(firebaseConfig);
    manifestCache = { data, expiresAt: Date.now() + 60000 };
    return data;
  })();
  try {
    return await inFlightManifestPromise;
  } finally {
    inFlightManifestPromise = null;
  }
}

async function getManifestFast() {
  const now = Date.now();
  if (manifestCache.data) {
    if (now >= manifestCache.expiresAt) {
      refreshManifestNow().catch(() => {});
    }
    return manifestCache.data;
  }
  return refreshManifestNow();
}

app.get("/api/r2/manifest", async (_req, res) => {
  try {
    const data = await getManifestFast();
    res.setHeader("Cache-Control", "public, max-age=30, stale-while-revalidate=120");
    return res.json(data);
  } catch (err) {
    return res.status(502).json({ error: err.message || "Failed to load site manifest" });
  }
});

app.get("/api/r2/health", (_req, res) => {
  const s3 = getR2S3ConfigFromEnv(process.env);
  res.setHeader("Cache-Control", "no-store");
  res.json({
    configured: Boolean(s3),
    mode: s3 ? "cloudflare-r2-s3" : "unconfigured",
    servingRoute: "/r2/",
  });
});

app.post(
  "/api/r2/upload",
  express.raw({
    type: ["image/jpeg", "image/png", "image/webp", "image/avif", "application/octet-stream"],
    limit: "15mb",
  }),
  async (req, res) => {
    try {
      await verifyFirebaseAdminRequest(req.headers.authorization, firebaseConfig);
    } catch (err) {
      return res.status(err.status || 401).json({ error: err.message || "Unauthorized" });
    }

    const s3 = getR2S3ConfigFromEnv(process.env);
    if (!s3) {
      return res.status(503).json({
        error:
          "Cloudflare R2 is not configured. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET_NAME.",
      });
    }

    const rawBuf = req.body instanceof Buffer ? new Uint8Array(req.body) : null;
    if (!rawBuf || !rawBuf.byteLength || rawBuf.byteLength > MAX_IMAGE_BYTES) {
      return res.status(400).json({ error: "Image must be between 1 byte and 15 MB" });
    }

    const verifiedType = detectVerifiedImageType(rawBuf);
    if (!verifiedType || !ALLOWED_IMAGE_EXT[verifiedType]) {
      return res.status(400).json({ error: "Unsupported image format. Allowed: JPEG, PNG, WebP, AVIF" });
    }

    const slotHint = String(req.query.slot || req.headers["x-r2-slot"] || "media");
    const r2Key = buildR2Key(slotHint, ALLOWED_IMAGE_EXT[verifiedType]);

    try {
      const r2Res = await r2S3Request({
        ...s3,
        method: "PUT",
        key: r2Key,
        bodyBytes: rawBuf,
        contentType: verifiedType,
      });
      if (!r2Res.ok) {
        return res.status(502).json({ error: `R2 upload failed (${r2Res.status})` });
      }
      manifestCache.expiresAt = 0;
      res.setHeader("Cache-Control", "no-store");
      return res.json({
        ok: true,
        r2Key,
        url: `/r2/${r2Key}`,
        contentType: verifiedType,
        sizeBytes: rawBuf.byteLength,
      });
    } catch (err) {
      return res.status(502).json({ error: err.message || "R2 upload failed" });
    }
  }
);

app.delete("/api/r2/object", async (req, res) => {
  try {
    await verifyFirebaseAdminRequest(req.headers.authorization, firebaseConfig);
  } catch (err) {
    return res.status(err.status || 401).json({ error: err.message || "Unauthorized" });
  }

  const key = sanitizeR2Key(req.query.key);
  if (!key) {
    return res.status(400).json({ error: "Invalid R2 key" });
  }

  const s3 = getR2S3ConfigFromEnv(process.env);
  if (!s3) {
    return res.status(503).json({ error: "Cloudflare R2 is not configured" });
  }

  try {
    const r2Res = await r2S3Request({
      ...s3,
      method: "DELETE",
      key,
    });
    if (!r2Res.ok && r2Res.status !== 404) {
      return res.status(502).json({ error: `R2 delete failed (${r2Res.status})` });
    }
    manifestCache.expiresAt = 0;
    evictR2CacheForKey(key);
    return res.json({ ok: true, r2Key: key });
  } catch (err) {
    return res.status(502).json({ error: err.message || "R2 delete failed" });
  }
});

function escapeHtmlAttr(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function serializeInlineScriptJson(obj) {
  return JSON.stringify(obj)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function inferImageWidthForKey(key, contextSlice) {
  if (contextSlice && contextSlice.includes("hero-bg")) return 1440;
  if (
    key === "signature.main" ||
    key === "why.main" ||
    key === "vision.main" ||
    key.startsWith("luxury.")
  ) {
    return 1000;
  }
  if (
    key === "gallery.a" ||
    key === "gallery.b" ||
    key === "gallery.h" ||
    key === "gallery.i" ||
    key === "gallery.l" ||
    key === "vision.accent" ||
    key.startsWith("exp.")
  ) {
    return 720;
  }
  if (key.startsWith("gallery.")) return 480;
  return 720;
}

const templateCache = new Map();

function readHtmlTemplate(filename) {
  const fullPath = path.join(__dirname, filename);
  const stat = fs.statSync(fullPath);
  const cached = templateCache.get(filename);
  if (cached && cached.mtimeMs === stat.mtimeMs) {
    return cached.html;
  }
  const html = fs.readFileSync(fullPath, "utf8");
  templateCache.set(filename, { mtimeMs: stat.mtimeMs, html });
  return html;
}

function hydrateHtmlWithManifest(rawHtml, manifest, heroImageKey) {
  if (!manifest || typeof manifest !== "object") return rawHtml;
  const images = manifest.images || {};
  const gallery = manifest.gallery || {};

  let html = rawHtml.replace(/<img\b([^>]*?)>/gi, (fullMatch, attrs, offset) => {
    const keyMatch = attrs.match(/\bdata-image-key="([^"]+)"/i);
    if (!keyMatch) return fullMatch;
    const key = keyMatch[1];
    let entry = images[key];
    if (!entry && key.startsWith("gallery.")) {
      const slotCode = key.slice("gallery.".length);
      entry = gallery[`slot ${slotCode}`] || gallery[slotCode];
    }
    if (!entry || typeof entry.url !== "string" || !/^\/r2\/[a-zA-Z0-9][a-zA-Z0-9/_.-]*$/.test(entry.url)) {
      return fullMatch;
    }

    const contextStart = Math.max(0, offset - 180);
    const contextSlice = rawHtml.slice(contextStart, offset);
    const isHeroImage =
      (contextSlice && contextSlice.includes("hero-bg")) ||
      /\bfetchpriority="high"/i.test(attrs);
    const targetW = inferImageWidthForKey(key, contextSlice);
    const sizedUrl = `${entry.url}?w=${targetW}`;

    let updatedAttrs = attrs;
    if (isHeroImage) {
      if (/\bsrc="/i.test(updatedAttrs)) {
        updatedAttrs = updatedAttrs.replace(/\bsrc="[^"]*"/i, `src="${escapeHtmlAttr(sizedUrl)}"`);
      } else {
        updatedAttrs += ` src="${escapeHtmlAttr(sizedUrl)}"`;
      }
    } else {
      updatedAttrs = updatedAttrs.replace(/\s*\bsrc="[^"]*"/gi, "");
      if (/\bdata-deferred-src="/i.test(updatedAttrs)) {
        updatedAttrs = updatedAttrs.replace(
          /\bdata-deferred-src="[^"]*"/i,
          `data-deferred-src="${escapeHtmlAttr(sizedUrl)}"`
        );
      } else {
        updatedAttrs += ` data-deferred-src="${escapeHtmlAttr(sizedUrl)}"`;
      }
      if (!/\bdata-img-state="/i.test(updatedAttrs)) {
        updatedAttrs += ` data-img-state="pending"`;
      }
    }
    if (/\bdata-r2-raw="/i.test(updatedAttrs)) {
      updatedAttrs = updatedAttrs.replace(
        /\bdata-r2-raw="[^"]*"/i,
        `data-r2-raw="${escapeHtmlAttr(entry.url)}"`
      );
    } else {
      updatedAttrs += ` data-r2-raw="${escapeHtmlAttr(entry.url)}"`;
    }
    if (entry.alt && /\balt="[^"]*"/i.test(updatedAttrs)) {
      updatedAttrs = updatedAttrs.replace(/\balt="[^"]*"/i, `alt="${escapeHtmlAttr(entry.alt)}"`);
    }
    return `<img${updatedAttrs}>`;
  });

  const preloadEntry = heroImageKey && images[heroImageKey];
  const preloadTag =
    preloadEntry && preloadEntry.url
      ? `<link rel="preload" as="image" href="${escapeHtmlAttr(`${preloadEntry.url}?w=1440`)}" fetchpriority="high" />\n  `
      : "";
  const inlineScript = `<script>window.__VIREYA_INITIAL_MANIFEST__=${serializeInlineScriptJson(manifest)};</script>\n  `;

  html = html.replace(
    /(<script[^>]*src="\/assets\/site-manifest\.js(?:\?[^"]*)?"[^>]*><\/script>)/i,
    `${preloadTag}${inlineScript}$1`
  );
  return html;
}

async function sendHydratedPage(res, filename, heroImageKey) {
  try {
    const rawHtml = readHtmlTemplate(filename);
    const manifest = await Promise.race([
      getManifestFast().catch(() => null),
      new Promise((resolve) => setTimeout(() => resolve(manifestCache.data || null), 120)),
    ]);
    const finalHtml = manifest
      ? hydrateHtmlWithManifest(rawHtml, manifest, heroImageKey)
      : rawHtml;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");
    return res.status(200).send(finalHtml);
  } catch {
    return res.sendFile(path.join(__dirname, filename));
  }
}

async function prewarmSiteAssets() {
  const s3 = getR2S3ConfigFromEnv(process.env);
  let manifest = null;
  try {
    manifest = await refreshManifestNow();
  } catch {
    return;
  }
  if (!s3 || !manifest || !sharpFn) return;

  const jobs = new Map();
  const enqueue = (rawUrl, w) => {
    if (typeof rawUrl !== "string" || !rawUrl.startsWith("/r2/")) return;
    const key = sanitizeR2Key(rawUrl.slice(4).split("?")[0]);
    if (!key) return;
    jobs.set(`${key}::${w}`, { key, w });
  };

  if (manifest.images) {
    for (const [k, entry] of Object.entries(manifest.images)) {
      if (!entry?.url) continue;
      if (k === "hero.bg") enqueue(entry.url, 1440);
      else enqueue(entry.url, inferImageWidthForKey(k, ""));
    }
  }
  if (manifest.gallery) {
    for (const [slotName, entry] of Object.entries(manifest.gallery)) {
      if (!entry?.url) continue;
      const letter = slotName.replace(/^slot\s+/i, "").trim().toLowerCase();
      enqueue(entry.url, inferImageWidthForKey(`gallery.${letter}`, ""));
    }
  }

  const jobList = Array.from(jobs.values());
  for (let i = 0; i < jobList.length; i++) {
    const job = jobList[i];
    try {
      await getOptimizedR2Asset(s3, job.key, job.w);
    } catch {
      // Non-fatal prewarm failure
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

app.get(["/admin", "/admin/"], (_req, res) => {
  res.sendFile(path.join(__dirname, "admin.html"));
});

app.get(["/vision", "/vision/", "/vision.html"], (_req, res) => {
  return sendHydratedPage(res, "vision.html", "vision.main");
});

app.get(["/packages", "/packages/", "/packages.html"], (_req, res) => {
  return sendHydratedPage(res, "packages.html", "signature.main");
});

app.get(["/gallery", "/gallery/", "/gallery.html"], (_req, res) => {
  return sendHydratedPage(res, "gallery.html", "gallery.a");
});

app.get(["/contact", "/contact/", "/contact.html"], (_req, res) => {
  return sendHydratedPage(res, "contact.html", "why.main");
});

app.get(["/", "/index.html"], (_req, res) => {
  return sendHydratedPage(res, "vireyaceylon.html", "hero.bg");
});

app.use((_req, res) => {
  return sendHydratedPage(res, "vireyaceylon.html", "hero.bg");
});

app.listen(PORT, HOST, () => {
  console.log(`Server listening on http://${HOST}:${PORT}`);
  prewarmSiteAssets().catch(() => {});
});
