(function () {
  "use strict";

  function bootSiteScripts() {
    /* ----------------------------------------------------------
       NAVIGATION SCROLL STATE & ACTIVE ROUTE
       ---------------------------------------------------------- */
    var nav = document.getElementById("nav");
    var heroSection = document.querySelector(".hero, .subpage-hero");
    var lastScrollY = window.scrollY;
    var cachedHeroThreshold = 120;

    function updateHeroThreshold() {
      var navHeight = nav ? nav.offsetHeight : 72;
      cachedHeroThreshold = heroSection
        ? Math.max(heroSection.offsetHeight - navHeight, 120)
        : Math.max(window.innerHeight * 0.55, 120);
    }

    function normalizeRoute(path) {
      if (!path) return "/";
      var cleaned = path.replace(/\/+$/, "").replace(/\.html$/i, "");
      if (cleaned === "" || cleaned === "/vireyaceylon" || cleaned === "/index") return "/";
      return cleaned;
    }

    var currentRoute = normalizeRoute(window.location.pathname);

    document
      .querySelectorAll(".nav-links a[href], .mobile-menu a[href], .mobile-bottom-bar a[href]")
      .forEach(function (link) {
        var href = link.getAttribute("href") || "";
        if (!href || href.startsWith("#")) return;
        var linkPath = normalizeRoute(href.split("#")[0].split("?")[0]);
        if (link.classList.contains("btn")) return;
        link.classList.toggle("active", linkPath === currentRoute);
      });

    function handleNavScroll(scrollPos) {
      if (!nav) return;
      var currentScrollY = Math.max(
        0,
        typeof scrollPos === "number" ? scrollPos : window.scrollY
      );

      if (currentScrollY > 60) {
        nav.classList.add("scrolled");
      } else {
        nav.classList.remove("scrolled");
      }

      if (currentScrollY <= cachedHeroThreshold) {
        nav.classList.remove("nav-hidden");
      } else if (currentScrollY > lastScrollY + 6) {
        nav.classList.add("nav-hidden");
      } else if (currentScrollY < lastScrollY - 6) {
        nav.classList.remove("nav-hidden");
      }

      lastScrollY = currentScrollY;
    }

    updateHeroThreshold();
    window.addEventListener("resize", updateHeroThreshold, { passive: true });
    handleNavScroll(window.scrollY);

    var navScrollTicking = false;
    window.addEventListener(
      "scroll",
      function () {
        if (navScrollTicking) return;
        navScrollTicking = true;
        requestAnimationFrame(function () {
          navScrollTicking = false;
          handleNavScroll(window.scrollY);
        });
      },
      { passive: true }
    );

    /* ----------------------------------------------------------
       MOBILE MENU
       ---------------------------------------------------------- */
    var mobileMenu = document.getElementById("mobileMenu");
    var navToggle = document.getElementById("navToggle");
    var mobileMenuClose = document.getElementById("mobileMenuClose");

    function closeMobileMenu() {
      if (!mobileMenu) return;
      mobileMenu.classList.remove("open");
      document.body.style.overflow = "";
    }

    if (navToggle && mobileMenu) {
      navToggle.addEventListener("click", function () {
        if (nav) nav.classList.remove("nav-hidden");
        mobileMenu.classList.add("open");
        document.body.style.overflow = "hidden";
      });
    }

    if (mobileMenuClose) {
      mobileMenuClose.addEventListener("click", closeMobileMenu);
    }

    if (mobileMenu) {
      mobileMenu.querySelectorAll("a").forEach(function (link) {
        link.addEventListener("click", closeMobileMenu);
      });
    }

    /* ----------------------------------------------------------
       ACCORDIONS
       ---------------------------------------------------------- */
    document.querySelectorAll(".accordion-header").forEach(function (button) {
      button.addEventListener("click", function () {
        var content = button.nextElementSibling;
        if (!content) return;
        var isOpen = button.getAttribute("aria-expanded") === "true";

        button.setAttribute("aria-expanded", String(!isOpen));

        if (isOpen) {
          content.style.maxHeight = null;
        } else {
          content.style.maxHeight = content.scrollHeight + "px";
        }
      });
    });

    /* ----------------------------------------------------------
       PACKAGES FILTERING (ON /packages)
       ---------------------------------------------------------- */
    var filterButtons = Array.from(document.querySelectorAll("[data-package-filter]"));
    if (filterButtons.length) {
      var packageSections = Array.from(document.querySelectorAll("[data-package-category]"));
      filterButtons.forEach(function (btn) {
        btn.addEventListener("click", function () {
          var selected = btn.getAttribute("data-package-filter");
          filterButtons.forEach(function (b) {
            b.classList.toggle("active", b === btn);
          });
          packageSections.forEach(function (sec) {
            var cat = sec.getAttribute("data-package-category");
            sec.style.display = selected === "all" || cat === selected ? "" : "none";
          });
          if (typeof window.__vireyaKickImageQueue === "function") {
            requestAnimationFrame(window.__vireyaKickImageQueue);
          }
        });
      });
    }

    /* ----------------------------------------------------------
       GALLERY LIGHTBOX
       ---------------------------------------------------------- */
    var galleryItems = Array.from(document.querySelectorAll(".bento-item"));
    var lightbox = document.getElementById("lightbox");
    var lightboxImage = document.getElementById("lightboxImage");
    var lightboxCaption = document.getElementById("lightboxCaption");
    var lightboxClose = document.getElementById("lightboxClose");
    var lightboxPrev = document.getElementById("lightboxPrev");
    var lightboxNext = document.getElementById("lightboxNext");
    var currentIndex = 0;

    var lightboxLoadToken = 0;

    function openLightbox(index) {
      if (!lightbox || !lightboxImage || !lightboxCaption || !galleryItems[index]) return;
      currentIndex = index;
      var item = galleryItems[currentIndex];
      var src = item.getAttribute("data-full-src") || item.getAttribute("data-src");
      if (!src || !/^\/r2\/[a-zA-Z0-9][a-zA-Z0-9/_.-]*(?:\?w=\d{3,4})?$/.test(src) || src.includes("..")) return;
      var caption = item.getAttribute("data-caption") || "";
      var token = ++lightboxLoadToken;
      lightboxImage.style.opacity = "0.2";
      lightboxImage.decoding = "async";
      lightboxImage.alt = caption;
      lightboxCaption.textContent = caption;
      lightbox.classList.add("open");
      document.body.style.overflow = "hidden";

      var previewSrc = item.getAttribute("data-src");
      var resolver =
        typeof window.__vireyaResolveLightboxUrl === "function"
          ? window.__vireyaResolveLightboxUrl(src)
          : Promise.resolve(src);

      if (previewSrc && typeof window.__vireyaResolveLightboxUrl === "function") {
        var existingImg = item.querySelector("img");
        if (existingImg && existingImg.src && existingImg.src.startsWith("blob:")) {
          lightboxImage.src = existingImg.src;
          lightboxImage.style.opacity = "0.9";
        }
      }

      resolver.then(function (resolvedUrl) {
        if (token !== lightboxLoadToken || !lightbox.classList.contains("open")) return;
        lightboxImage.onload = function () {
          if (token === lightboxLoadToken) {
            lightboxImage.style.opacity = "1";
          }
        };
        lightboxImage.src = resolvedUrl;
      });
    }

    function closeLightbox() {
      if (!lightbox || !lightboxImage) return;
      lightboxLoadToken++;
      lightbox.classList.remove("open");
      document.body.style.overflow = "";
      lightboxImage.src = "";
    }

    function showNext() {
      for (var step = 1; step <= galleryItems.length; step++) {
        var idx = (currentIndex + step) % galleryItems.length;
        if (galleryItems[idx].getAttribute("data-src")) {
          openLightbox(idx);
          return;
        }
      }
    }

    function showPrev() {
      for (var step = 1; step <= galleryItems.length; step++) {
        var idx = (currentIndex - step + galleryItems.length) % galleryItems.length;
        if (galleryItems[idx].getAttribute("data-src")) {
          openLightbox(idx);
          return;
        }
      }
    }

    if (lightbox && galleryItems.length) {
      galleryItems.forEach(function (item, index) {
        item.addEventListener("click", function () {
          openLightbox(index);
        });
      });

      if (lightboxClose) lightboxClose.addEventListener("click", closeLightbox);
      if (lightboxNext) lightboxNext.addEventListener("click", showNext);
      if (lightboxPrev) lightboxPrev.addEventListener("click", showPrev);

      lightbox.addEventListener("click", function (e) {
        if (e.target === lightbox) closeLightbox();
      });

      document.addEventListener("keydown", function (e) {
        if (!lightbox.classList.contains("open")) return;
        if (e.key === "Escape") closeLightbox();
        if (e.key === "ArrowRight") showNext();
        if (e.key === "ArrowLeft") showPrev();
      });
    }

    /* ----------------------------------------------------------
       CONTACT FORM PREFILL & VALIDATION
       ---------------------------------------------------------- */
    var form = document.getElementById("inquiryForm");
    var formStatus = document.getElementById("formStatus");

    if (form && formStatus) {
      var packageSelect = document.getElementById("package");
      if (packageSelect) {
        var params = new URLSearchParams(window.location.search);
        var requestedPkg = params.get("package");
        if (requestedPkg) {
          Array.from(packageSelect.options).forEach(function (opt) {
            if (opt.value === requestedPkg || opt.textContent.trim() === requestedPkg) {
              packageSelect.value = opt.value || opt.textContent.trim();
            }
          });
        }
      }

      function markInvalid(input) {
        var group = input.closest(".form-group");
        if (group) group.classList.add("invalid");
      }

      function clearInvalid(input) {
        var group = input.closest(".form-group");
        if (group) group.classList.remove("invalid");
      }

      form.querySelectorAll("input, select, textarea").forEach(function (input) {
        input.addEventListener("input", function () {
          clearInvalid(input);
        });
      });

      form.addEventListener("submit", function (e) {
        e.preventDefault();

        var valid = true;
        var fullName = document.getElementById("fullName");
        var email = document.getElementById("email");

        if (!fullName || !fullName.value.trim()) {
          if (fullName) markInvalid(fullName);
          valid = false;
        } else {
          clearInvalid(fullName);
        }

        var emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!email || !emailPattern.test(email.value.trim())) {
          if (email) markInvalid(email);
          valid = false;
        } else {
          clearInvalid(email);
        }

        if (!valid) {
          formStatus.className = "form-status error";
          formStatus.textContent = "Please complete the required fields and try again.";
          return;
        }

        formStatus.className = "form-status success";
        formStatus.textContent =
          "Thank you. Your inquiry has been received. We will be in touch shortly to begin planning your Sri Lankan journey.";
        form.reset();
      });
    }

    /* ----------------------------------------------------------
       LEAFLET MAP (ON-DEMAND LOAD WHEN NEAR VIEWPORT)
       ---------------------------------------------------------- */
    var mapInitialized = false;
    var leafletAssetsPromise = null;

    function loadLeafletAssets() {
      if (typeof L !== "undefined") return Promise.resolve();
      if (leafletAssetsPromise) return leafletAssetsPromise;
      leafletAssetsPromise = new Promise(function (resolve, reject) {
        if (!document.querySelector('link[href*="leaflet.css"]')) {
          var link = document.createElement("link");
          link.rel = "stylesheet";
          link.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
          document.head.appendChild(link);
        }
        var script = document.createElement("script");
        script.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
        script.async = true;
        script.onload = resolve;
        script.onerror = reject;
        document.body.appendChild(script);
      });
      return leafletAssetsPromise;
    }

    function initMap() {
      if (mapInitialized) return;
      var mapContainer = document.getElementById("map");
      if (!mapContainer) return;
      mapInitialized = true;

      loadLeafletAssets()
        .then(function () {
          if (typeof L === "undefined") return;
          var map = L.map("map", {
            scrollWheelZoom: false,
            zoomControl: true,
          }).setView([7.8731, 80.7718], 7);

          L.tileLayer(
            "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png",
            {
              attribution:
                '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
              subdomains: "abcd",
              maxZoom: 19,
            }
          ).addTo(map);

          var destinations = [
            { name: "Negombo", lat: 7.2083, lng: 79.8358, desc: "A relaxed coastal town known for its lagoon, fishing village and golden beaches." },
            { name: "Sigiriya", lat: 7.957, lng: 80.7603, desc: "The iconic Lion Rock fortress rising dramatically from the jungle plain." },
            { name: "Polonnaruwa", lat: 7.9403, lng: 81.0188, desc: "An ancient royal capital with remarkable ruins, temples and stone sculptures." },
            { name: "Kandy", lat: 7.2906, lng: 80.6337, desc: "The cultural heart of the island, home to the Temple of the Sacred Tooth Relic." },
            { name: "Nuwara Eliya", lat: 6.9497, lng: 80.7891, desc: "A cool hill station surrounded by tea plantations, gardens and misty valleys." },
            { name: "Horton Plains", lat: 6.8096, lng: 80.8008, desc: "A dramatic highland plateau with cloud forests and the famous World's End viewpoint." },
            { name: "Ella", lat: 6.8667, lng: 81.0466, desc: "A laid-back mountain village famous for the Nine Arches Bridge and scenic trails." },
            { name: "Yala", lat: 6.3728, lng: 81.5167, desc: "Sri Lanka's most celebrated national park, known for leopards and diverse wildlife." },
            { name: "Udawalawe", lat: 6.4775, lng: 80.8889, desc: "A premier elephant sanctuary with open plains and memorable safari experiences." },
            { name: "Mirissa", lat: 5.9483, lng: 80.4589, desc: "A tropical beach town celebrated for whale watching, surfing and sunset cafés." },
            { name: "Unawatuna", lat: 6.01, lng: 80.249, desc: "A sheltered crescent bay with calm turquoise water and a relaxed coastal atmosphere." },
            { name: "Galle", lat: 6.0535, lng: 80.221, desc: "A historic fort city blending Dutch colonial architecture with vibrant local life." },
            { name: "Colombo", lat: 6.9271, lng: 79.8612, desc: "The island's bustling capital, where heritage buildings meet contemporary culture." },
          ];

          destinations.forEach(function (dest) {
            var marker = L.circleMarker([dest.lat, dest.lng], {
              radius: 8,
              color: "#85866b",
              weight: 2,
              fillColor: "#f8f6f0",
              fillOpacity: 0.95,
            }).addTo(map);

            marker.bindPopup(
              "<strong>" + dest.name + "</strong><span>" + dest.desc + "</span>"
            );
          });
        })
        .catch(function (err) {
          console.warn("Map initialization skipped:", err);
        });
    }

    var mapEl = document.getElementById("map");
    if (mapEl) {
      if ("IntersectionObserver" in window) {
        var mapObserver = new IntersectionObserver(
          function (entries) {
            if (entries.some(function (entry) { return entry.isIntersecting; })) {
              mapObserver.disconnect();
              initMap();
            }
          },
          { rootMargin: "500px 0px" }
        );
        mapObserver.observe(mapEl);
      } else {
        initMap();
      }
    }

    /* Smooth anchor navigation using native compositor scroll */
    document.querySelectorAll('a[href^="#"]').forEach(function (anchor) {
      anchor.addEventListener("click", function (e) {
        var id = anchor.getAttribute("href");
        if (!id || id === "#") return;
        var target = document.querySelector(id);
        if (!target) return;
        e.preventDefault();
        target.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });

    /* ----------------------------------------------------------
       LIGHTWEIGHT INTERSECTION REVEALS (ZERO TICKER / NO SCROLL LAG)
       ---------------------------------------------------------- */
    var prefersReducedMotion =
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!prefersReducedMotion && "IntersectionObserver" in window) {
      var revealTargets = Array.from(document.querySelectorAll("[data-reveal]"));
      if (revealTargets.length) {
        var revealObserver = new IntersectionObserver(
          function (entries) {
            entries.forEach(function (entry) {
              if (entry.isIntersecting) {
                entry.target.classList.add("is-revealed");
                revealObserver.unobserve(entry.target);
              }
            });
          },
          { rootMargin: "0px 0px -40px 0px", threshold: 0.01 }
        );
        revealTargets.forEach(function (el) {
          el.classList.add("reveal-ready");
          revealObserver.observe(el);
        });
      }
    }

    /* ----------------------------------------------------------
       MOBILE GALLERY CAPTIONS
       ---------------------------------------------------------- */
    document.querySelectorAll(".bento-item").forEach(function (item) {
      var cap = item.getAttribute("data-caption");
      if (cap && !item.querySelector(".bento-caption-mobile")) {
        var overlay = document.createElement("span");
        overlay.className = "bento-caption-mobile";
        overlay.textContent = cap;
        item.appendChild(overlay);
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootSiteScripts, { once: true });
  } else {
    bootSiteScripts();
  }
})();
