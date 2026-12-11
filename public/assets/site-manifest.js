(function () {
  var MAX_CONCURRENT_FETCHES =
    typeof navigator !== "undefined" &&
    ((navigator.connection && navigator.connection.saveData) ||
      (typeof navigator.deviceMemory === "number" && navigator.deviceMemory <= 4) ||
      (typeof window !== "undefined" && window.innerWidth <= 640))
      ? 1
      : 2;

  var GALLERY_ROW_CONCURRENCY =
    typeof navigator !== "undefined" &&
    ((navigator.connection && navigator.connection.saveData) ||
      (typeof navigator.deviceMemory === "number" && navigator.deviceMemory <= 4) ||
      (typeof window !== "undefined" && window.innerWidth <= 640))
      ? 2
      : 5;

  var RAW_DOWNSCALE_THRESHOLD_BYTES = 220 * 1024;
  var processedUrlCache = new Map();
  var pendingMap = new Map();
  var inFlightJobs = new Set();
  var activeFetchCount = 0;
  var activeGalleryFetchCount = 0;
  var resizeChain = Promise.resolve();
  var observer = null;
  var galleryObserver = null;
  var galleryScrollBound = false;
  var galleryScrollRaf = 0;

  function isValidR2(url) {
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
    var isCompactViewport = typeof window !== "undefined" && window.innerWidth <= 640;
    if (imgEl.closest(".hero-bg")) return isCompactViewport ? 720 : 1440;
    if (
      imgEl.closest(".signature-image") ||
      imgEl.closest(".luxury-img") ||
      imgEl.closest(".why-image") ||
      imgEl.classList.contains("vision-img-main")
    ) {
      return isCompactViewport ? 640 : 960;
    }
    var card = imgEl.closest(".bento-item, .gallery-card");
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

  function buildSizedUrl(imgEl, rawUrl) {
    return stripQuery(rawUrl) + "?w=" + getTargetWidthForImg(imgEl);
  }

  function nextFrame() {
    return new Promise(function (resolve) {
      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(function () {
          setTimeout(resolve, 12);
        });
      } else {
        setTimeout(resolve, 16);
      }
    });
  }

  function runExclusiveResize(taskFn) {
    var next = resizeChain.then(taskFn, taskFn);
    resizeChain = next.catch(function () {});
    return next;
  }

  function downscaleBlobToObjectUrl(blob, maxWidth) {
    return runExclusiveResize(async function () {
      if (typeof createImageBitmap !== "function") {
        return URL.createObjectURL(blob);
      }
      var bitmap = null;
      try {
        try {
          bitmap = await createImageBitmap(blob, {
            resizeWidth: maxWidth,
            resizeQuality: "medium",
          });
        } catch {
          bitmap = await createImageBitmap(blob);
        }

        var srcW = bitmap.width || 0;
        var srcH = bitmap.height || 0;
        if (!srcW || !srcH) {
          bitmap.close();
          return URL.createObjectURL(blob);
        }

        if (srcW <= maxWidth && blob.size <= 350 * 1024) {
          bitmap.close();
          return URL.createObjectURL(blob);
        }

        var outW = Math.min(srcW, maxWidth);
        var outH = Math.max(1, Math.round((srcH / srcW) * outW));
        var canvas = document.createElement("canvas");
        canvas.width = outW;
        canvas.height = outH;
        var ctx = canvas.getContext("2d", { alpha: false });
        if (!ctx) {
          bitmap.close();
          return URL.createObjectURL(blob);
        }
        ctx.drawImage(bitmap, 0, 0, outW, outH);
        bitmap.close();
        bitmap = null;

        var compressedBlob = await new Promise(function (resolve) {
          canvas.toBlob(
            function (resBlob) {
              if (resBlob && resBlob.size > 0) {
                resolve(resBlob);
                return;
              }
              canvas.toBlob(resolve, "image/jpeg", 0.8);
            },
            "image/webp",
            0.78
          );
        });

        canvas.width = 0;
        canvas.height = 0;

        if (compressedBlob && compressedBlob.size > 0) {
          return URL.createObjectURL(compressedBlob);
        }
        return URL.createObjectURL(blob);
      } catch {
        if (bitmap && typeof bitmap.close === "function") {
          try {
            bitmap.close();
          } catch {}
        }
        return URL.createObjectURL(blob);
      }
    });
  }

  function waitImgReady(imgEl, srcUrl) {
    return new Promise(function (resolve) {
      var settled = false;
      var timer = setTimeout(finish, 4500);
      function finish() {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        imgEl.removeEventListener("load", onLoad);
        imgEl.removeEventListener("error", finish);
        resolve();
      }
      function onLoad() {
        if (typeof imgEl.decode === "function") {
          imgEl.decode().then(finish, finish);
        } else {
          finish();
        }
      }
      imgEl.addEventListener("load", onLoad, { once: true });
      imgEl.addEventListener("error", finish, { once: true });
      imgEl.loading = "eager";
      imgEl.decoding = "async";
      imgEl.src = srcUrl;
      if (imgEl.complete && imgEl.naturalWidth > 0) {
        onLoad();
      }
    });
  }

  async function processSingleImage(imgEl, targetUrl) {
    if (!imgEl || !targetUrl) return;
    imgEl.setAttribute("data-img-state", "loading");
    try {
      var cachedUrl = processedUrlCache.get(targetUrl);
      if (cachedUrl) {
        await waitImgReady(imgEl, cachedUrl);
        imgEl.setAttribute("data-img-state", "ready");
        return;
      }

      var targetW = getTargetWidthForImg(imgEl);
      var res = await fetch(targetUrl, { credentials: "same-origin" });
      if (!res.ok) {
        await waitImgReady(imgEl, targetUrl);
        imgEl.setAttribute("data-img-state", "ready");
        return;
      }

      var blob = await res.blob();
      var finalUrl = "";
      if (blob.size > RAW_DOWNSCALE_THRESHOLD_BYTES) {
        finalUrl = await downscaleBlobToObjectUrl(blob, targetW);
      } else {
        finalUrl = URL.createObjectURL(blob);
      }

      processedUrlCache.set(targetUrl, finalUrl);
      await waitImgReady(imgEl, finalUrl);
      imgEl.setAttribute("data-img-state", "ready");
    } catch {
      await waitImgReady(imgEl, targetUrl);
      imgEl.setAttribute("data-img-state", "ready");
    }
  }

  function isElementNearViewport(el, isGallery) {
    if (!el || !el.isConnected) return false;
    var rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return false;
    var vh = window.innerHeight || 800;
    var vw = window.innerWidth || 1200;
    var marginY = isGallery ? 40 : 360;
    var marginX = isGallery ? 0 : 240;
    return (
      rect.bottom > -marginY &&
      rect.top < vh + marginY &&
      rect.right > -marginX &&
      rect.left < vw + marginX
    );
  }

  function getViewportDistanceScore(el, isGallery) {
    var rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return Infinity;
    if (isGallery) {
      var rowBucket = Math.round((rect.top + 4000) / 32);
      var colLeft = Math.max(0, Math.round(rect.left));
      return rowBucket * 10000 + colLeft;
    }
    var vh = window.innerHeight || 800;
    var vw = window.innerWidth || 1200;
    var visibleY = rect.bottom > -80 && rect.top < vh + 80;
    var visibleX = rect.right > -80 && rect.left < vw + 80;
    if (visibleY && visibleX) return 0;
    var dy = rect.top > vh ? rect.top - vh : rect.bottom < 0 ? -rect.bottom : 0;
    var dx = rect.left > vw ? rect.left - vw : rect.right < 0 ? -rect.right : 0;
    return dy + dx * 0.5 + 1;
  }

  function getActiveGalleryRowTopLimit() {
    var minRowTop = Infinity;
    pendingMap.forEach(function (job, el) {
      if (!job.isGallery || !job.intersecting || !el.isConnected) return;
      var rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && rect.top < minRowTop) {
        minRowTop = rect.top;
      }
    });
    inFlightJobs.forEach(function (job) {
      if (!job.isGallery || !job.el.isConnected) return;
      var rect = job.el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < minRowTop) {
        minRowTop = rect.top;
      }
    });
    return minRowTop;
  }

  function pickNextJob(allowGalleryOnly) {
    var bestEl = null;
    var bestScore = Infinity;
    var galleryRowTopLimit = getActiveGalleryRowTopLimit();

    pendingMap.forEach(function (job, el) {
      if (!el.isConnected) {
        pendingMap.delete(el);
        return;
      }
      if (!job.intersecting) return;
      if (allowGalleryOnly && !job.isGallery) return;

      var rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;

      if (job.isGallery && rect.top > galleryRowTopLimit + 32) {
        return;
      }

      var score = getViewportDistanceScore(el, job.isGallery);
      if (score < bestScore) {
        bestScore = score;
        bestEl = el;
      }
    });

    if (!bestEl) return null;
    var chosen = pendingMap.get(bestEl);
    pendingMap.delete(bestEl);
    return chosen;
  }

  function startJob(currentJob) {
    activeFetchCount++;
    if (currentJob.isGallery) activeGalleryFetchCount++;
    inFlightJobs.add(currentJob);
    processSingleImage(currentJob.el, currentJob.url)
      .catch(function () {})
      .then(nextFrame)
      .then(function () {
        inFlightJobs.delete(currentJob);
        activeFetchCount--;
        if (currentJob.isGallery) activeGalleryFetchCount--;
        pumpQueue();
      });
  }

  function pumpQueue() {
    while (activeFetchCount < MAX_CONCURRENT_FETCHES) {
      var job = pickNextJob(false);
      if (!job) break;
      startJob(job);
    }
    while (activeGalleryFetchCount < GALLERY_ROW_CONCURRENCY) {
      var galleryJob = pickNextJob(true);
      if (!galleryJob) break;
      startJob(galleryJob);
    }
  }

  function handleObserverEntries(entries, targetObs) {
    var added = false;
    entries.forEach(function (entry) {
      var el = entry.target;
      var job = pendingMap.get(el);
      if (!job) {
        if (targetObs) targetObs.unobserve(el);
        return;
      }
      job.intersecting = entry.isIntersecting;
      if (entry.isIntersecting) {
        added = true;
      }
    });
    if (added) pumpQueue();
  }

  function ensureObserver() {
    if (observer || typeof IntersectionObserver === "undefined") return observer;
    observer = new IntersectionObserver(
      function (entries) {
        handleObserverEntries(entries, observer);
      },
      { rootMargin: "360px 240px" }
    );
    return observer;
  }

  function ensureGalleryObserver() {
    if (galleryObserver || typeof IntersectionObserver === "undefined") return galleryObserver;
    galleryObserver = new IntersectionObserver(
      function (entries) {
        handleObserverEntries(entries, galleryObserver);
      },
      { rootMargin: "40px 0px", threshold: 0.01 }
    );
    return galleryObserver;
  }

  function bindGalleryScrollKick() {
    if (galleryScrollBound || typeof window === "undefined") return;
    galleryScrollBound = true;
    var scheduleKick = function () {
      if (galleryScrollRaf) return;
      galleryScrollRaf = requestAnimationFrame(function () {
        galleryScrollRaf = 0;
        if (typeof window.__vireyaKickImageQueue === "function") {
          window.__vireyaKickImageQueue();
        }
      });
    };
    window.addEventListener("scroll", scheduleKick, { passive: true });
    window.addEventListener("resize", scheduleKick, { passive: true });
  }

  function enqueueDeferredImage(imgEl, sizedUrl) {
    if (!imgEl || !sizedUrl) return;
    var existing = pendingMap.get(imgEl);
    if (existing && existing.url === sizedUrl) {
      return;
    }

    imgEl.dataset.deferredSrc = sizedUrl;
    if (imgEl.getAttribute("data-img-state") !== "ready") {
      imgEl.setAttribute("data-img-state", "pending");
    }

    var cachedUrl = processedUrlCache.get(sizedUrl);
    if (cachedUrl) {
      waitImgReady(imgEl, cachedUrl).then(function () {
        imgEl.setAttribute("data-img-state", "ready");
      });
      return;
    }

    var isGallery = Boolean(imgEl.closest("#galleryGrid"));
    if (isGallery) bindGalleryScrollKick();

    var obs = isGallery ? ensureGalleryObserver() : ensureObserver();
    if (!obs) {
      pendingMap.set(imgEl, { el: imgEl, url: sizedUrl, isGallery: isGallery, intersecting: true });
      pumpQueue();
      return;
    }

    var nearNow = isElementNearViewport(imgEl, isGallery);
    pendingMap.set(imgEl, { el: imgEl, url: sizedUrl, isGallery: isGallery, intersecting: nearNow });
    obs.observe(imgEl);
    if (nearNow) pumpQueue();
  }

  window.__vireyaEnqueueImage = enqueueDeferredImage;
  window.__vireyaResolveLightboxUrl = async function (targetUrl) {
    if (!targetUrl || !isValidR2(targetUrl)) return targetUrl;
    var cached = processedUrlCache.get(targetUrl);
    if (cached) return cached;
    try {
      var res = await fetch(targetUrl, { credentials: "same-origin" });
      if (!res.ok) return targetUrl;
      var blob = await res.blob();
      var finalUrl =
        blob.size > RAW_DOWNSCALE_THRESHOLD_BYTES
          ? await downscaleBlobToObjectUrl(blob, 1440)
          : URL.createObjectURL(blob);
      processedUrlCache.set(targetUrl, finalUrl);
      return finalUrl;
    } catch {
      return targetUrl;
    }
  };
  window.__vireyaKickImageQueue = function () {
    pendingMap.forEach(function (job, el) {
      job.intersecting = isElementNearViewport(el, job.isGallery);
    });
    pumpQueue();
  };

  function applyText(el, val) {
    if (!el || typeof val !== "string" || !val.trim()) return;
    var trimmed = val.trim();
    if (el.textContent.trim() === trimmed && !/\r?\n/.test(val)) return;
    var lines = val.split(/\r?\n/);
    el.textContent = "";
    lines.forEach(function (line, i) {
      if (i > 0) el.appendChild(document.createElement("br"));
      el.appendChild(document.createTextNode(line));
    });
    var key = el.getAttribute("data-text-key");
    var parentLink = el.closest("a");
    if (parentLink && key) {
      if (key === "contact.email") {
        parentLink.href = "mailto:" + trimmed;
      } else if (key === "contact.phone") {
        parentLink.href = "tel:" + trimmed.replace(/\s+/g, "");
      }
    }
  }

  function applyImg(imgEl, url, altText, captionText) {
    if (!imgEl || !isValidR2(url)) return;
    var rawUrl = stripQuery(url);
    var currentSrc = imgEl.getAttribute("src") || "";
    var currentDeferred = imgEl.dataset.deferredSrc || "";
    var alreadyBoundSameRaw =
      imgEl.dataset.r2Raw === rawUrl &&
      ((currentSrc && (currentSrc.startsWith("blob:") || stripQuery(currentSrc) === rawUrl)) ||
        (currentDeferred && stripQuery(currentDeferred) === rawUrl));

    var sizedUrl =
      alreadyBoundSameRaw && (currentDeferred || currentSrc)
        ? currentDeferred || currentSrc
        : buildSizedUrl(imgEl, rawUrl);

    if (altText && imgEl.alt !== altText) imgEl.alt = altText;

    var isHeroImg = Boolean(imgEl.closest(".hero-bg")) || imgEl.getAttribute("fetchpriority") === "high";
    if (!alreadyBoundSameRaw) {
      imgEl.dataset.r2Raw = rawUrl;
      if (isHeroImg) {
        imgEl.decoding = "async";
        imgEl.src = sizedUrl;
      } else {
        enqueueDeferredImage(imgEl, sizedUrl);
      }
    } else if (!isHeroImg && currentDeferred && !currentSrc) {
      enqueueDeferredImage(imgEl, currentDeferred);
    }

    var card = imgEl.closest(".bento-item, .gallery-card");
    if (card) {
      if (card.getAttribute("data-src") !== sizedUrl) {
        card.setAttribute("data-src", sizedUrl);
      }
      var fullUrl = rawUrl + "?w=1440";
      if (card.getAttribute("data-full-src") !== fullUrl) {
        card.setAttribute("data-full-src", fullUrl);
      }
      var isGeneric =
        !captionText || /^(gallery photo|slot\s+[a-z0-9]+|gallery\s+[0-9]+)$/i.test(captionText.trim());
      card.setAttribute("data-caption", isGeneric ? "" : captionText);
      var mobCap = card.querySelector(".bento-caption-mobile");
      if (isGeneric) {
        if (mobCap) mobCap.remove();
      } else if (mobCap) {
        mobCap.textContent = captionText;
      } else if (card.classList.contains("bento-item")) {
        var overlay = document.createElement("span");
        overlay.className = "bento-caption-mobile";
        overlay.textContent = captionText;
        card.appendChild(overlay);
      }
    }
  }

  function clearGalleryCardEl(cardEl) {
    if (!cardEl) return;
    cardEl.setAttribute("data-src", "");
    cardEl.setAttribute("data-full-src", "");
    cardEl.setAttribute("data-caption", "");
    var mobCap = cardEl.querySelector(".bento-caption-mobile");
    if (mobCap) mobCap.remove();
    var imgEl = cardEl.querySelector("img");
    if (imgEl) {
      pendingMap.delete(imgEl);
      if (observer) observer.unobserve(imgEl);
      if (galleryObserver) galleryObserver.unobserve(imgEl);
      delete imgEl.dataset.r2Raw;
      delete imgEl.dataset.deferredSrc;
      imgEl.removeAttribute("data-img-state");
      imgEl.removeAttribute("src");
    }
  }

  function dedupeGalleryEntries(entries) {
    var out = [];
    var seen = new Set();
    (entries || []).forEach(function (entry) {
      if (!entry || !isValidR2(entry.url)) return;
      var raw = stripQuery(entry.url);
      if (seen.has(raw)) return;
      seen.add(raw);
      out.push({
        url: raw,
        alt: entry.alt || "Vireya Ceylon gallery photograph",
        caption: entry.caption || "",
      });
    });
    return out;
  }

  function buildGalleryEntriesFromManifest(manifest) {
    if (!manifest || typeof manifest !== "object") return [];
    if (Array.isArray(manifest.galleryAll)) {
      return dedupeGalleryEntries(manifest.galleryAll);
    }
    var list = [];
    var letters = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l"];
    letters.forEach(function (letter) {
      var key = "gallery." + letter;
      var slotKey = "slot " + letter;
      var imgItem = manifest.images && manifest.images[key];
      var galItem = manifest.gallery && manifest.gallery[slotKey];
      if (imgItem && isValidR2(imgItem.url)) {
        list.push({ url: imgItem.url, alt: imgItem.alt, caption: imgItem.label });
      } else if (galItem && isValidR2(galItem.url)) {
        list.push({ url: galItem.url, alt: galItem.alt, caption: galItem.caption });
      }
    });
    if (manifest.images) {
      Object.keys(manifest.images).sort().forEach(function (key) {
        if (key.indexOf("gallery.") === 0 && letters.indexOf(key.slice(8)) === -1) {
          var item = manifest.images[key];
          if (item && isValidR2(item.url)) {
            list.push({ url: item.url, alt: item.alt, caption: item.label });
          }
        }
      });
    }
    if (manifest.gallery) {
      Object.keys(manifest.gallery).sort().forEach(function (slotName) {
        if (slotName.indexOf("slot ") === 0 && letters.indexOf(slotName.slice(5)) === -1) {
          var item = manifest.gallery[slotName];
          if (item && isValidR2(item.url)) {
            list.push({ url: item.url, alt: item.alt, caption: item.caption });
          }
        } else if (slotName.indexOf("slot ") !== 0) {
          var gItem = manifest.gallery[slotName];
          if (gItem && isValidR2(gItem.url)) {
            list.push({ url: gItem.url, alt: gItem.alt, caption: gItem.caption });
          }
        }
      });
    }
    return dedupeGalleryEntries(list);
  }

  window.__vireyaHydrateGalleryGrids = function (rawEntries) {
    var entries = dedupeGalleryEntries(rawEntries);
    var letters = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l"];

    var bentoGrid = document.getElementById("bentoGallery");
    if (bentoGrid) {
      var homeEntries = entries.slice(0, letters.length);
      var bentoCards = Array.from(bentoGrid.querySelectorAll(".bento-item"));
      bentoCards.forEach(function (cardEl, idx) {
        letters.forEach(function (l) { cardEl.classList.remove("bento-" + l); });
        if (idx < homeEntries.length) {
          cardEl.classList.add("bento-" + letters[idx]);
          var imgEl = cardEl.querySelector("img");
          if (imgEl) {
            applyImg(imgEl, homeEntries[idx].url, homeEntries[idx].alt, homeEntries[idx].caption);
          }
        } else {
          clearGalleryCardEl(cardEl);
        }
      });
      bentoGrid.setAttribute("data-count", String(homeEntries.length));
    }

    var galleryGrid = document.getElementById("galleryGrid");
    if (galleryGrid) {
      galleryGrid.querySelectorAll("[data-extra-gallery]").forEach(function (el) {
        el.remove();
      });
      var baseCards = Array.from(galleryGrid.querySelectorAll(".gallery-card"));
      entries.forEach(function (entry, idx) {
        var cardEl = baseCards[idx];
        if (!cardEl) {
          cardEl = document.createElement("div");
          cardEl.className = "gallery-card";
          cardEl.setAttribute("data-extra-gallery", "1");
          cardEl.setAttribute("data-src", "");
          var newImg = document.createElement("img");
          newImg.loading = "lazy";
          newImg.decoding = "async";
          cardEl.appendChild(newImg);
          galleryGrid.appendChild(cardEl);
        }
        var imgEl = cardEl.querySelector("img");
        if (imgEl) {
          applyImg(imgEl, entry.url, entry.alt, entry.caption);
        }
      });
      for (var j = entries.length; j < baseCards.length; j++) {
        clearGalleryCardEl(baseCards[j]);
      }
    }

    if (typeof window.__vireyaKickImageQueue === "function") {
      window.__vireyaKickImageQueue();
    }
    if (typeof window.ScrollTrigger !== "undefined") {
      requestAnimationFrame(function () {
        window.ScrollTrigger.refresh();
      });
    }
  };

  var reviewsExpanded = false;
  var lastRenderedReviews = [];

  function createStarSvg(filled) {
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    if (!filled) svg.setAttribute("class", "is-dim");
    var path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "M12 2.6l2.9 5.88 6.49.94-4.7 4.58 1.11 6.46L12 17.4l-5.8 3.06 1.11-6.46-4.7-4.58 6.49-.94z");
    svg.appendChild(path);
    return svg;
  }

  function formatReviewDate(ms) {
    if (!ms || !Number.isFinite(ms)) return "";
    try {
      return new Date(ms).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
    } catch {
      return "";
    }
  }

  window.__vireyaRenderReviews = function (reviews) {
    var listEl = document.getElementById("reviewsList");
    var summaryScoreEl = document.getElementById("reviewsSummaryScore");
    var moreBtn = document.getElementById("reviewsMoreBtn");
    if (!listEl) return;

    var normalized = Array.isArray(reviews) ? reviews.slice() : [];
    lastRenderedReviews = normalized;

    listEl.textContent = "";

    if (!normalized.length) {
      if (summaryScoreEl) summaryScoreEl.textContent = "";
      if (moreBtn) moreBtn.style.display = "none";
      var emptyDiv = document.createElement("div");
      emptyDiv.className = "reviews-empty";
      emptyDiv.textContent = "No reviews yet — be the first guest to share your Vireya Ceylon experience.";
      listEl.appendChild(emptyDiv);
      return;
    }

    var totalRating = normalized.reduce(function (sum, item) {
      var r = Number(item && item.rating);
      return sum + (Number.isFinite(r) ? Math.max(1, Math.min(5, r)) : 5);
    }, 0);
    var avg = (totalRating / normalized.length).toFixed(1);

    if (summaryScoreEl) {
      summaryScoreEl.textContent = "";
      var avgStrong = document.createElement("strong");
      avgStrong.textContent = avg + " / 5";
      var sep = document.createElement("span");
      sep.textContent = "·";
      sep.setAttribute("aria-hidden", "true");
      var countSpan = document.createElement("span");
      countSpan.textContent = normalized.length + (normalized.length === 1 ? " review" : " reviews");
      summaryScoreEl.appendChild(avgStrong);
      summaryScoreEl.appendChild(sep);
      summaryScoreEl.appendChild(countSpan);
    }

    var visibleCount = reviewsExpanded ? normalized.length : Math.min(normalized.length, 4);
    normalized.slice(0, visibleCount).forEach(function (item) {
      var card = document.createElement("article");
      card.className = "review-card";

      var head = document.createElement("div");
      head.className = "review-card-head";

      var meta = document.createElement("div");
      meta.className = "review-meta";

      var authorSpan = document.createElement("span");
      authorSpan.className = "review-author";
      authorSpan.textContent = String(item.authorName || "Guest");
      meta.appendChild(authorSpan);

      if (item.location) {
        var sep1 = document.createElement("span");
        sep1.className = "review-sep";
        sep1.setAttribute("aria-hidden", "true");
        sep1.textContent = "·";
        var locSpan = document.createElement("span");
        locSpan.textContent = String(item.location);
        meta.appendChild(sep1);
        meta.appendChild(locSpan);
      }

      var dateText = formatReviewDate(item.createdAtMs);
      if (dateText) {
        var sep2 = document.createElement("span");
        sep2.className = "review-sep";
        sep2.setAttribute("aria-hidden", "true");
        sep2.textContent = "·";
        var dateSpan = document.createElement("span");
        dateSpan.textContent = dateText;
        meta.appendChild(sep2);
        meta.appendChild(dateSpan);
      }

      var stars = document.createElement("div");
      stars.className = "review-stars";
      var starCount = Math.max(1, Math.min(5, Math.round(Number(item.rating) || 5)));
      stars.setAttribute("aria-label", starCount + " out of 5 stars");
      for (var s = 1; s <= 5; s++) {
        stars.appendChild(createStarSvg(s <= starCount));
      }

      head.appendChild(meta);
      head.appendChild(stars);
      card.appendChild(head);

      var commentP = document.createElement("p");
      commentP.className = "review-comment";
      commentP.textContent = String(item.comment || "");
      card.appendChild(commentP);

      if (item.journey) {
        var journeyDiv = document.createElement("div");
        journeyDiv.className = "review-journey-note";
        journeyDiv.textContent = String(item.journey);
        card.appendChild(journeyDiv);
      }

      listEl.appendChild(card);
    });

    if (moreBtn) {
      if (normalized.length > 4) {
        moreBtn.style.display = "inline-flex";
        moreBtn.textContent = reviewsExpanded
          ? "Show fewer reviews"
          : "Show all " + normalized.length + " reviews";
        if (!moreBtn.dataset.bound) {
          moreBtn.dataset.bound = "1";
          moreBtn.addEventListener("click", function () {
            reviewsExpanded = !reviewsExpanded;
            window.__vireyaRenderReviews(lastRenderedReviews);
          });
        }
      } else {
        moreBtn.style.display = "none";
      }
    }
  };

  function preloadUrl(url, highPriority) {
    if (!isValidR2(url) || !document.head) return;
    if (document.head.querySelector('link[rel="preload"][href="' + url + '"]')) return;
    var link = document.createElement("link");
    link.rel = "preload";
    link.as = "image";
    link.href = url;
    if (highPriority) link.setAttribute("fetchpriority", "high");
    document.head.appendChild(link);
  }

  window.__applyVireyaManifest = function (manifest) {
    if (!manifest || typeof manifest !== "object") return;
    var isHomeHero = Boolean(document.querySelector("section.hero#home"));
    var h = manifest.hero;
    if (h) {
      var visionBlocks = document.querySelectorAll(".vision-block p");
      if (isHomeHero) {
        if (h.label) applyText(document.querySelector(".hero-label"), h.label);
        if (h.headline) applyText(document.querySelector(".hero h1"), h.headline);
        if (h.subheadline) applyText(document.querySelector(".hero p"), h.subheadline);
        if (h.primaryCta) applyText(document.querySelector(".hero-actions .btn-primary span"), h.primaryCta);
        if (h.secondaryCta) applyText(document.querySelector(".hero-actions .btn-outline span"), h.secondaryCta);
      }
      if (h.vision && visionBlocks[0]) applyText(visionBlocks[0], h.vision);
      if (h.mission && visionBlocks[1]) applyText(visionBlocks[1], h.mission);
    }
    if (manifest.texts) {
      document.querySelectorAll("[data-text-key]").forEach(function (el) {
        var key = el.getAttribute("data-text-key");
        if (key && typeof manifest.texts[key] === "string") {
          applyText(el, manifest.texts[key]);
        }
      });
    }
    if (manifest.images) {
      document.querySelectorAll("img[data-image-key]").forEach(function (imgEl) {
        if (imgEl.closest(".bento-item, .gallery-card")) return;
        var key = imgEl.getAttribute("data-image-key");
        var entry = key ? manifest.images[key] : null;
        if (entry) {
          applyImg(imgEl, entry.url, entry.alt, entry.label);
        }
      });
    }
    if (document.getElementById("bentoGallery") || document.getElementById("galleryGrid")) {
      window.__vireyaHydrateGalleryGrids(buildGalleryEntriesFromManifest(manifest));
    }
    if (document.getElementById("reviewsList") && Array.isArray(manifest.reviews) && !window.__vireyaLiveReviewsLoaded) {
      window.__vireyaRenderReviews(manifest.reviews);
    }
  };

  function hydrateDeferredDomImages() {
    document.querySelectorAll("img[data-deferred-src]").forEach(function (imgEl) {
      var card = imgEl.closest(".bento-item, .gallery-card");
      if (card && !card.getAttribute("data-src")) return;
      var deferred = imgEl.dataset.deferredSrc;
      if (deferred && !imgEl.getAttribute("src")) {
        enqueueDeferredImage(imgEl, deferred);
      }
    });
  }

  function bootWithManifest(manifest) {
    if (!manifest) return null;
    if (
      !window.__VIREYA_INITIAL_MANIFEST__ &&
      Array.isArray(manifest.preload) &&
      manifest.preload[0]
    ) {
      var heroWidth = typeof window !== "undefined" && window.innerWidth <= 640 ? 720 : 1440;
      preloadUrl(stripQuery(manifest.preload[0]) + "?w=" + heroWidth, true);
    }
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () {
        window.__applyVireyaManifest(manifest);
        hydrateDeferredDomImages();
        window.__vireyaKickImageQueue();
      }, { once: true });
    } else {
      window.__applyVireyaManifest(manifest);
      hydrateDeferredDomImages();
      window.__vireyaKickImageQueue();
    }
    return manifest;
  }

  if (!window.__VIREYA_INITIAL_MANIFEST__) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", hydrateDeferredDomImages, { once: true });
    } else {
      hydrateDeferredDomImages();
    }
  }

  if (window.__VIREYA_INITIAL_MANIFEST__) {
    window.__vireyaManifestPromise = Promise.resolve(bootWithManifest(window.__VIREYA_INITIAL_MANIFEST__));
  } else {
    window.__vireyaManifestPromise = fetch("/api/r2/manifest", { credentials: "same-origin" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(bootWithManifest)
      .catch(function () { return null; });
  }
})();
