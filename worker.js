import firebaseConfig from "./firebase-applet-config.json";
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

function jsonResponse(payload, status = 200, cacheControl = "no-store") {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cacheControl,
    },
  });
}

function getEdgeCache() {
  return typeof caches !== "undefined" && caches.default ? caches.default : null;
}

function getStorageBackend(env) {
  if (env && env.vireyaceylon) {
    return { type: "binding", bucket: env.vireyaceylon };
  }
  if (env && env.MEDIA_BUCKET) {
    return { type: "binding", bucket: env.MEDIA_BUCKET };
  }
  const s3 = getR2S3ConfigFromEnv(env || {});
  if (s3) {
    return { type: "s3", s3 };
  }
  return null;
}

const SITEMAP_ROUTES = [
  { path: "/", changefreq: "weekly", priority: "1.0" },
  { path: "/vision", changefreq: "monthly", priority: "0.8" },
  { path: "/packages", changefreq: "weekly", priority: "0.9" },
  { path: "/gallery", changefreq: "weekly", priority: "0.8" },
  { path: "/contact", changefreq: "monthly", priority: "0.8" },
];

function escapeXml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const pathname = url.pathname;
    const edgeCache = getEdgeCache();

    // 0. SEO: robots.txt & sitemap.xml
    if (pathname === "/robots.txt" && (request.method === "GET" || request.method === "HEAD")) {
      const body = [
        "User-agent: *",
        "Allow: /",
        "Disallow: /admin",
        "Disallow: /admin.html",
        "Disallow: /api/",
        "",
        `Sitemap: ${url.origin}/sitemap.xml`,
        "",
      ].join("\n");
      return new Response(request.method === "HEAD" ? null : body, {
        status: 200,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "public, max-age=3600",
        },
      });
    }

    if (pathname === "/sitemap.xml" && (request.method === "GET" || request.method === "HEAD")) {
      const lastmod = new Date().toISOString().slice(0, 10);
      const urls = SITEMAP_ROUTES.map(
        (entry) =>
          `  <url>\n` +
          `    <loc>${escapeXml(`${url.origin}${entry.path}`)}</loc>\n` +
          `    <lastmod>${lastmod}</lastmod>\n` +
          `    <changefreq>${entry.changefreq}</changefreq>\n` +
          `    <priority>${entry.priority}</priority>\n` +
          `  </url>`
      ).join("\n");
      const xml =
        `<?xml version="1.0" encoding="UTF-8"?>\n` +
        `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
        `${urls}\n` +
        `</urlset>\n`;
      return new Response(request.method === "HEAD" ? null : xml, {
        status: 200,
        headers: {
          "Content-Type": "application/xml; charset=utf-8",
          "Cache-Control": "public, max-age=3600",
        },
      });
    }

    // 1. R2 Health Check
    if (pathname === "/api/r2/health" && request.method === "GET") {
      const backend = getStorageBackend(env);
      return jsonResponse({
        configured: Boolean(backend),
        mode: backend ? (backend.type === "binding" ? "cloudflare-r2-binding" : "cloudflare-r2-s3") : "unconfigured",
        servingRoute: "/r2/",
      });
    }

    // 1b. Fast Edge-Cached Site Media & Text Manifest
    if (pathname === "/api/r2/manifest" && request.method === "GET") {
      const manifestCacheKey = new Request(`${url.origin}/api/r2/manifest`, { method: "GET" });
      if (edgeCache) {
        const cachedManifest = await edgeCache.match(manifestCacheKey);
        if (cachedManifest) {
          return cachedManifest;
        }
      }
      const manifest = await fetchPublishedSiteManifest(firebaseConfig);
      const response = jsonResponse(
        manifest,
        200,
        "public, max-age=10, s-maxage=30, stale-while-revalidate=300"
      );
      if (edgeCache && ctx && typeof ctx.waitUntil === "function") {
        ctx.waitUntil(edgeCache.put(manifestCacheKey, response.clone()));
      }
      return response;
    }

    // 2. Single Image Serving Route: GET /r2/<key> (Edge-Cached)
    if (pathname === "/r2" || pathname.startsWith("/r2/")) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response("Method not allowed", { status: 405 });
      }
      let decoded = "";
      try {
        decoded = decodeURIComponent(pathname.slice(4));
      } catch {
        return new Response("Invalid media key", { status: 400 });
      }
      const key = sanitizeR2Key(decoded);
      if (!key) {
        return new Response("Invalid media key", { status: 400 });
      }

      const r2CacheKey = new Request(`${url.origin}/r2/${key}`, { method: "GET" });
      const ifNoneMatch = request.headers.get("if-none-match");

      if (edgeCache && request.method === "GET") {
        const cached = await edgeCache.match(r2CacheKey);
        if (cached) {
          const cachedEtag = cached.headers.get("etag");
          if (ifNoneMatch && cachedEtag && ifNoneMatch === cachedEtag) {
            return new Response(null, {
              status: 304,
              headers: {
                ETag: cachedEtag,
                "Cache-Control": "public, max-age=31536000, immutable",
              },
            });
          }
          return cached;
        }
      }

      const backend = getStorageBackend(env);
      if (!backend) {
        return new Response("Cloudflare R2 storage is not configured", { status: 503 });
      }

      if (backend.type === "binding") {
        const obj = await backend.bucket.get(key);
        if (!obj) {
          return new Response("Not found", { status: 404 });
        }
        const headers = new Headers();
        obj.writeHttpMetadata(headers);
        headers.set("ETag", obj.httpEtag);
        if (typeof obj.size === "number") {
          headers.set("Content-Length", String(obj.size));
        }
        headers.set("Cache-Control", "public, max-age=31536000, immutable");
        headers.set("X-Content-Type-Options", "nosniff");
        headers.set("Content-Security-Policy", "default-src 'none'");

        if (ifNoneMatch && ifNoneMatch === obj.httpEtag) {
          return new Response(null, { status: 304, headers });
        }

        const response = new Response(request.method === "HEAD" ? null : obj.body, {
          status: 200,
          headers,
        });
        if (edgeCache && request.method === "GET" && ctx && typeof ctx.waitUntil === "function") {
          ctx.waitUntil(edgeCache.put(r2CacheKey, response.clone()));
        }
        return response;
      }

      const s3Res = await r2S3Request({
        ...backend.s3,
        method: request.method,
        key,
      });
      if (!s3Res.ok) {
        return new Response(s3Res.status === 404 ? "Not found" : "R2 fetch error", {
          status: s3Res.status === 404 ? 404 : 502,
        });
      }
      const headers = new Headers();
      headers.set("Content-Type", s3Res.headers.get("content-type") || "application/octet-stream");
      const etag = s3Res.headers.get("etag");
      if (etag) headers.set("ETag", etag);
      const len = s3Res.headers.get("content-length");
      if (len) headers.set("Content-Length", len);
      headers.set("Cache-Control", "public, max-age=31536000, immutable");
      headers.set("X-Content-Type-Options", "nosniff");
      headers.set("Content-Security-Policy", "default-src 'none'");

      if (ifNoneMatch && etag && ifNoneMatch === etag) {
        return new Response(null, { status: 304, headers });
      }

      const response = new Response(request.method === "HEAD" ? null : s3Res.body, {
        status: 200,
        headers,
      });
      if (edgeCache && request.method === "GET" && ctx && typeof ctx.waitUntil === "function") {
        ctx.waitUntil(edgeCache.put(r2CacheKey, response.clone()));
      }
      return response;
    }

    // 3. Admin-Authenticated Direct Upload to R2: POST /api/r2/upload
    if (pathname === "/api/r2/upload" && request.method === "POST") {
      try {
        await verifyFirebaseAdminRequest(request.headers.get("Authorization"), firebaseConfig);
      } catch (err) {
        return jsonResponse({ error: err.message || "Unauthorized" }, err.status || 401);
      }

      const backend = getStorageBackend(env);
      if (!backend) {
        return jsonResponse(
          { error: "Cloudflare R2 is not configured. Bind vireyaceylon (or MEDIA_BUCKET) or set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME." },
          503
        );
      }

      const rawBuf = new Uint8Array(await request.arrayBuffer());
      if (!rawBuf.byteLength || rawBuf.byteLength > MAX_IMAGE_BYTES) {
        return jsonResponse({ error: "Image must be between 1 byte and 15 MB" }, 400);
      }

      const verifiedType = detectVerifiedImageType(rawBuf);
      if (!verifiedType || !ALLOWED_IMAGE_EXT[verifiedType]) {
        return jsonResponse({ error: "Unsupported image format. Allowed: JPEG, PNG, WebP, AVIF" }, 400);
      }

      const slotHint = url.searchParams.get("slot") || request.headers.get("x-r2-slot") || "media";
      const r2Key = buildR2Key(slotHint, ALLOWED_IMAGE_EXT[verifiedType]);

      if (backend.type === "binding") {
        await backend.bucket.put(r2Key, rawBuf, {
          httpMetadata: {
            contentType: verifiedType,
            cacheControl: "public, max-age=31536000, immutable",
          },
        });
      } else {
        const s3Res = await r2S3Request({
          ...backend.s3,
          method: "PUT",
          key: r2Key,
          bodyBytes: rawBuf,
          contentType: verifiedType,
        });
        if (!s3Res.ok) {
          return jsonResponse({ error: `R2 upload failed (${s3Res.status})` }, 502);
        }
      }

      if (edgeCache && ctx && typeof ctx.waitUntil === "function") {
        ctx.waitUntil(edgeCache.delete(new Request(`${url.origin}/api/r2/manifest`, { method: "GET" })));
      }

      return jsonResponse({
        ok: true,
        r2Key,
        url: `/r2/${r2Key}`,
        contentType: verifiedType,
        sizeBytes: rawBuf.byteLength,
      });
    }

    // 4. Admin-Authenticated R2 Object Delete: DELETE /api/r2/object?key=...
    if (pathname === "/api/r2/object" && request.method === "DELETE") {
      try {
        await verifyFirebaseAdminRequest(request.headers.get("Authorization"), firebaseConfig);
      } catch (err) {
        return jsonResponse({ error: err.message || "Unauthorized" }, err.status || 401);
      }

      const key = sanitizeR2Key(url.searchParams.get("key"));
      if (!key) {
        return jsonResponse({ error: "Invalid R2 key" }, 400);
      }

      const backend = getStorageBackend(env);
      if (!backend) {
        return jsonResponse({ error: "Cloudflare R2 is not configured" }, 503);
      }

      if (backend.type === "binding") {
        await backend.bucket.delete(key);
      } else {
        const s3Res = await r2S3Request({
          ...backend.s3,
          method: "DELETE",
          key,
        });
        if (!s3Res.ok && s3Res.status !== 404) {
          return jsonResponse({ error: `R2 delete failed (${s3Res.status})` }, 502);
        }
      }

      if (edgeCache && ctx && typeof ctx.waitUntil === "function") {
        ctx.waitUntil(
          Promise.all([
            edgeCache.delete(new Request(`${url.origin}/r2/${key}`, { method: "GET" })),
            edgeCache.delete(new Request(`${url.origin}/api/r2/manifest`, { method: "GET" })),
          ])
        );
      }

      return jsonResponse({ ok: true, r2Key: key });
    }

    // Fallback to Cloudflare Static Assets
    if (env && env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("Not found", { status: 404 });
  },
};
