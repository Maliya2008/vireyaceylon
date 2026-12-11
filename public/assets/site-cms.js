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
  const card = imgEl.closest(".bento-item, .gallery-card");
  if (card) {
    if (isCompactViewport) return 480;
    if (card.classList.contains("gallery-card")) return 720;
    if (
      card.classList.contains("bento-a") ||
      card.classList.contains("bento-b") ||
      card.classList.contains("bento-h") ||
      card.classList.contains("bento-i") ||
      card.classList.contains("bento-l")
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

  const card = imgEl.closest(".bento-item, .gallery-card");
  if (card) {
    if (card.getAttribute("data-src") !== sizedUrl) {
      card.setAttribute("data-src", sizedUrl);
    }
    const fullUrl = `${rawUrl}?w=1440`;
    if (card.getAttribute("data-full-src") !== fullUrl) {
      card.setAttribute("data-full-src", fullUrl);
    }
    const isGeneric =
      !captionText || /^(gallery photo|slot\s+[a-z0-9]+|gallery\s+[0-9]+)$/i.test(captionText.trim());
    card.setAttribute("data-caption", isGeneric ? "" : captionText);
    const mobCap = card.querySelector(".bento-caption-mobile");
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
    firebaseClientPromise = import("/firebase-client.js?v=20261211d");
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
    testConnection,
    doc,
    collection,
    query,
    where,
    limit,
    getDoc,
    getDocs,
    setDoc,
    serverTimestamp,
  } = await loadFirebaseClient();

  testConnection();

  const isHomeHero = Boolean(document.querySelector("section.hero#home"));
  const hasReviewsSection = Boolean(document.getElementById("reviewsList"));

  const [heroRes, textRes, imgRes, galRes, revRes] = await Promise.allSettled([
    getDoc(doc(db, "siteSettings", "hero")),
    getDocs(query(collection(db, "siteTexts"), where("status", "==", "Published"), limit(100))),
    getDocs(query(collection(db, "siteImages"), where("status", "==", "Published"), limit(100))),
    getDocs(query(collection(db, "gallery"), where("status", "==", "Published"), limit(50))),
    hasReviewsSection
      ? getDocs(query(collection(db, "reviews"), where("status", "==", "Published"), limit(50)))
      : Promise.resolve(null),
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

  const imgMap = new Map();
  const extraSiteGallery = [];
  if (imgRes.status === "fulfilled" && !imgRes.value.empty) {
    imgRes.value.forEach((d) => {
      const item = d.data();
      if (item && typeof item.key === "string" && isValidR2ImageRoute(item.url)) {
        imgMap.set(item.key, item);
        if (
          (item.section === "Gallery" || item.key.startsWith("gallery.")) &&
          !/^gallery\.[a-l]$/.test(item.key)
        ) {
          extraSiteGallery.push(item);
        }
      }
    });
    document.querySelectorAll("img[data-image-key]").forEach((imgEl) => {
      if (imgEl.closest(".bento-item, .gallery-card")) return;
      const key = imgEl.getAttribute("data-image-key");
      const entry = key ? imgMap.get(key) : null;
      if (entry) {
        applyImageToElement(imgEl, entry.url, entry.alt, entry.label);
      }
    });
  } else if (imgRes.status === "rejected") {
    const err = imgRes.reason;
    if (err instanceof Error && err.message.includes("Missing or insufficient permissions")) {
      handleFirestoreError(err, OperationType.LIST, "siteImages");
    }
  }

  const galBySlot = new Map();
  const galDocs = [];
  if (galRes.status === "fulfilled" && !galRes.value.empty) {
    galRes.value.forEach((d) => {
      const item = d.data();
      if (item && isValidR2ImageRoute(item.url)) {
        galDocs.push(item);
        if (typeof item.slot === "string") {
          galBySlot.set(item.slot.trim().toLowerCase(), item);
        }
      }
    });
  } else if (galRes.status === "rejected") {
    const err = galRes.reason;
    if (err instanceof Error && err.message.includes("Missing or insufficient permissions")) {
      handleFirestoreError(err, OperationType.LIST, "gallery");
    }
  }

  if (
    (imgRes.status === "fulfilled" || galRes.status === "fulfilled") &&
    (document.getElementById("bentoGallery") || document.getElementById("galleryGrid"))
  ) {
    const galleryEntries = [];
    const bentoLetters = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l"];
    for (const letter of bentoLetters) {
      const imgEntry = imgMap.get(`gallery.${letter}`);
      const galEntry = galBySlot.get(`slot ${letter}`);
      if (imgEntry) {
        galleryEntries.push({ url: imgEntry.url, alt: imgEntry.alt, caption: imgEntry.label });
      } else if (galEntry) {
        galleryEntries.push({ url: galEntry.url, alt: galEntry.alt, caption: galEntry.caption });
      }
    }
    extraSiteGallery
      .sort((a, b) => String(a.key || "").localeCompare(String(b.key || "")))
      .forEach((item) => {
        galleryEntries.push({ url: item.url, alt: item.alt, caption: item.label });
      });
    galDocs
      .slice()
      .sort((a, b) => String(a.code || a.slot || "").localeCompare(String(b.code || b.slot || ""), undefined, { numeric: true }))
      .forEach((item) => {
        galleryEntries.push({ url: item.url, alt: item.alt, caption: item.caption });
      });

    if (typeof window.__vireyaHydrateGalleryGrids === "function") {
      window.__vireyaHydrateGalleryGrids(galleryEntries);
    }
  }
  if (hasReviewsSection) {
    let liveReviews = Array.isArray(earlyManifest?.reviews) ? earlyManifest.reviews.slice() : [];
    if (revRes.status === "fulfilled" && revRes.value) {
      liveReviews = revRes.value.docs
        .map((d) => {
          const item = d.data() || {};
          const createdMs =
            item.createdAt && typeof item.createdAt.toMillis === "function"
              ? item.createdAt.toMillis()
              : item.createdAt && typeof item.createdAt.seconds === "number"
              ? item.createdAt.seconds * 1000
              : 0;
          return {
            id: d.id,
            authorName: String(item.authorName || ""),
            location: String(item.location || ""),
            journey: String(item.journey || ""),
            rating: Math.max(1, Math.min(5, Math.round(Number(item.rating) || 5))),
            comment: String(item.comment || ""),
            createdAtMs: createdMs,
          };
        })
        .filter((r) => r.authorName && r.comment)
        .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      window.__vireyaLiveReviewsLoaded = true;
      if (typeof window.__vireyaRenderReviews === "function") {
        window.__vireyaRenderReviews(liveReviews);
      }
    } else if (revRes.status === "rejected") {
      const err = revRes.reason;
      if (err instanceof Error && err.message.includes("Missing or insufficient permissions")) {
        handleFirestoreError(err, OperationType.LIST, "reviews");
      }
    }

    const reviewForm = document.getElementById("reviewForm");
    if (reviewForm && !reviewForm.dataset.bound) {
      reviewForm.dataset.bound = "1";
      const authorInput = document.getElementById("reviewAuthorName");
      const locationInput = document.getElementById("reviewLocation");
      const journeyInput = document.getElementById("reviewJourney");
      const ratingInput = document.getElementById("reviewRating");
      const commentInput = document.getElementById("reviewComment");
      const statusBox = document.getElementById("reviewFormStatus");
      const submitBtn = document.getElementById("reviewSubmitBtn");

      const showStatus = (type, message) => {
        if (!statusBox) return;
        statusBox.className = `form-status ${type}`;
        statusBox.textContent = message;
      };

      reviewForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (statusBox) {
          statusBox.className = "form-status";
          statusBox.textContent = "";
        }

        const authorName = String(authorInput?.value || "").trim().slice(0, 80);
        const location = String(locationInput?.value || "").trim().slice(0, 80);
        const journey = String(journeyInput?.value || "").trim().slice(0, 100);
        const comment = String(commentInput?.value || "").trim().slice(0, 1000);
        const ratingRaw = Math.round(Number(ratingInput?.value || 5));
        const rating = Number.isFinite(ratingRaw) ? Math.max(1, Math.min(5, ratingRaw)) : 5;

        const authorGroup = authorInput?.closest(".form-group");
        const commentGroup = commentInput?.closest(".form-group");
        if (authorGroup) authorGroup.classList.toggle("invalid", authorName.length < 2);
        if (commentGroup) commentGroup.classList.toggle("invalid", comment.length < 5);

        if (authorName.length < 2 || comment.length < 5) {
          showStatus("error", "Please enter your name (at least 2 characters) and a review (at least 5 characters).");
          return;
        }

        const reviewId = `rev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
        const path = `reviews/${reviewId}`;
        const labelSpan = submitBtn?.querySelector("span");
        if (submitBtn) submitBtn.disabled = true;
        if (labelSpan) labelSpan.textContent = "Publishing...";

        try {
          const writeReview = async () => {
            try {
              await setDoc(doc(db, "reviews", reviewId), {
                authorName,
                location,
                journey,
                rating,
                comment,
                status: "Published",
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            } catch (err) {
              handleFirestoreError(err, OperationType.CREATE, path);
            }
          };

          await writeReview();

          liveReviews = [
            {
              id: reviewId,
              authorName,
              location,
              journey,
              rating,
              comment,
              createdAtMs: Date.now(),
            },
            ...liveReviews,
          ];
          window.__vireyaLiveReviewsLoaded = true;
          if (typeof window.__vireyaRenderReviews === "function") {
            window.__vireyaRenderReviews(liveReviews);
          }

          reviewForm.reset();
          if (ratingInput) ratingInput.value = "5";
          const starPicker = document.getElementById("reviewStarPicker");
          const ratingLabel = document.getElementById("reviewStarLabel");
          if (starPicker) {
            starPicker.querySelectorAll(".star-btn").forEach((btn) => {
              const score = Number(btn.getAttribute("data-rating") || "0");
              btn.classList.add("is-active");
              btn.setAttribute("aria-checked", score === 5 ? "true" : "false");
            });
          }
          if (ratingLabel) ratingLabel.textContent = "5 / 5 — Extraordinary";
          showStatus("success", "Thank you — your review has been published.");
        } catch {
          showStatus("error", "Unable to publish your review right now. Please try again.");
        } finally {
          if (submitBtn) submitBtn.disabled = false;
          if (labelSpan) labelSpan.textContent = "Publish Review";
        }
      });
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
  if (!window.__VIREYA_INITIAL_MANIFEST__ || document.getElementById("reviewForm")) {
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
