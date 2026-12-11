const JWKS_URL =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

export const ALLOWED_IMAGE_EXT = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
};

let jwkCache = { keys: [], expiresAt: 0 };

function base64UrlToUint8Array(b64url) {
  const padded = b64url.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - (b64url.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function decodeJwtPart(b64url) {
  const bytes = base64UrlToUint8Array(b64url);
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function getFirebaseJwks() {
  const now = Date.now();
  if (jwkCache.keys.length && now < jwkCache.expiresAt) {
    return jwkCache.keys;
  }
  const res = await fetch(JWKS_URL);
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase JWKS (${res.status})`);
  }
  const cc = res.headers.get("cache-control") || "";
  const match = cc.match(/max-age=(\d+)/i);
  const maxAgeSec = match ? Number(match[1]) : 3600;
  const data = await res.json();
  jwkCache = {
    keys: Array.isArray(data.keys) ? data.keys : [],
    expiresAt: now + Math.max(60, maxAgeSec) * 1000,
  };
  return jwkCache.keys;
}

export function sanitizeR2Key(rawKey) {
  const cleaned = String(rawKey || "").replace(/^\/+/, "").trim();
  if (!cleaned || cleaned.length > 255) return null;
  if (cleaned.includes("..") || cleaned.includes("\\")) return null;
  if (!/^[a-zA-Z0-9][a-zA-Z0-9/_.-]*$/.test(cleaned)) return null;
  return cleaned;
}

export function buildR2Key(slotOrKey, ext) {
  const slug = String(slotOrKey || "media")
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "media";
  const stamp = Date.now();
  const randBytes = new Uint8Array(4);
  crypto.getRandomValues(randBytes);
  const randHex = Array.from(randBytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `site/${slug}-${stamp}-${randHex}.${ext}`;
}

export function detectVerifiedImageType(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 12) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }

  // AVIF: ....ftypavif / ....ftypavis
  if (
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70 &&
    bytes[8] === 0x61 &&
    bytes[9] === 0x76 &&
    bytes[10] === 0x69 &&
    (bytes[11] === 0x66 || bytes[11] === 0x73)
  ) {
    return "image/avif";
  }

  return null;
}

export async function verifyFirebaseAdminRequest(authHeader, firebaseConfig) {
  if (!authHeader || typeof authHeader !== "string" || !authHeader.startsWith("Bearer ")) {
    const err = new Error("Missing administrator authentication token");
    err.status = 401;
    throw err;
  }

  const token = authHeader.slice(7).trim();
  const parts = token.split(".");
  if (parts.length !== 3) {
    const err = new Error("Malformed authentication token");
    err.status = 401;
    throw err;
  }

  let header;
  let payload;
  try {
    header = decodeJwtPart(parts[0]);
    payload = decodeJwtPart(parts[1]);
  } catch {
    const err = new Error("Invalid authentication token encoding");
    err.status = 401;
    throw err;
  }

  if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid) {
    const err = new Error("Unsupported token algorithm or missing key ID");
    err.status = 401;
    throw err;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const projectId = firebaseConfig.projectId;
  if (
    payload.aud !== projectId ||
    payload.iss !== `https://securetoken.google.com/${projectId}` ||
    typeof payload.sub !== "string" ||
    !payload.sub ||
    payload.sub.length > 128 ||
    typeof payload.exp !== "number" ||
    payload.exp <= nowSec ||
    typeof payload.iat !== "number" ||
    payload.iat > nowSec + 60 ||
    typeof payload.auth_time !== "number" ||
    payload.auth_time > nowSec + 60
  ) {
    const err = new Error("Authentication token failed claims validation");
    err.status = 401;
    throw err;
  }

  if (payload.email_verified !== true) {
    const err = new Error("Verified email address required");
    err.status = 403;
    throw err;
  }

  const keys = await getFirebaseJwks();
  const matchingJwk = keys.find((k) => k.kid === header.kid);
  if (!matchingJwk) {
    jwkCache.expiresAt = 0;
    const refreshed = await getFirebaseJwks();
    const retryJwk = refreshed.find((k) => k.kid === header.kid);
    if (!retryJwk) {
      const err = new Error("Signing key not recognized");
      err.status = 401;
      throw err;
    }
    return verifySignatureAndRole(parts, retryJwk, payload, token, firebaseConfig);
  }

  return verifySignatureAndRole(parts, matchingJwk, payload, token, firebaseConfig);
}

async function verifySignatureAndRole(parts, jwk, payload, token, firebaseConfig) {
  const cryptoKey = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"]
  );

  const signingInput = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const signature = base64UrlToUint8Array(parts[2]);
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    cryptoKey,
    signature,
    signingInput
  );

  if (!valid) {
    const err = new Error("Invalid authentication token signature");
    err.status = 401;
    throw err;
  }

  const bootstrapAdmins = new Set([
    "mchethiyabandara@gmail.com",
    "vireyaceylon@gmail.com",
  ]);
  if (
    typeof payload.email === "string" &&
    bootstrapAdmins.has(payload.email.trim().toLowerCase())
  ) {
    return { uid: payload.sub, email: payload.email };
  }

  // Check delegated admin record in Firestore using caller's own verified ID token
  const dbId = encodeURIComponent(firebaseConfig.firestoreDatabaseId || "(default)");
  const uid = encodeURIComponent(payload.sub);
  const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${dbId}/documents/admins/${uid}`;
  const adminRes = await fetch(docUrl, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!adminRes.ok) {
    const err = new Error("Administrator privileges required");
    err.status = 403;
    throw err;
  }

  return { uid: payload.sub, email: payload.email || "" };
}

function decodeFirestoreValue(v) {
  if (!v || typeof v !== "object") return undefined;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("booleanValue" in v) return Boolean(v.booleanValue);
  if ("timestampValue" in v) return v.timestampValue;
  if ("nullValue" in v) return null;
  return undefined;
}

function decodeFirestoreFields(fields) {
  const out = {};
  if (!fields || typeof fields !== "object") return out;
  for (const [k, v] of Object.entries(fields)) {
    const decoded = decodeFirestoreValue(v);
    if (decoded !== undefined) out[k] = decoded;
  }
  return out;
}

function isValidR2Route(url) {
  return typeof url === "string" && /^\/r2\/[a-zA-Z0-9][a-zA-Z0-9/_.-]*$/.test(url) && !url.includes("..");
}

export async function fetchPublishedSiteManifest(firebaseConfig) {
  const projectId = encodeURIComponent(firebaseConfig.projectId || "");
  const dbId = encodeURIComponent(firebaseConfig.firestoreDatabaseId || "(default)");
  const apiKey = encodeURIComponent(firebaseConfig.apiKey || "");
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbId}/documents`;

  const runPublishedQuery = async (collectionId, maxRows) => {
    const res = await fetch(`${baseUrl}:runQuery?key=${apiKey}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId }],
          where: {
            fieldFilter: {
              field: { fieldPath: "status" },
              op: "EQUAL",
              value: { stringValue: "Published" },
            },
          },
          limit: maxRows,
        },
      }),
    });
    if (!res.ok) return [];
    const rows = await res.json();
    if (!Array.isArray(rows)) return [];
    return rows
      .filter((row) => row && row.document && row.document.fields)
      .map((row) => ({
        id: typeof row.document.name === "string" ? row.document.name.split("/").pop() : "",
        ...decodeFirestoreFields(row.document.fields),
      }));
  };

  const fetchHeroDoc = async () => {
    const res = await fetch(`${baseUrl}/siteSettings/hero?key=${apiKey}`);
    if (!res.ok) return null;
    const doc = await res.json();
    return doc && doc.fields ? decodeFirestoreFields(doc.fields) : null;
  };

  const [heroRes, imagesRes, galleryRes, textsRes, reviewsRes] = await Promise.allSettled([
    fetchHeroDoc(),
    runPublishedQuery("siteImages", 100),
    runPublishedQuery("gallery", 50),
    runPublishedQuery("siteTexts", 100),
    runPublishedQuery("reviews", 50),
  ]);

  const images = {};
  if (imagesRes.status === "fulfilled") {
    for (const item of imagesRes.value) {
      if (typeof item.key === "string" && isValidR2Route(item.url)) {
        images[item.key] = {
          url: item.url,
          alt: typeof item.alt === "string" ? item.alt : "",
          label: typeof item.label === "string" ? item.label : "",
        };
      }
    }
  }

  const gallery = {};
  const galleryDocs = [];
  if (galleryRes.status === "fulfilled") {
    for (const item of galleryRes.value) {
      if (isValidR2Route(item.url)) {
        galleryDocs.push(item);
        if (typeof item.slot === "string") {
          gallery[item.slot.trim().toLowerCase()] = {
            url: item.url,
            alt: typeof item.alt === "string" ? item.alt : "",
            caption: typeof item.caption === "string" ? item.caption : "",
          };
        }
      }
    }
  }

  const galleryAll = [];
  const seenGalleryUrls = new Set();
  const pushGalleryEntry = (entry) => {
    if (!entry || !isValidR2Route(entry.url) || seenGalleryUrls.has(entry.url)) return;
    seenGalleryUrls.add(entry.url);
    galleryAll.push({
      url: entry.url,
      alt: typeof entry.alt === "string" ? entry.alt : "",
      caption: typeof entry.caption === "string" ? entry.caption : "",
      slot: typeof entry.slot === "string" ? entry.slot : "",
      key: typeof entry.key === "string" ? entry.key : "",
    });
  };

  const bentoLetters = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l"];
  for (const letter of bentoLetters) {
    const key = `gallery.${letter}`;
    const slotKey = `slot ${letter}`;
    if (images[key]) {
      pushGalleryEntry({
        url: images[key].url,
        alt: images[key].alt,
        caption: images[key].label,
        slot: `Slot ${letter.toUpperCase()}`,
        key,
      });
    } else if (gallery[slotKey]) {
      pushGalleryEntry({
        url: gallery[slotKey].url,
        alt: gallery[slotKey].alt,
        caption: gallery[slotKey].caption,
        slot: `Slot ${letter.toUpperCase()}`,
        key,
      });
    }
  }

  if (imagesRes.status === "fulfilled") {
    const extraSiteGallery = imagesRes.value
      .filter(
        (item) =>
          item &&
          typeof item.key === "string" &&
          isValidR2Route(item.url) &&
          (item.section === "Gallery" || item.key.startsWith("gallery.")) &&
          !bentoLetters.some((l) => item.key === `gallery.${l}`)
      )
      .sort((a, b) => String(a.key || "").localeCompare(String(b.key || "")));
    for (const item of extraSiteGallery) {
      pushGalleryEntry({
        url: item.url,
        alt: item.alt,
        caption: item.label,
        slot: "",
        key: item.key,
      });
    }
  }

  galleryDocs
    .slice()
    .sort((a, b) => String(a.code || a.slot || "").localeCompare(String(b.code || b.slot || ""), undefined, { numeric: true }))
    .forEach((item) => {
      pushGalleryEntry({
        url: item.url,
        alt: item.alt,
        caption: item.caption,
        slot: typeof item.slot === "string" ? item.slot : "",
        key: "",
      });
    });

  const texts = {};
  if (textsRes.status === "fulfilled") {
    for (const item of textsRes.value) {
      if (typeof item.key === "string" && typeof item.content === "string") {
        texts[item.key] = item.content;
      }
    }
  }

  const hero = heroRes.status === "fulfilled" && heroRes.value ? heroRes.value : null;

  const preload = [];
  for (const key of ["hero.bg", "vision.main", "vision.accent"]) {
    if (images[key]?.url && !preload.includes(images[key].url)) {
      preload.push(images[key].url);
    }
  }

  const reviews = [];
  if (reviewsRes.status === "fulfilled") {
    for (const item of reviewsRes.value) {
      if (
        item &&
        typeof item.authorName === "string" &&
        typeof item.comment === "string" &&
        typeof item.rating === "number"
      ) {
        const tsMs = item.createdAt ? Date.parse(item.createdAt) : 0;
        reviews.push({
          id: item.id || "",
          authorName: item.authorName,
          location: typeof item.location === "string" ? item.location : "",
          journey: typeof item.journey === "string" ? item.journey : "",
          rating: Math.max(1, Math.min(5, Math.round(item.rating))),
          comment: item.comment,
          createdAtMs: Number.isFinite(tsMs) ? tsMs : 0,
        });
      }
    }
    reviews.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
  }

  return {
    generatedAt: Date.now(),
    hero,
    images,
    gallery,
    galleryAll,
    texts,
    reviews,
    preload,
  };
}

