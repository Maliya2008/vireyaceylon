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

    var hasGsap = typeof window.gsap !== "undefined" && typeof window.ScrollTrigger !== "undefined";
    var lenis = null;

    if (typeof window.Lenis !== "undefined") {
      lenis = new window.Lenis({
        duration: 1.15,
        easing: function (t) {
          return Math.min(1, 1.001 - Math.pow(2, -10 * t));
        },
        smoothWheel: true,
        syncTouch: false,
      });

      if (hasGsap) {
        window.gsap.registerPlugin(window.ScrollTrigger);
        lenis.on("scroll", function () {
          window.ScrollTrigger.update();
        });
        window.gsap.ticker.add(function (time) {
          lenis.raf(time * 1000);
        });
        window.gsap.ticker.lagSmoothing(0);
      } else {
        var lenisRaf = function (time) {
          lenis.raf(time);
          requestAnimationFrame(lenisRaf);
        };
        requestAnimationFrame(lenisRaf);
      }
    } else if (hasGsap) {
      window.gsap.registerPlugin(window.ScrollTrigger);
    }

    if (lenis) {
      lenis.on("scroll", function (e) {
        handleNavScroll(e && typeof e.scroll === "number" ? e.scroll : window.scrollY);
      });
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
        if (hasGsap) {
          var menuItems = Array.from(mobileMenu.querySelectorAll("a, .btn"));
          if (menuItems.length) {
            window.gsap.fromTo(
              menuItems,
              { opacity: 0, y: 24 },
              {
                opacity: 1,
                y: 0,
                duration: 0.48,
                stagger: 0.055,
                delay: 0.14,
                ease: "power3.out",
                clearProps: "transform",
                overwrite: "auto",
              }
            );
          }
        }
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
          if (hasGsap) {
            var inner = content.querySelector(".accordion-inner");
            if (inner) {
              window.gsap.fromTo(
                inner,
                { opacity: 0, y: 12 },
                {
                  opacity: 1,
                  y: 0,
                  duration: 0.42,
                  delay: 0.06,
                  ease: "power2.out",
                  clearProps: "transform",
                  overwrite: "auto",
                }
              );
            }
          }
        }
        if (hasGsap) {
          setTimeout(function () {
            window.ScrollTrigger.refresh();
          }, 480);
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
          if (hasGsap) {
            window.gsap.fromTo(
              btn,
              { scale: 0.94 },
              { scale: 1, duration: 0.3, ease: "back.out(2)", clearProps: "transform" }
            );
          }
          var shownSections = [];
          packageSections.forEach(function (sec) {
            var cat = sec.getAttribute("data-package-category");
            var show = selected === "all" || cat === selected;
            sec.style.display = show ? "" : "none";
            if (show) shownSections.push(sec);
          });
          if (hasGsap && shownSections.length) {
            window.gsap.fromTo(
              shownSections,
              { opacity: 0, y: 26 },
              {
                opacity: 1,
                y: 0,
                duration: 0.5,
                stagger: 0.08,
                ease: "power3.out",
                clearProps: "transform",
                overwrite: "auto",
              }
            );
            shownSections.forEach(function (sec) {
              sec
                .querySelectorAll("[data-reveal], .exp-card, .luxury-img, .luxury-content")
                .forEach(function (child) {
                  window.gsap.set(child, { opacity: 1, x: 0, y: 0, scale: 1 });
                });
            });
          }
          if (hasGsap) {
            requestAnimationFrame(function () {
              window.ScrollTrigger.refresh();
            });
          }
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

    function openLightbox(index, direction) {
      if (!lightbox || !lightboxImage || !lightboxCaption || !galleryItems[index]) return;
      var wasOpen = lightbox.classList.contains("open");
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
      if (lenis) lenis.stop();

      if (hasGsap) {
        var gsap = window.gsap;
        if (!wasOpen) {
          gsap.fromTo(
            lightbox,
            { opacity: 0 },
            { opacity: 1, duration: 0.28, ease: "power2.out", overwrite: "auto" }
          );
          gsap.fromTo(
            [lightboxClose, lightboxPrev, lightboxNext].filter(Boolean),
            { opacity: 0, scale: 0.86 },
            {
              opacity: 1,
              scale: 1,
              duration: 0.35,
              stagger: 0.04,
              delay: 0.06,
              ease: "back.out(1.6)",
              clearProps: "transform",
            }
          );
        }
        var slideX = direction === "next" ? 34 : direction === "prev" ? -34 : 0;
        gsap.fromTo(
          lightboxImage,
          { scale: wasOpen ? 0.97 : 0.91, x: slideX, y: wasOpen ? 0 : 14 },
          {
            scale: 1,
            x: 0,
            y: 0,
            duration: 0.42,
            ease: "power3.out",
            clearProps: "transform",
            overwrite: "auto",
          }
        );
        gsap.fromTo(
          lightboxCaption,
          { opacity: 0, y: 10 },
          { opacity: 0.85, y: 0, duration: 0.35, delay: 0.08, ease: "power2.out" }
        );
      }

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

    function finishCloseLightbox() {
      if (!lightbox || !lightboxImage) return;
      lightbox.classList.remove("open");
      lightbox.style.opacity = "";
      document.body.style.overflow = "";
      if (lenis) lenis.start();
      lightboxImage.src = "";
    }

    function closeLightbox() {
      if (!lightbox || !lightboxImage) return;
      lightboxLoadToken++;
      if (hasGsap && lightbox.classList.contains("open")) {
        window.gsap.to(lightboxImage, {
          scale: 0.94,
          opacity: 0,
          duration: 0.2,
          ease: "power2.in",
        });
        window.gsap.to(lightbox, {
          opacity: 0,
          duration: 0.22,
          ease: "power2.in",
          onComplete: finishCloseLightbox,
        });
      } else {
        finishCloseLightbox();
      }
    }

    function showNext() {
      for (var step = 1; step <= galleryItems.length; step++) {
        var idx = (currentIndex + step) % galleryItems.length;
        if (galleryItems[idx].getAttribute("data-src")) {
          openLightbox(idx, "next");
          return;
        }
      }
    }

    function showPrev() {
      for (var step = 1; step <= galleryItems.length; step++) {
        var idx = (currentIndex - step + galleryItems.length) % galleryItems.length;
        if (galleryItems[idx].getAttribute("data-src")) {
          openLightbox(idx, "prev");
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
          if (hasGsap) {
            var invalidGroups = Array.from(form.querySelectorAll(".form-group.invalid"));
            if (invalidGroups.length) {
              window.gsap.fromTo(
                invalidGroups,
                { x: -6 },
                {
                  x: 0,
                  duration: 0.42,
                  ease: "elastic.out(1.2, 0.3)",
                  clearProps: "transform",
                }
              );
            }
            window.gsap.fromTo(
              formStatus,
              { opacity: 0, y: 10 },
              { opacity: 1, y: 0, duration: 0.35, ease: "power2.out", clearProps: "transform" }
            );
          }
          return;
        }

        formStatus.className = "form-status success";
        formStatus.textContent =
          "Thank you. Your inquiry has been received. We will be in touch shortly to begin planning your Sri Lankan journey.";
        if (hasGsap) {
          window.gsap.fromTo(
            formStatus,
            { opacity: 0, y: 12 },
            { opacity: 1, y: 0, duration: 0.42, ease: "power3.out", clearProps: "transform" }
          );
        }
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

    /* Smooth anchor navigation via Lenis or native compositor scroll */
    document.querySelectorAll('a[href^="#"]').forEach(function (anchor) {
      anchor.addEventListener("click", function (e) {
        var id = anchor.getAttribute("href");
        if (!id || id === "#") return;
        var target = document.querySelector(id);
        if (!target) return;
        e.preventDefault();
        if (lenis) {
          lenis.scrollTo(target, { offset: -72, duration: 1.15 });
        } else {
          target.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      });
    });

    /* ----------------------------------------------------------
       GSAP ANIMATIONS (GPU-ONLY, ZERO LAYOUT THRASHING)
       ---------------------------------------------------------- */
    function animateWithSafeTransition(targets, fromVars, toVars) {
      var list = Array.isArray(targets) ? targets : [targets];
      if (!list.length) return null;
      list.forEach(function (el) {
        if (el && el.classList) el.classList.add("gsap-animating");
      });
      var userOnComplete = toVars.onComplete;
      var merged = Object.assign({}, toVars, {
        clearProps: "transform",
        overwrite: "auto",
        onComplete: function () {
          list.forEach(function (el) {
            if (el && el.classList) el.classList.remove("gsap-animating");
          });
          if (typeof userOnComplete === "function") userOnComplete();
        },
      });
      return window.gsap.fromTo(list, fromVars, merged);
    }

    function setupScrollRevealBatch(elements, options) {
      if (!elements || !elements.length) return;
      var gsap = window.gsap;
      var ScrollTrigger = window.ScrollTrigger;
      var opts = options || {};
      var yOffset = typeof opts.y === "number" ? opts.y : 38;
      var xOffset = typeof opts.x === "number" ? opts.x : 0;
      var scaleFrom = typeof opts.scale === "number" ? opts.scale : 1;
      var duration = opts.duration || 0.85;
      var stagger = typeof opts.stagger === "number" ? opts.stagger : 0.1;
      var ease = opts.ease || "power3.out";
      var start = opts.start || "top 80%";
      var delay = opts.delay || 0;

      var vh = window.innerHeight || 800;
      var aboveFold = [];
      var belowFold = [];

      elements.forEach(function (el) {
        var rect = el.getBoundingClientRect();
        if (rect.top < vh * 0.78) {
          aboveFold.push(el);
        } else {
          belowFold.push(el);
        }
      });

      var fromState = { opacity: 0, y: yOffset, x: xOffset, scale: scaleFrom };
      var toState = {
        opacity: 1,
        y: 0,
        x: 0,
        scale: 1,
        duration: duration,
        stagger: stagger,
        ease: ease,
      };

      if (aboveFold.length) {
        gsap.set(aboveFold, fromState);
        animateWithSafeTransition(
          aboveFold,
          fromState,
          Object.assign({}, toState, { delay: delay || 0.12 })
        );
      }

      if (belowFold.length) {
        gsap.set(belowFold, fromState);
        ScrollTrigger.batch(belowFold, {
          start: start,
          once: true,
          onEnter: function (batch) {
            animateWithSafeTransition(batch, fromState, toState);
          },
          onEnterBack: function (batch) {
            animateWithSafeTransition(
              batch,
              { opacity: 0, y: -Math.min(20, Math.abs(yOffset) * 0.5), x: xOffset, scale: scaleFrom },
              {
                opacity: 1,
                y: 0,
                x: 0,
                scale: 1,
                duration: duration * 0.8,
                stagger: stagger * 0.75,
                ease: ease,
              }
            );
          },
        });
      }
    }

    if (hasGsap) {
      var gsap = window.gsap;
      var ScrollTrigger = window.ScrollTrigger;
      var isDesktop = window.innerWidth > 980;
      var isMobile = window.innerWidth <= 768;

      ScrollTrigger.config({ ignoreMobileResize: true });

      /* 0. UI Chrome Animations: Navbar, Scroll Progress Bar, Floating Contact, Bottom Bar & Buttons */
      if (nav) {
        var navProgress = document.getElementById("navProgress");
        if (!navProgress) {
          navProgress = document.createElement("div");
          navProgress.id = "navProgress";
          navProgress.className = "nav-progress";
          navProgress.setAttribute("aria-hidden", "true");
          nav.appendChild(navProgress);
        }

        gsap.fromTo(
          navProgress,
          { scaleX: 0 },
          {
            scaleX: 1,
            ease: "none",
            scrollTrigger: {
              trigger: document.documentElement,
              start: "top top",
              end: "bottom bottom",
              scrub: 0.15,
            },
          }
        );

        var navItems = Array.from(nav.querySelectorAll(".nav-logo, .nav-links > a, .nav-toggle"));
        if (navItems.length) {
          gsap.fromTo(
            navItems,
            { opacity: 0, y: -14 },
            {
              opacity: 1,
              y: 0,
              duration: 0.72,
              stagger: 0.05,
              ease: "power3.out",
              clearProps: "transform,opacity",
            }
          );
        }
      }

      var floatingContactBtn = document.querySelector(".floating-contact-btn");
      if (floatingContactBtn) {
        gsap.fromTo(
          floatingContactBtn,
          { opacity: 0, scale: 0.65, y: 24 },
          {
            opacity: 1,
            scale: 1,
            y: 0,
            duration: 0.75,
            delay: 0.45,
            ease: "back.out(1.7)",
            clearProps: "transform",
          }
        );
        floatingContactBtn.addEventListener("pointerenter", function () {
          gsap.to(floatingContactBtn, { scale: 1.08, y: -3, duration: 0.24, ease: "power2.out" });
        });
        floatingContactBtn.addEventListener("pointerleave", function () {
          gsap.to(floatingContactBtn, { scale: 1, y: 0, duration: 0.28, ease: "power2.out", clearProps: "transform" });
        });
        floatingContactBtn.addEventListener("pointerdown", function () {
          gsap.to(floatingContactBtn, { scale: 0.93, duration: 0.12, ease: "power2.out" });
        });
      }

      var mobileBottomBar = document.getElementById("mobileBottomBar");
      if (mobileBottomBar && isMobile) {
        gsap.fromTo(
          mobileBottomBar,
          { opacity: 0, y: 28 },
          { opacity: 1, y: 0, duration: 0.6, delay: 0.25, ease: "power3.out", clearProps: "transform" }
        );
      }

      document.querySelectorAll(".btn, .filter-pill").forEach(function (ctrl) {
        ctrl.addEventListener("pointerdown", function () {
          gsap.to(ctrl, { scale: 0.96, duration: 0.12, ease: "power2.out" });
        });
        ctrl.addEventListener("pointerup", function () {
          gsap.to(ctrl, { scale: 1, duration: 0.24, ease: "back.out(2)", clearProps: "transform" });
        });
        ctrl.addEventListener("pointercancel", function () {
          gsap.to(ctrl, { scale: 1, duration: 0.2, clearProps: "transform" });
        });
      });

      /* 1. Hero Entrance Stagger (after first paint frames so it is clearly visible) */
      var heroItems = Array.from(
        document.querySelectorAll(
          ".hero-content .breadcrumb, .hero-content .hero-label, .hero-content h1, .hero-content p, .hero-content .hero-actions, .hero-content .filter-bar"
        )
      );
      if (heroItems.length) {
        gsap.set(heroItems, { opacity: 0, y: 44 });
        requestAnimationFrame(function () {
          requestAnimationFrame(function () {
            animateWithSafeTransition(
              heroItems,
              { opacity: 0, y: 44 },
              {
                opacity: 1,
                y: 0,
                duration: 1.05,
                stagger: 0.12,
                delay: 0.12,
                ease: "power3.out",
              }
            );
          });
        });
      }

      var scrollChip = document.querySelector(".scroll-chip");
      if (scrollChip) {
        gsap.set(scrollChip, { opacity: 0, y: 20 });
        requestAnimationFrame(function () {
          animateWithSafeTransition(
            scrollChip,
            { opacity: 0, y: 20 },
            {
              opacity: 1,
              y: 0,
              duration: 0.85,
              delay: 0.62,
              ease: "power2.out",
              onComplete: function () {
                gsap.to(scrollChip, {
                  y: -5,
                  duration: 1.8,
                  repeat: -1,
                  yoyo: true,
                  ease: "sine.inOut",
                });
              },
            }
          );
        });
      }

      /* 2. Hero Background Scrub Parallax */
      var heroBgImg = document.querySelector(".hero-bg img");
      var heroContainer = document.querySelector(".hero, .subpage-hero");
      if (heroBgImg && heroContainer) {
        gsap.fromTo(
          heroBgImg,
          { yPercent: -10, scale: 1.2 },
          {
            yPercent: 10,
            scale: 1.12,
            ease: "none",
            scrollTrigger: {
              trigger: heroContainer,
              start: "top top",
              end: "bottom top",
              scrub: 0.35,
            },
          }
        );
      }

      /* 3. Vision Collage Parallax Scrub */
      document.querySelectorAll(".vision-images").forEach(function (wrap) {
        var mainImg = wrap.querySelector(".vision-img-main");
        var accent = wrap.querySelector(".vision-img-accent");
        var badge = wrap.querySelector(".vision-badge");
        if (mainImg) {
          gsap.fromTo(
            mainImg,
            { scale: 1.09 },
            {
              scale: 1,
              duration: 1.15,
              ease: "power3.out",
              clearProps: "transform",
              scrollTrigger: {
                trigger: wrap,
                start: "top 82%",
                once: true,
              },
            }
          );
        }
        if (accent) {
          gsap.fromTo(
            accent,
            { y: 36 },
            {
              y: -36,
              ease: "none",
              scrollTrigger: {
                trigger: wrap,
                start: "top bottom",
                end: "bottom top",
                scrub: 0.45,
              },
            }
          );
        }
        if (badge) {
          gsap.fromTo(
            badge,
            { y: 24 },
            {
              y: -24,
              ease: "none",
              scrollTrigger: {
                trigger: wrap,
                start: "top bottom",
                end: "bottom top",
                scrub: 0.45,
              },
            }
          );
        }
      });

      /* 4. Floating 3-Column Strip */
      var stripItems = Array.from(document.querySelectorAll(".floating-strip .strip-item"));
      setupScrollRevealBatch(stripItems, {
        y: 36,
        scale: 0.97,
        duration: 0.85,
        stagger: 0.13,
        ease: "power3.out",
        start: "top 86%",
      });

      /* 5. Section Headers & Map Header Stagger */
      document.querySelectorAll(".section-head, .map-header").forEach(function (head) {
        var children = Array.from(head.children);
        if (!children.length) return;
        setupScrollRevealBatch(children, {
          y: 30,
          duration: 0.8,
          stagger: 0.1,
          ease: "power3.out",
          start: "top 82%",
        });
      });

      /* 6. General [data-reveal] Blocks (excluding containers handled specifically) */
      var generalReveals = Array.from(document.querySelectorAll("[data-reveal]")).filter(
        function (el) {
          return (
            !el.classList.contains("exp-card") &&
            !el.classList.contains("section-head") &&
            !el.classList.contains("map-header") &&
            !el.classList.contains("luxury-row") &&
            !el.querySelector(".why-features")
          );
        }
      );
      setupScrollRevealBatch(generalReveals, {
        y: 42,
        duration: 0.9,
        stagger: 0.1,
        ease: "power3.out",
        start: "top 82%",
      });

      /* 7. Image Scale Settles Inside Feature Panels */
      document.querySelectorAll(".why-image img, .signature-image img").forEach(function (img) {
        gsap.fromTo(
          img,
          { scale: 1.1 },
          {
            scale: 1,
            duration: 1.15,
            ease: "power3.out",
            clearProps: "transform",
            scrollTrigger: {
              trigger: img.closest(".why-image, .signature-image") || img,
              start: "top 82%",
              once: true,
            },
          }
        );
      });

      /* 8. Why Explore Headings & Staggered Feature Cards */
      var whyHeadEls = Array.from(
        document.querySelectorAll(".why-grid > div[data-reveal] > .eyebrow, .why-grid > div[data-reveal] > h2")
      );
      setupScrollRevealBatch(whyHeadEls, {
        y: 32,
        duration: 0.82,
        stagger: 0.1,
        ease: "power3.out",
        start: "top 82%",
      });

      var featureItems = Array.from(document.querySelectorAll(".why-features .feature"));
      setupScrollRevealBatch(featureItems, {
        x: isDesktop ? 36 : 0,
        y: isDesktop ? 16 : 30,
        duration: 0.78,
        stagger: 0.12,
        ease: "power3.out",
        start: "top 84%",
      });

      /* 9. Experience Package Cards */
      var expCards = Array.from(document.querySelectorAll(".exp-card"));
      setupScrollRevealBatch(expCards, {
        y: 48,
        scale: 0.96,
        duration: 0.88,
        stagger: 0.14,
        ease: "power3.out",
        start: "top 82%",
      });

      /* 10. Alternating Luxury Rows (Image + Content Slide) */
      document.querySelectorAll(".luxury-row").forEach(function (row, index) {
        var imgBox = row.querySelector(".luxury-img");
        var contentBox = row.querySelector(".luxury-content");
        var isEven = index % 2 === 1;
        var slideDist = isDesktop ? 48 : 0;
        var yDist = isDesktop ? 18 : 36;

        if (imgBox) {
          var imgX = isEven ? slideDist : -slideDist;
          gsap.set(imgBox, { opacity: 0, x: imgX, y: yDist });
          ScrollTrigger.create({
            trigger: row,
            start: "top 82%",
            once: true,
            onEnter: function () {
              animateWithSafeTransition(
                imgBox,
                { opacity: 0, x: imgX, y: yDist },
                { opacity: 1, x: 0, y: 0, duration: 0.95, ease: "power3.out" }
              );
              var innerImg = imgBox.querySelector("img");
              if (innerImg) {
                gsap.fromTo(
                  innerImg,
                  { scale: 1.12 },
                  { scale: 1, duration: 1.15, ease: "power3.out", clearProps: "transform" }
                );
              }
            },
          });
        }

        if (contentBox) {
          var contentX = isEven ? -slideDist : slideDist;
          gsap.set(contentBox, { opacity: 0, x: contentX, y: yDist });
          ScrollTrigger.create({
            trigger: row,
            start: "top 82%",
            once: true,
            onEnter: function () {
              animateWithSafeTransition(
                contentBox,
                { opacity: 0, x: contentX, y: yDist },
                { opacity: 1, x: 0, y: 0, duration: 0.95, delay: 0.1, ease: "power3.out" }
              );
            },
          });
        }
      });

      /* 11. Bento Gallery Items */
      var bentoContainer = document.getElementById("bentoGallery");
      var bentoItems = Array.from(document.querySelectorAll(".bento-item"));
      if (isMobile && bentoContainer && bentoItems.length) {
        gsap.set(bentoItems, { opacity: 0, y: 30, scale: 0.95 });
        ScrollTrigger.create({
          trigger: bentoContainer,
          start: "top 84%",
          once: true,
          onEnter: function () {
            animateWithSafeTransition(
              bentoItems,
              { opacity: 0, y: 30, scale: 0.95 },
              {
                opacity: 1,
                y: 0,
                scale: 1,
                duration: 0.72,
                stagger: 0.08,
                ease: "power3.out",
              }
            );
          },
        });
      } else {
        setupScrollRevealBatch(bentoItems, {
          y: 38,
          scale: 0.94,
          duration: 0.78,
          stagger: 0.07,
          ease: "power3.out",
          start: "top 84%",
        });
      }

      /* 12. Map, CTA Band, FAQ Accordions & Footer Columns */
      var mapWrap = document.querySelector(".map-wrap");
      if (mapWrap) {
        setupScrollRevealBatch([mapWrap], {
          y: 40,
          scale: 0.98,
          duration: 0.9,
          ease: "power3.out",
          start: "top 82%",
        });
      }

      var extraCards = Array.from(
        document.querySelectorAll(".cta-band-card, .faq-section .accordion")
      );
      setupScrollRevealBatch(extraCards, {
        y: 34,
        duration: 0.82,
        stagger: 0.1,
        ease: "power3.out",
        start: "top 84%",
      });

      var footerCols = Array.from(document.querySelectorAll(".footer-top > *"));
      setupScrollRevealBatch(footerCols, {
        y: 30,
        duration: 0.8,
        stagger: 0.09,
        ease: "power3.out",
        start: "top 90%",
      });

      window.addEventListener(
        "load",
        function () {
          ScrollTrigger.refresh();
          setTimeout(function () {
            ScrollTrigger.refresh();
          }, 500);
        },
        { once: true }
      );
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(function () {
          ScrollTrigger.refresh();
        });
      }
    } else if ("IntersectionObserver" in window) {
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
