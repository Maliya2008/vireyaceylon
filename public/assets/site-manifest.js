(function () {
  var MAX_CONCURRENT_FETCHES =
    typeof navigator !== "undefined" &&
    ((navigator.connection && navigator.connection.saveData) ||
      (typeof navigator.deviceMemory === "number" && navigator.deviceMemory <= 4) ||
      (typeof window !== "undefined" && window.innerWidth <= 640))
      ? 1
      : 2;

  var RAW_DOWNSCALE_THRESHOLD_BYTES = 220 * 1024;
  var processedUrlCache = new Map();
  var pendingMap = new Map();
  var activeFetchCount = 0;
  var resizeChain = Promise.resolve();
  var observer = null;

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
    var bento = imgEl.closest(".bento-item");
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

  function getViewportDistanceScore(el) {
    var rect = el.getBoundingClientRect();
    var vh = window.innerHeight || 800;
    var vw = window.innerWidth || 1200;
    var visibleY = rect.bottom > -80 && rect.top < vh + 80;
    var visibleX = rect.right > -80 && rect.left < vw + 80;
    if (visibleY && visibleX) return 0;
    var dy = rect.top > vh ? rect.top - vh : rect.bottom < 0 ? -rect.bottom : 0;
    var dx = rect.left > vw ? rect.left - vw : rect.right < 0 ? -rect.right : 0;
    return dy + dx * 0.5 + 1;
  }

  function pickNextJob() {
    var bestEl = null;
    var bestScore = Infinity;
    pendingMap.forEach(function (job, el) {
      if (!el.isConnected) {
        pendingMap.delete(el);
        return;
      }
      var score = job.intersecting ? getViewportDistanceScore(el) : 1e6 + getViewportDistanceScore(el);
      if (score < bestScore) {
        bestScore = score;
        bestEl = el;
      }
    });
    if (!bestEl || bestScore > 1e5) return null;
    var chosen = pendingMap.get(bestEl);
    pendingMap.delete(bestEl);
    return chosen;
  }

  function pumpQueue() {
    while (activeFetchCount < MAX_CONCURRENT_FETCHES) {
      var job = pickNextJob();
      if (!job) break;
      activeFetchCount++;
      (function (currentJob) {
        processSingleImage(currentJob.el, currentJob.url)
          .catch(function () {})
          .then(nextFrame)
          .then(function () {
            activeFetchCount--;
            pumpQueue();
          });
      })(job);
    }
  }

  function ensureObserver() {
    if (observer || typeof IntersectionObserver === "undefined") return observer;
    observer = new IntersectionObserver(
      function (entries) {
        var added = false;
        entries.forEach(function (entry) {
          var el = entry.target;
          var job = pendingMap.get(el);
          if (!job) {
            observer.unobserve(el);
            return;
          }
          job.intersecting = entry.isIntersecting;
          if (entry.isIntersecting) {
            added = true;
          }
        });
        if (added) pumpQueue();
      },
      { rootMargin: "360px 240px" }
    );
    return observer;
  }

  function enqueueDeferredImage(imgEl, sizedUrl) {
    if (!imgEl || !sizedUrl) return;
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

    var obs = ensureObserver();
    if (!obs) {
      pendingMap.set(imgEl, { el: imgEl, url: sizedUrl, intersecting: true });
      pumpQueue();
      return;
    }

    var rect = imgEl.getBoundingClientRect();
    var vh = window.innerHeight || 800;
    var vw = window.innerWidth || 1200;
    var nearNow = rect.bottom > -360 && rect.top < vh + 360 && rect.right > -240 && rect.left < vw + 240;

    pendingMap.set(imgEl, { el: imgEl, url: sizedUrl, intersecting: nearNow });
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
      var rect = el.getBoundingClientRect();
      var vh = window.innerHeight || 800;
      var vw = window.innerWidth || 1200;
      if (rect.bottom > -360 && rect.top < vh + 360 && rect.right > -240 && rect.left < vw + 240) {
        job.intersecting = true;
      }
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

    var bento = imgEl.closest(".bento-item");
    if (bento) {
      if (bento.getAttribute("data-src") !== sizedUrl) {
        bento.setAttribute("data-src", sizedUrl);
      }
      var fullUrl = rawUrl + "?w=1440";
      if (bento.getAttribute("data-full-src") !== fullUrl) {
        bento.setAttribute("data-full-src", fullUrl);
      }
      var isGeneric =
        !captionText || /^(gallery photo|slot\s+[a-z0-9]+|gallery\s+[0-9]+)$/i.test(captionText.trim());
      bento.setAttribute("data-caption", isGeneric ? "" : captionText);
      var mobCap = bento.querySelector(".bento-caption-mobile");
      if (mobCap) {
        if (isGeneric) mobCap.remove();
        else mobCap.textContent = captionText;
      }
    }
  }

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
    var appliedKeys = {};
    if (manifest.images) {
      document.querySelectorAll("img[data-image-key]").forEach(function (imgEl) {
        var key = imgEl.getAttribute("data-image-key");
        var entry = key ? manifest.images[key] : null;
        if (entry) {
          applyImg(imgEl, entry.url, entry.alt, entry.label);
          appliedKeys[key] = true;
        }
      });
    }
    if (manifest.gallery) {
      document.querySelectorAll(".bento-item[data-image-slot]").forEach(function (bento) {
        var slotName = (bento.getAttribute("data-image-slot") || "").trim().toLowerCase();
        var imgEl = bento.querySelector("img[data-image-key]");
        var key = imgEl ? imgEl.getAttribute("data-image-key") : null;
        if (key && appliedKeys[key]) return;
        var entry = manifest.gallery[slotName];
        if (entry && imgEl) {
          applyImg(imgEl, entry.url, entry.alt, entry.caption);
        }
      });
    }
  };

  function hydrateDeferredDomImages() {
    document.querySelectorAll("img[data-deferred-src]").forEach(function (imgEl) {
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
        hydrateDeferredDomImages();
        window.__applyVireyaManifest(manifest);
      }, { once: true });
    } else {
      hydrateDeferredDomImages();
      window.__applyVireyaManifest(manifest);
    }
    return manifest;
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", hydrateDeferredDomImages, { once: true });
  } else {
    hydrateDeferredDomImages();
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
