(function () {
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
    if (imgEl.closest(".hero-bg")) return 1440;
    if (
      imgEl.closest(".signature-image") ||
      imgEl.closest(".luxury-img") ||
      imgEl.closest(".why-image") ||
      imgEl.classList.contains("vision-img-main")
    ) {
      return 1000;
    }
    var bento = imgEl.closest(".bento-item");
    if (bento) {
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
    return 720;
  }

  function buildSizedUrl(imgEl, rawUrl) {
    return stripQuery(rawUrl) + "?w=" + getTargetWidthForImg(imgEl);
  }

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
    var sizedUrl = buildSizedUrl(imgEl, rawUrl);
    if (!imgEl.getAttribute("decoding")) imgEl.decoding = "async";
    if (imgEl.dataset.r2Raw !== rawUrl || imgEl.getAttribute("src") !== sizedUrl) {
      imgEl.dataset.r2Raw = rawUrl;
      imgEl.src = sizedUrl;
    }
    if (altText && imgEl.alt !== altText) imgEl.alt = altText;
    var bento = imgEl.closest(".bento-item");
    if (bento) {
      bento.setAttribute("data-src", sizedUrl);
      bento.setAttribute("data-full-src", rawUrl + "?w=1440");
      var isGeneric = !captionText || /^(gallery photo|slot\s+[a-z0-9]+|gallery\s+[0-9]+)$/i.test(captionText.trim());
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

  function warmBelowFoldImages() {
    var lazyImgs = Array.from(document.querySelectorAll('img[data-image-key][loading="lazy"]'));
    if (!lazyImgs.length) return;
    var idx = 0;
    function step() {
      var count = 0;
      while (idx < lazyImgs.length && count < 3) {
        var img = lazyImgs[idx++];
        if (!img.complete) {
          img.setAttribute("loading", "eager");
          count++;
        }
      }
      if (idx < lazyImgs.length) {
        setTimeout(step, 80);
      }
    }
    if ("requestIdleCallback" in window) {
      window.requestIdleCallback(step, { timeout: 600 });
    } else {
      setTimeout(step, 180);
    }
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

  function bootWithManifest(manifest) {
    if (!manifest) return null;
    if (Array.isArray(manifest.preload)) {
      manifest.preload.forEach(function (url, idx) {
        var sized = stripQuery(url) + (idx === 0 ? "?w=1440" : "?w=720");
        preloadUrl(sized, idx === 0);
      });
    }
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () {
        window.__applyVireyaManifest(manifest);
      }, { once: true });
    } else {
      window.__applyVireyaManifest(manifest);
    }
    if (document.readyState === "complete") {
      warmBelowFoldImages();
    } else {
      window.addEventListener("load", warmBelowFoldImages, { once: true });
    }
    return manifest;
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
