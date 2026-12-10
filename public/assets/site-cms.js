function applySafeText(el, value) {
  if (!el || typeof value !== "string" || !value.trim()) return false;
  const trimmed = value.trim();
  if (el.textContent.trim() === trimmed && !/\r?\n/.test(value)) return false;
  const lines = value.split(/\r?\n/);
  el.textContent = "";
  lines.forEach((line, idx) => {
    if (idx > 0) el.appendChild(document.createElement("br"));
    el.appendChild(document.createTextNode(line));
  });
  const key = el.getAttribute("data-text-key");
  const parentLink = el.closest("a");
  if (parentLink && key) {
    if (key === "contact.email") {
      parentLink.href = `mailto:${trimmed}`;
    } else if (key === "contact.phone") {
      parentLink.href = `tel:${trimmed.replace(/\s+/g, "")}`;
    }
  }
  return true;
}

function isValidR2ImageRoute(url) {
  return (
    typeof url === "string" &&
    /^\/r2\/[a-zA-Z0-9][a-zA-Z0-9/_.-]*(?:\?w=\d{3,4})?$/.test(url) &&
    !url.includes("..")
  );
}

function stripQuery(url) {
  return String(url || "").split("?")[0];
}

function getTargetWidthForImg(imgEl) {
  if (!imgEl) return 720;
  const isCompactViewport = typeof window !== "undefined" && window.innerWidth <= 640;
  if (imgEl.closest(".hero-bg")) return isCompactViewport ? 720 : 1440;
  if (
    imgEl.closest(".signature-image") ||
    imgEl.closest(".luxury-img") ||
    imgEl.closest(".why-image") ||
    imgEl.classList.contains("vision-img-main")
  ) {
    return isCompactViewport ? 720 : 1000;
  }
  const bento = imgEl.closest(".bento-item");
  if (bento) {
    if (isCompactViewport) return 480;
    if (
      bento.classList.contains("bento-a") ||
      bento.classList.contains("bento-b") ||
      bento.classList.contains("bento-h") ||
      bento.classList.contains("bento-i") ||
      bento.classList.contains("bento-l")
    ) {
      return 720;
    }
    return 480;
  }
  return isCompactViewport ? 480 : 720;
}

function applyImageToElement(imgEl, url, altText, captionText) {
  if (!imgEl || !isValidR2ImageRoute(url)) return false;
  const rawUrl = stripQuery(url);
  const currentSrc = imgEl.getAttribute("src") || "";
  const currentDeferred = imgEl.dataset.deferredSrc || "";
  const alreadyBoundSameRaw =
    imgEl.dataset.r2Raw === rawUrl &&
    ((currentSrc && (currentSrc.startsWith("blob:") || stripQuery(currentSrc) === rawUrl)) ||
      (currentDeferred && stripQuery(currentDeferred) === rawUrl));

  const sizedUrl =
    alreadyBoundSameRaw && (currentDeferred || currentSrc)
      ? currentDeferred || currentSrc
      : `${rawUrl}?w=${getTargetWidthForImg(imgEl)}`;

  if (altText && imgEl.alt !== altText) imgEl.alt = altText;

  const isHeroImg = Boolean(imgEl.closest(".hero-bg")) || imgEl.getAttribute("fetchpriority") === "high";
  if (!alreadyBoundSameRaw) {
    imgEl.dataset.r2Raw = rawUrl;
    if (isHeroImg) {
      imgEl.decoding = "async";
      imgEl.src = sizedUrl;
    } else if (typeof window.__vireyaEnqueueImage === "function") {
      window.__vireyaEnqueueImage(imgEl, sizedUrl);
    } else {
      imgEl.decoding = "async";
      imgEl.src = sizedUrl;
    }
  }

  const bento = imgEl.closest(".bento-item");
  if (bento) {
    if (bento.getAttribute("data-src") !== sizedUrl) {
      bento.setAttribute("data-src", sizedUrl);
    }
    const fullUrl = `${rawUrl}?w=1440`;
    if (bento.getAttribute("data-full-src") !== fullUrl) {
      bento.setAttribute("data-full-src", fullUrl);
    }
    const isGeneric =
      !captionText || /^(gallery photo|slot\s+[a-z0-9]+|gallery\s+[0-9]+)$/i.test(captionText.trim());
    bento.setAttribute("data-caption", isGeneric ? "" : captionText);
    const mobCap = bento.querySelector(".bento-caption-mobile");
    if (mobCap) {
      if (isGeneric) mobCap.remove();
      else mobCap.textContent = captionText;
    }
  }
  return false;
}

