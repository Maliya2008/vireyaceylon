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
       SMOOTH SCROLLING (LENIS + GSAP SYNC)
       ---------------------------------------------------------- */
    var lenis = null;
    if (typeof Lenis !== "undefined") {
      lenis = new Lenis({
        duration: 1.05,
        easing: function (t) {
          return Math.min(1, 1.001 - Math.pow(2, -10 * t));
        },
        smoothWheel: true,
        wheelMultiplier: 0.95,
        touchMultiplier: 1.4,
      });

      lenis.on("scroll", function (e) {
        handleNavScroll(e && typeof e.scroll === "number" ? e.scroll : window.scrollY);
        if (typeof ScrollTrigger !== "undefined") {
          ScrollTrigger.update();
        }
      });

      if (typeof gsap !== "undefined") {
        gsap.ticker.add(function (time) {
          lenis.raf(time * 1000);
        });
        gsap.ticker.lagSmoothing(0);
      } else {
        (function rafLoop(time) {
          lenis.raf(time);
          requestAnimationFrame(rafLoop);
        })(0);
      }
    } else {
      window.addEventListener("scroll", function () {
        handleNavScroll(window.scrollY);
      }, { passive: true });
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
       LEAFLET MAP
       ---------------------------------------------------------- */
    function initMap() {
      var mapContainer = document.getElementById("map");
      if (!mapContainer || typeof L === "undefined") return;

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
      initMap();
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
       SITE-WIDE GSAP ANIMATIONS
       ---------------------------------------------------------- */
    if (typeof gsap !== "undefined") {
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
            duration: 0.75,
            ease: "power3.out",
            clearProps: "transform,opacity,transition",
          },
          fromVars
        );

        if (hasScrollTrigger) {
          vars.scrollTrigger = {
            trigger: triggerEl || els[0],
            start: startPos || "top 88%",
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
        defaults: { ease: "power3.out" },
      });

      if (document.querySelector(".hero-bg img")) {
        heroTl.fromTo(
          ".hero-bg img",
          { scale: 1.12 },
          { scale: 1, duration: 1.6, ease: "power2.out" },
          0
        );
      }
      if (heroNavEls.length) {
        heroTl.from(
          heroNavEls,
          {
            y: -16,
            opacity: 0,
            duration: 0.65,
            stagger: 0.05,
            clearProps: "transform,opacity,transition",
          },
          0.05
        );
      }
      if (document.querySelector(".hero-label")) {
        heroTl.from(
          ".hero-label",
          { y: 30, opacity: 0, duration: 0.8, clearProps: "transform,opacity" },
          0.15
        );
      }
      if (document.querySelector(".hero h1, .subpage-hero h1")) {
        heroTl.from(
          ".hero h1, .subpage-hero h1",
          { y: 56, opacity: 0, duration: 1.05, clearProps: "transform,opacity" },
          0.28
        );
      }
      if (document.querySelector(".hero p, .subpage-hero p")) {
        heroTl.from(
          ".hero p, .subpage-hero p",
          { y: 34, opacity: 0, duration: 0.9, clearProps: "transform,opacity" },
          0.46
        );
      }
      if (heroBtnEls.length) {
        heroTl.from(
          heroBtnEls,
          {
            y: 26,
            opacity: 0,
            duration: 0.8,
            stagger: 0.14,
            clearProps: "transform,opacity,transition",
          },
          0.62
        );
      }
      if (document.querySelector(".scroll-chip")) {
        heroTl.from(
          ".scroll-chip",
          { y: 18, opacity: 0, duration: 0.75, clearProps: "transform,opacity" },
          0.78
        );
        gsap.to(".scroll-chip .dot", {
          y: 4,
          duration: 1.4,
          repeat: -1,
          yoyo: true,
          ease: "sine.inOut",
        });
      }

      if (hasScrollTrigger) {
        if (heroSection && document.querySelector(".hero-bg img")) {
          gsap.fromTo(
            ".hero-bg img",
            { yPercent: -4 },
            {
              yPercent: 14,
              ease: "none",
              scrollTrigger: {
                trigger: heroSection,
                start: "top top",
                end: "bottom top",
                scrub: true,
              },
            }
          );
        }

        animateOnScroll(".floating-strip", { y: 48, opacity: 0, duration: 0.9, delay: 0.15 }, ".floating-strip", "top 96%");
        animateOnScroll(".floating-strip .strip-item", { y: 32, opacity: 0, duration: 0.8, stagger: 0.14, delay: 0.25 }, ".floating-strip", "top 96%");

        animateOnScroll(".vision-img-main", { y: 56, scale: 0.93, opacity: 0, duration: 1.0 }, ".vision-images", "top 85%");
        animateOnScroll(".vision-img-accent", { x: isDesktop ? 42 : 0, y: 52, scale: 0.92, opacity: 0, duration: 1.0, delay: 0.14 }, ".vision-images", "top 85%");
        animateOnScroll(".vision-badge", { y: 28, scale: 0.82, opacity: 0, duration: 0.8, delay: 0.28, ease: "back.out(1.5)" }, ".vision-images", "top 85%");
        animateOnScroll(".vision-content > .eyebrow, .vision-content > h2, .vision-block", { y: 40, opacity: 0, duration: 0.9, stagger: 0.15 }, ".vision-content", "top 85%");

        if (isDesktop && document.querySelector(".vision-badge")) {
          gsap.to(".vision-badge", {
            y: -26,
            ease: "none",
            scrollTrigger: {
              trigger: ".vision",
              start: "top bottom",
              end: "bottom top",
              scrub: 1,
            },
          });
        }

        animateOnScroll(".why-image", { x: isDesktop ? -48 : 0, y: 44, scale: 0.95, opacity: 0, duration: 1.0 }, ".why-image", "top 85%");
        animateOnScroll(".why-grid > div:last-child .eyebrow, .why-grid > div:last-child h2, .why-features .feature", { x: isDesktop ? 36 : 0, y: 30, opacity: 0, duration: 0.85, stagger: 0.12 }, ".why-grid > div:last-child", "top 85%");

        animateOnScroll(".signature .section-head > *", { y: 36, opacity: 0, duration: 0.85, stagger: 0.11 }, ".signature .section-head", "top 88%");
        animateOnScroll(".signature-wide", { y: 52, scale: 0.97, opacity: 0, duration: 0.95 }, ".signature-wide", "top 86%");
        animateOnScroll(".signature-image img", { scale: 1.14, duration: 1.15 }, ".signature-wide", "top 86%");
        animateOnScroll(".signature-content > *", { y: 28, opacity: 0, duration: 0.75, stagger: 0.09, delay: 0.16 }, ".signature-wide", "top 86%");

        animateOnScroll(".experiences .section-head > *", { y: 36, opacity: 0, duration: 0.85, stagger: 0.11 }, ".experiences .section-head", "top 88%");
        animateOnScroll(".experience-grid .exp-card", { y: 56, scale: 0.95, opacity: 0, duration: 0.9, stagger: 0.16 }, ".experience-grid", "top 88%");

        animateOnScroll(".luxury .section-head > *", { y: 36, opacity: 0, duration: 0.85, stagger: 0.11 }, ".luxury .section-head", "top 88%");

        document.querySelectorAll(".luxury-row").forEach(function (row, idx) {
          var media = row.querySelector(".luxury-img");
          var bodyItems = row.querySelectorAll(".luxury-content > *");
          var xOffset = isDesktop ? (idx % 2 === 0 ? -56 : 56) : 0;

          if (media) {
            animateOnScroll(media, { x: xOffset, y: 36, scale: 0.96, opacity: 0, duration: 0.95 }, row, "top 86%");
          }
          if (bodyItems.length) {
            animateOnScroll(bodyItems, { y: 30, opacity: 0, duration: 0.8, stagger: 0.11, delay: 0.16 }, row, "top 86%");
          }
        });

        animateOnScroll(".gallery .section-head > *", { y: 28, opacity: 0, duration: 0.7, stagger: 0.09 }, ".gallery .section-head", "top 88%");
        animateOnScroll(
          ".bento .bento-item",
          {
            y: 18,
            opacity: 0,
            duration: 0.5,
            stagger: { amount: 0.28, from: "start" },
          },
          ".bento",
          "top 90%"
        );

        animateOnScroll(".map-header > *", { y: 28, opacity: 0, duration: 0.7, stagger: 0.09 }, ".map-header", "top 88%");
        animateOnScroll(".map-wrap", { y: 32, opacity: 0, duration: 0.75 }, ".map-wrap", "top 88%");

        animateOnScroll(".contact-info > .eyebrow, .contact-info > h2, .contact-info > p, .contact-detail", { x: isDesktop ? -26 : 0, y: 20, opacity: 0, duration: 0.7, stagger: 0.08 }, ".contact-info", "top 88%");
        animateOnScroll(".form-card", { x: isDesktop ? 26 : 0, y: 28, opacity: 0, duration: 0.75 }, ".form-card", "top 88%");
        animateOnScroll(".cta-band-card", { y: 28, opacity: 0, duration: 0.75 }, ".cta-band-card", "top 90%");

        animateOnScroll(".footer-top > *", { y: 24, opacity: 0, duration: 0.7, stagger: 0.09 }, ".footer", "top 94%");

        var refreshQueued = false;
        function queueScrollTriggerRefresh() {
          if (refreshQueued) return;
          refreshQueued = true;
          requestAnimationFrame(function () {
            refreshQueued = false;
            ScrollTrigger.refresh();
          });
        }

        window.addEventListener("load", queueScrollTriggerRefresh, { once: true });
        if (document.fonts && document.fonts.ready) {
          document.fonts.ready.then(queueScrollTriggerRefresh);
        }
        var resizeTimer = null;
        window.addEventListener(
          "resize",
          function () {
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(queueScrollTriggerRefresh, 220);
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
