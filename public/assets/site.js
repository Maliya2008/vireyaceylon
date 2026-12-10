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

    document.querySelectorAll(".nav-links a[href], .mobile-menu a[href], .mobile-bottom-bar a[href]").forEach(function (link) {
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
      } else if (currentScrollY > lastScrollY + 4) {
        nav.classList.add("nav-hidden");
      } else if (currentScrollY < lastScrollY - 4) {
        nav.classList.remove("nav-hidden");
      }

      lastScrollY = currentScrollY;
    }

    updateHeroThreshold();
    window.addEventListener("resize", updateHeroThreshold, { passive: true });
    handleNavScroll(window.scrollY);

    /* ----------------------------------------------------------
       SMOOTH SCROLLING (DESKTOP POINTER ONLY — NATIVE ON TOUCH)
       ---------------------------------------------------------- */
    var lenis = null;
    var prefersReducedMotion =
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var useLenisDesktop =
      typeof Lenis !== "undefined" &&
      !prefersReducedMotion &&
      window.matchMedia &&
      window.matchMedia("(pointer: fine)").matches &&
      window.innerWidth > 1024;

    if (useLenisDesktop) {
      lenis = new Lenis({
        duration: 0.95,
        easing: function (t) {
          return Math.min(1, 1.001 - Math.pow(2, -10 * t));
        },
        smoothWheel: true,
        wheelMultiplier: 1,
      });

      lenis.on("scroll", function (e) {
        handleNavScroll(e && typeof e.scroll === "number" ? e.scroll : window.scrollY);
      });

      if (typeof gsap !== "undefined") {
        gsap.ticker.add(function (time) {
          lenis.raf(time * 1000);
        });
      } else {
        (function rafLoop(time) {
          lenis.raf(time);
          requestAnimationFrame(rafLoop);
        })(0);
      }
    } else {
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
    }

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
      if (lenis) lenis.start();
    }

    if (navToggle && mobileMenu) {
      navToggle.addEventListener("click", function () {
        if (nav) nav.classList.remove("nav-hidden");
        mobileMenu.classList.add("open");
        document.body.style.overflow = "hidden";
        if (lenis) lenis.stop();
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
          if (typeof ScrollTrigger !== "undefined") {
            ScrollTrigger.refresh();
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

    function openLightbox(index) {
      if (!lightbox || !lightboxImage || !lightboxCaption || !galleryItems[index]) return;
      currentIndex = index;
      var item = galleryItems[currentIndex];
      var src = item.getAttribute("data-full-src") || item.getAttribute("data-src");
      if (!src || !/^\/r2\/[a-zA-Z0-9][a-zA-Z0-9/_.-]*(?:\?w=\d{3,4})?$/.test(src) || src.includes("..")) return;
      var caption = item.getAttribute("data-caption") || "";
      lightboxImage.src = src;
      lightboxImage.alt = caption;
      lightboxCaption.textContent = caption;
      lightbox.classList.add("open");
      document.body.style.overflow = "hidden";
      if (lenis) lenis.stop();
    }

    function closeLightbox() {
      if (!lightbox || !lightboxImage) return;
      lightbox.classList.remove("open");
      document.body.style.overflow = "";
      lightboxImage.src = "";
      if (lenis) lenis.start();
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
       LEAFLET MAP (LAZY INIT WHEN NEAR VIEWPORT)
       ---------------------------------------------------------- */
    var mapInitialized = false;
    function initMap() {
      if (mapInitialized) return;
      var mapContainer = document.getElementById("map");
      if (!mapContainer || typeof L === "undefined") return;
      mapInitialized = true;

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
    }

    try {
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
            { rootMargin: "450px 0px" }
          );
          mapObserver.observe(mapEl);
        } else {
          initMap();
        }
      }
    } catch (err) {
      console.warn("Map initialization skipped:", err);
    }

    /* Smooth anchor navigation powered by Lenis */
    document.querySelectorAll('a[href^="#"]').forEach(function (anchor) {
      anchor.addEventListener("click", function (e) {
        var id = anchor.getAttribute("href");
        if (!id || id === "#") return;
        var target = document.querySelector(id);
        if (!target) return;
        e.preventDefault();
        if (lenis) {
          lenis.start();
          lenis.scrollTo(target, { duration: 1.3 });
        } else {
          target.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      });
    });

    /* ----------------------------------------------------------
       SITE-WIDE GSAP ANIMATIONS (LIGHTWEIGHT COMPOSITOR REVEALS)
       ---------------------------------------------------------- */
    if (typeof gsap !== "undefined" && !prefersReducedMotion) {
      var hasScrollTrigger = typeof ScrollTrigger !== "undefined";
      if (hasScrollTrigger) {
        gsap.registerPlugin(ScrollTrigger);
        ScrollTrigger.config({ ignoreMobileResize: true });
      }

      var isDesktop = window.matchMedia("(min-width: 769px)").matches;

      function animateOnScroll(targets, fromVars, triggerEl, startPos) {
        var els = gsap.utils.toArray(targets);
        if (!els.length) return;

        gsap.set(els, { transition: "none" });

        var vars = Object.assign(
          {
            duration: 0.6,
            ease: "power2.out",
            clearProps: "transform,opacity,transition",
          },
          fromVars
        );

        if (hasScrollTrigger) {
          vars.scrollTrigger = {
            trigger: triggerEl || els[0],
            start: startPos || "top 90%",
            once: true,
          };
        }

        gsap.from(els, vars);
      }

      var heroNavEls = gsap.utils.toArray(".nav-logo, .nav-links a");
      var heroBtnEls = gsap.utils.toArray(".hero-actions .btn");

      gsap.set(heroNavEls, { transition: "none" });
      gsap.set(heroBtnEls, { transition: "none" });

      var heroTl = gsap.timeline({
        defaults: { ease: "power2.out" },
      });

      if (heroNavEls.length) {
        heroTl.from(
          heroNavEls,
          {
            y: -12,
            opacity: 0,
            duration: 0.5,
            stagger: 0.04,
            clearProps: "transform,opacity,transition",
          },
          0.02
        );
      }
      if (document.querySelector(".hero-label")) {
        heroTl.from(
          ".hero-label",
          { y: 20, opacity: 0, duration: 0.6, clearProps: "transform,opacity" },
          0.08
        );
      }
      if (document.querySelector(".hero h1, .subpage-hero h1")) {
        heroTl.from(
          ".hero h1, .subpage-hero h1",
          { y: 34, opacity: 0, duration: 0.75, clearProps: "transform,opacity" },
          0.16
        );
      }
      if (document.querySelector(".hero p, .subpage-hero p")) {
        heroTl.from(
          ".hero p, .subpage-hero p",
          { y: 24, opacity: 0, duration: 0.65, clearProps: "transform,opacity" },
          0.26
        );
      }
      if (heroBtnEls.length) {
        heroTl.from(
          heroBtnEls,
          {
            y: 18,
            opacity: 0,
            duration: 0.6,
            stagger: 0.1,
            clearProps: "transform,opacity,transition",
          },
          0.34
        );
      }

      if (hasScrollTrigger) {
        animateOnScroll(".floating-strip", { y: 28, opacity: 0, duration: 0.65 }, ".floating-strip", "top 95%");
        animateOnScroll(".floating-strip .strip-item", { y: 20, opacity: 0, duration: 0.55, stagger: 0.1 }, ".floating-strip", "top 95%");

        animateOnScroll(".vision-img-main", { y: 32, opacity: 0, duration: 0.7 }, ".vision-images", "top 88%");
        animateOnScroll(".vision-img-accent", { y: 28, opacity: 0, duration: 0.7, delay: 0.1 }, ".vision-images", "top 88%");
        animateOnScroll(".vision-badge", { y: 20, opacity: 0, duration: 0.6, delay: 0.18 }, ".vision-images", "top 88%");
        animateOnScroll(".vision-content > .eyebrow, .vision-content > h2, .vision-block", { y: 24, opacity: 0, duration: 0.65, stagger: 0.1 }, ".vision-content", "top 88%");

        animateOnScroll(".why-image", { y: 28, opacity: 0, duration: 0.7 }, ".why-image", "top 88%");
        animateOnScroll(".why-grid > div:last-child .eyebrow, .why-grid > div:last-child h2, .why-features .feature", { y: 22, opacity: 0, duration: 0.6, stagger: 0.08 }, ".why-grid > div:last-child", "top 88%");

        animateOnScroll(".signature .section-head > *", { y: 24, opacity: 0, duration: 0.6, stagger: 0.08 }, ".signature .section-head", "top 88%");
        animateOnScroll(".signature-wide", { y: 30, opacity: 0, duration: 0.7 }, ".signature-wide", "top 88%");
        animateOnScroll(".signature-content > *", { y: 20, opacity: 0, duration: 0.55, stagger: 0.07, delay: 0.1 }, ".signature-wide", "top 88%");

        animateOnScroll(".experiences .section-head > *", { y: 24, opacity: 0, duration: 0.6, stagger: 0.08 }, ".experiences .section-head", "top 88%");
        animateOnScroll(".experience-grid .exp-card", { y: 28, opacity: 0, duration: 0.65, stagger: 0.1 }, ".experience-grid", "top 88%");

        animateOnScroll(".luxury .section-head > *", { y: 24, opacity: 0, duration: 0.6, stagger: 0.08 }, ".luxury .section-head", "top 88%");

        document.querySelectorAll(".luxury-row").forEach(function (row, idx) {
          var media = row.querySelector(".luxury-img");
          var bodyItems = row.querySelectorAll(".luxury-content > *");
          var xOffset = isDesktop ? (idx % 2 === 0 ? -28 : 28) : 0;

          if (media) {
            animateOnScroll(media, { x: xOffset, y: 24, opacity: 0, duration: 0.65 }, row, "top 88%");
          }
          if (bodyItems.length) {
            animateOnScroll(bodyItems, { y: 20, opacity: 0, duration: 0.6, stagger: 0.08, delay: 0.1 }, row, "top 88%");
          }
        });

        animateOnScroll(".gallery .section-head > *", { y: 24, opacity: 0, duration: 0.6, stagger: 0.08 }, ".gallery .section-head", "top 88%");
        animateOnScroll(
          ".bento .bento-item",
          {
            y: 16,
            opacity: 0,
            duration: 0.45,
            stagger: { amount: 0.22, from: "start" },
          },
          ".bento",
          "top 90%"
        );

        animateOnScroll(".map-header > *", { y: 22, opacity: 0, duration: 0.55, stagger: 0.08 }, ".map-header", "top 88%");
        animateOnScroll(".map-wrap", { y: 24, opacity: 0, duration: 0.6 }, ".map-wrap", "top 88%");

        animateOnScroll(".contact-info > .eyebrow, .contact-info > h2, .contact-info > p, .contact-detail", { y: 18, opacity: 0, duration: 0.55, stagger: 0.07 }, ".contact-info", "top 88%");
        animateOnScroll(".form-card", { y: 22, opacity: 0, duration: 0.6 }, ".form-card", "top 88%");
        animateOnScroll(".cta-band-card", { y: 22, opacity: 0, duration: 0.6 }, ".cta-band-card", "top 90%");

        animateOnScroll(".footer-top > *", { y: 18, opacity: 0, duration: 0.55, stagger: 0.07 }, ".footer", "top 94%");

        var refreshQueued = false;
        function queueScrollTriggerRefresh() {
          if (refreshQueued) return;
          refreshQueued = true;
          requestAnimationFrame(function () {
            refreshQueued = false;
            ScrollTrigger.refresh();
          });
        }

        if (document.fonts && document.fonts.ready) {
          document.fonts.ready.then(queueScrollTriggerRefresh);
        }
        var resizeTimer = null;
        window.addEventListener(
          "resize",
          function () {
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(queueScrollTriggerRefresh, 260);
          },
          { passive: true }
        );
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