let firebaseClientPromise = null;
function loadFirebaseClient() {
  if (!firebaseClientPromise) {
    firebaseClientPromise = import("/firebase-client.js");
  }
  return firebaseClientPromise;
}

async function hydrateSiteContentFromFirestore() {
  const earlyManifest = await (window.__vireyaManifestPromise || Promise.resolve(null));
  if (earlyManifest && typeof window.__applyVireyaManifest === "function") {
    window.__applyVireyaManifest(earlyManifest);
  }

  const {
    db,
    OperationType,
    handleFirestoreError,
    doc,
    collection,
    query,
    where,
    limit,
    getDoc,
    getDocs,
  } = await loadFirebaseClient();

  const isHomeHero = Boolean(document.querySelector("section.hero#home"));

  const [heroRes, textRes, imgRes, galRes] = await Promise.allSettled([
    getDoc(doc(db, "siteSettings", "hero")),
    getDocs(query(collection(db, "siteTexts"), where("status", "==", "Published"), limit(100))),
    getDocs(query(collection(db, "siteImages"), where("status", "==", "Published"), limit(100))),
    getDocs(query(collection(db, "gallery"), where("status", "==", "Published"), limit(50))),
  ]);

  let textLayoutChanged = false;

  if (heroRes.status === "fulfilled" && heroRes.value.exists()) {
    const h = heroRes.value.data();
    const visionBlocks = document.querySelectorAll(".vision-block p");
    if (isHomeHero) {
      const labelEl = document.querySelector(".hero-label");
      const headlineEl = document.querySelector(".hero h1");
      const descEl = document.querySelector(".hero p");
      const cta1 = document.querySelector(".hero-actions .btn-primary span");
      const cta2 = document.querySelector(".hero-actions .btn-outline span");
      if (labelEl && h.label && applySafeText(labelEl, h.label)) textLayoutChanged = true;
      if (headlineEl && h.headline && applySafeText(headlineEl, h.headline)) textLayoutChanged = true;
      if (descEl && h.subheadline && applySafeText(descEl, h.subheadline)) textLayoutChanged = true;
      if (cta1 && h.primaryCta && applySafeText(cta1, h.primaryCta)) textLayoutChanged = true;
      if (cta2 && h.secondaryCta && applySafeText(cta2, h.secondaryCta)) textLayoutChanged = true;
    }
    if (visionBlocks[0] && h.vision && applySafeText(visionBlocks[0], h.vision)) textLayoutChanged = true;
    if (visionBlocks[1] && h.mission && applySafeText(visionBlocks[1], h.mission)) textLayoutChanged = true;
  } else if (heroRes.status === "rejected") {
    const err = heroRes.reason;
    if (err instanceof Error && err.message.includes("Missing or insufficient permissions")) {
      handleFirestoreError(err, OperationType.GET, "siteSettings/hero");
    }
  }

  if (textRes.status === "fulfilled" && !textRes.value.empty) {
    const textMap = new Map();
    textRes.value.forEach((d) => {
      const item = d.data();
      if (item && typeof item.key === "string" && typeof item.content === "string") {
        textMap.set(item.key, item.content);
      }
    });
    document.querySelectorAll("[data-text-key]").forEach((el) => {
      const key = el.getAttribute("data-text-key");
      if (key && textMap.has(key)) {
        if (applySafeText(el, textMap.get(key))) textLayoutChanged = true;
      }
    });
  } else if (textRes.status === "rejected") {
    const err = textRes.reason;
    if (err instanceof Error && err.message.includes("Missing or insufficient permissions")) {
      handleFirestoreError(err, OperationType.LIST, "siteTexts");
    }
  }

  const appliedImageKeys = new Set();
  if (imgRes.status === "fulfilled" && !imgRes.value.empty) {
    const imgMap = new Map();
    imgRes.value.forEach((d) => {
      const item = d.data();
      if (item && typeof item.key === "string" && isValidR2ImageRoute(item.url)) {
        imgMap.set(item.key, item);
      }
    });
    document.querySelectorAll("img[data-image-key]").forEach((imgEl) => {
      const key = imgEl.getAttribute("data-image-key");
      const entry = key ? imgMap.get(key) : null;
      if (entry) {
        applyImageToElement(imgEl, entry.url, entry.alt, entry.label);
        appliedImageKeys.add(key);
      }
    });
  } else if (imgRes.status === "rejected") {
    const err = imgRes.reason;
    if (err instanceof Error && err.message.includes("Missing or insufficient permissions")) {
      handleFirestoreError(err, OperationType.LIST, "siteImages");
    }
  }

  if (galRes.status === "fulfilled" && !galRes.value.empty) {
    const galBySlot = new Map();
    galRes.value.forEach((d) => {
      const item = d.data();
      if (item && typeof item.slot === "string" && isValidR2ImageRoute(item.url)) {
        galBySlot.set(item.slot.trim().toLowerCase(), item);
      }
    });
    document.querySelectorAll(".bento-item[data-image-slot]").forEach((bento) => {
      const slotName = (bento.getAttribute("data-image-slot") || "").trim().toLowerCase();
      const imgEl = bento.querySelector("img[data-image-key]");
      const key = imgEl ? imgEl.getAttribute("data-image-key") : null;
      if (key && appliedImageKeys.has(key)) return;
      const entry = galBySlot.get(slotName);
      if (entry && imgEl) {
        applyImageToElement(imgEl, entry.url, entry.alt, entry.caption);
      }
    });
  } else if (galRes.status === "rejected") {
    const err = galRes.reason;
    if (err instanceof Error && err.message.includes("Missing or insufficient permissions")) {
      handleFirestoreError(err, OperationType.LIST, "gallery");
    }
  }
  if (textLayoutChanged) {
    if (typeof window.ScrollTrigger !== "undefined") {
      requestAnimationFrame(() => window.ScrollTrigger.refresh());
    }
    if (typeof window.__vireyaKickImageQueue === "function") {
      requestAnimationFrame(() => window.__vireyaKickImageQueue());
    }
  }
}

