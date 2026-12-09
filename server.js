import express from "express";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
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

const app = express();
const PORT = 3000;
const HOST = "0.0.0.0";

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
  express.static(path.join(__dirname, "node_modules/gsap/dist"))
);
app.use(
  "/vendor/lenis",
  express.static(path.join(__dirname, "node_modules/lenis/dist"))
);
app.use("/assets", express.static(path.join(__dirname, "public/assets")));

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

  try {
    const r2Res = await r2S3Request({
      ...s3,
      method: req.method,
      key,
    });
    if (!r2Res.ok) {
      return res.status(r2Res.status === 404 ? 404 : 502).end();
    }
    res.setHeader(
      "Content-Type",
      r2Res.headers.get("content-type") || "application/octet-stream"
    );
    const etag = r2Res.headers.get("etag");
    if (etag) res.setHeader("ETag", etag);
    const len = r2Res.headers.get("content-length");
    if (len) res.setHeader("Content-Length", len);
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'");
    if (etag && req.headers["if-none-match"] === etag) {
      return res.status(304).end();
    }
    if (req.method === "HEAD" || !r2Res.body) {
      return res.status(200).end();
    }
    Readable.fromWeb(r2Res.body).pipe(res);
  } catch (err) {
    res.status(502).send(err.message || "Failed to stream from Cloudflare R2");
  }
});

app.use(express.static(__dirname));

let manifestCache = { data: null, expiresAt: 0 };

app.get("/api/r2/manifest", async (_req, res) => {
  const now = Date.now();
  if (manifestCache.data && now < manifestCache.expiresAt) {
    res.setHeader("Cache-Control", "public, max-age=10, stale-while-revalidate=60");
    return res.json(manifestCache.data);
  }
  try {
    const data = await fetchPublishedSiteManifest(firebaseConfig);
    manifestCache = { data, expiresAt: now + 15000 };
    res.setHeader("Cache-Control", "public, max-age=10, stale-while-revalidate=60");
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
    return res.json({ ok: true, r2Key: key });
  } catch (err) {
    return res.status(502).json({ error: err.message || "R2 delete failed" });
  }
});

app.get(["/admin", "/admin/"], (_req, res) => {
  res.sendFile(path.join(__dirname, "admin.html"));
});

app.get("/", (_req, res) => {
  res.sendFile(path.join(__dirname, "vireyaceylon.html"));
});

app.use((_req, res) => {
  res.sendFile(path.join(__dirname, "vireyaceylon.html"));
});

app.listen(PORT, HOST, () => {
  console.log(`Server listening on http://${HOST}:${PORT}`);
});