function scheduleFirestoreSync() {
  if (!window.__VIREYA_INITIAL_MANIFEST__) {
    hydrateSiteContentFromFirestore();
    return;
  }
  const runIdle = () => {
    if ("requestIdleCallback" in window) {
      window.requestIdleCallback(() => hydrateSiteContentFromFirestore(), { timeout: 2500 });
    } else {
      setTimeout(() => hydrateSiteContentFromFirestore(), 1200);
    }
  };
  if (document.readyState === "complete") {
    runIdle();
  } else {
    window.addEventListener("load", runIdle, { once: true });
  }
}

scheduleFirestoreSync();

const inquiryForm = document.getElementById("inquiryForm");
if (inquiryForm) {
  inquiryForm.addEventListener(
    "submit",
    async () => {
      const fullName = document.getElementById("fullName")?.value.trim() || "";
      const email = document.getElementById("email")?.value.trim() || "";
      if (!fullName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return;

      const {
        auth,
        db,
        OperationType,
        handleFirestoreError,
        collection,
        addDoc,
        serverTimestamp,
      } = await loadFirebaseClient();

      const user = auth.currentUser;
      if (!user || !user.emailVerified) return;

      const payload = {
        code: `INQ-${String(Date.now()).slice(-6)}`,
        fullName: fullName.slice(0, 120),
        email: email.slice(0, 160),
        country: (document.getElementById("country")?.value.trim() || "").slice(0, 80),
        travelDate: (document.getElementById("travelDate")?.value || "").slice(0, 20),
        travellers: Math.max(1, Math.min(50, Number(document.getElementById("travellers")?.value) || 2)),
        pkg: (document.getElementById("package")?.value || "Custom Journey").slice(0, 120),
        message: (document.getElementById("message")?.value.trim() || "").slice(0, 1500),
        stage: "New",
        ownerId: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      try {
        await addDoc(collection(db, "inquiries"), payload);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, "inquiries");
      }
    },
    true
  );
}
