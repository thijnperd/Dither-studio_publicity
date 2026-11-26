/* Dither Studio publicity site.
   The page opens on the film. Scroll is the only control surface: no player, no
   timeline, no readout, and the film under the type is the app's own dither.
   Reduced motion and save-data get the poster and the captions in flow; a phone
   gets the portrait encode and scrubs with the same scroll. */

(function () {
  'use strict';

  document.body.classList.remove('no-js');

  var $ = function (id) { return document.getElementById(id); };
  var DURATION = 40;          /* seconds of film */
  var STAGE_SCREENS = 4;      /* viewport-heights of scroll the film runs over */
  var MOTION_KEY = 'dither:motion';

  var storedMotion = null;
  try { storedMotion = window.localStorage.getItem(MOTION_KEY); } catch (error) {}
  if (storedMotion !== 'reduce' && storedMotion !== 'full') storedMotion = null;
  var systemReduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var reduce = storedMotion ? storedMotion === 'reduce' : systemReduce;
  document.documentElement.setAttribute('data-motion', reduce ? 'reduce' : 'full');

  var hasGsap = typeof window.gsap !== 'undefined';
  var hasScroll = hasGsap && typeof window.ScrollTrigger !== 'undefined';
  if (hasScroll) gsap.registerPlugin(ScrollTrigger);
  /* the stylesheet holds the type back only while .motion is set, so the class
     has to come off the moment we know we cannot animate */
  if (!hasScroll) document.documentElement.classList.remove('motion');

  var stage = $('stage');
  var video = $('scrubvideo');
  var rest = $('scrubvideo-rest');
  var hint = $('hint');
  var beats = Array.prototype.slice.call(document.querySelectorAll('.beat'));

  var thrifty = !!(navigator.connection && navigator.connection.saveData);
  /* a phone can hold this: the stage pins and the scroll is the playhead there
     too. Only a visitor who asked for less motion, or who is on a metered
     connection, still gets the poster. */
  var canScrub = hasScroll && !reduce && !thrifty;
  var mode = canScrub ? 'scrub' : 'still';

  if (stage) stage.setAttribute('data-mode', mode);

  /* ================= the encode for this shape of window =================
     A portrait window wants the portrait cut: a 16:9 film covering a 9:16 stage
     is cropped to a stripe, and the paintings in this one are the point. The
     file follows the landscape encode's name, with "phone" before "scrub"
     (assets/film-scrub.mp4 -> assets/film-phone-scrub.mp4), so the page still
     carries one source and the portrait encode is the only new film asset. */

  function filmSource() {
    var src = video.getAttribute('data-src');
    if (!src) return null;
    if (!window.matchMedia('(orientation: portrait)').matches) return src;
    return src.replace(/-scrub\./, '-phone-scrub.');
  }

  function filmPoster() {
    var poster = video.getAttribute('data-poster-phone');
    if (!poster || !window.matchMedia('(orientation: portrait)').matches) {
      return video.getAttribute('poster') || 'assets/poster.jpg';
    }
    return poster;
  }

  /* The opening segment has its own, much lighter encode, one per shape, so the
     first scroll or touch pays for eight seconds of film instead of forty.
     A page whose markup carries no intro source simply gets the full one. */
  function introSource() {
    var src = video.getAttribute('data-intro-src');
    if (!src) return filmSource();
    if (!window.matchMedia('(orientation: portrait)').matches) return src;
    return video.getAttribute('data-intro-phone-src') || src;
  }

  /* ================= the film follows the scroll ================= */

  var want = null;    /* the time the scroll has asked for */
  var queued = 0;
  var pinTrigger = null;
  var degraded = false;
  var primed = false;
  var priming = false;

  /* Two encodes, one playhead. The intro element is the eight-second opening at
     a fraction of the weight; the second element is the whole film, so the
     scroll position means the same second on either one. Only one is visible.
     The full encode is requested a second before the playhead needs it, and the
     swap happens when it can actually draw, never before. */
  var INTRO_SECONDS = 8;
  var active = video;

  function activate(next) {
    if (!next || next === active) return;
    var previous = active;
    active = next;
    next.classList.add('is-live');
    if (previous) previous.classList.remove('is-live');
    flush();
  }

  function ensureFull(time) {
    /* A skip is a promise not to fetch the film: the jump to the claim runs the
       scroll trigger's last frame (progress 1), and without this the full
       encode would be requested by the very act of leaving. */
    if (!rest || !filmStarted || filmSkipped) return;
    if (time >= INTRO_SECONDS - 1) {
      if (!rest.getAttribute('src')) {
        rest.poster = filmPoster();
        rest.preload = 'auto';
        rest.src = filmSource();
      }
      if (rest.readyState >= 1) activate(rest);
    } else if (active === rest) {
      activate(video);
    }
  }

  function flush() {
    queued = 0;
    if (!active || want === null) return;
    /* a seek asked for before the stream has data is dropped silently, so the
       request stays queued and loadeddata/seeked come back for it */
    if (active.readyState < 1) return;
    /* one seek at a time: setting currentTime on every frame while the last
       seek is still open buries a phone decoder in requests, and the frame
       that finally settles can be an older one. seeked calls this again with
       the latest target, so a fast scroll still lands where it finished. */
    if (active.seeking) return;
    if (Math.abs(active.currentTime - want) > 0.04) {
      try { active.currentTime = want; } catch (error) { /* a refused seek is not fatal */ }
    }
  }

  function paintStage(progress) {
    want = Math.max(0, Math.min(DURATION, progress * DURATION));
    ensureFull(want);
    if (!queued) queued = requestAnimationFrame(flush);
  }

  /* iOS will not paint a frame from a paused, muted inline video until it has
     played once. Asking on the first touch gives the decoder a live first frame
     before the scroll sends it anywhere; it pauses immediately, and the seek
     that follows is the scroll's own. */
  function prime() {
    if (primed || priming || !video || !canScrub) return;
    startFilm();
    priming = true;
    try {
      video.muted = true;
      var started = video.play();
      var settle = function () {
        video.pause();
        priming = false;
        primed = true;
        flush();
      };
      if (started && typeof started.then === 'function') {
        started.then(settle, function () {
          /* leave it armed: the next touch can try again if this one was refused */
          priming = false;
        });
      } else {
        settle();
      }
    } catch (error) { priming = false; /* priming is best effort */ }
  }

  /* an encode that is absent or refuses to load must not leave a black stage:
     the page falls back to the poster and the captions in flow, which is the
     cut a visitor without the file would otherwise have got anyway */
  function degrade() {
    if (degraded) return;
    degraded = true;
    mode = 'still';
    if (stage) stage.setAttribute('data-mode', mode);
    if (pinTrigger) { pinTrigger.kill(); pinTrigger = null; }
    if (hint) hint.classList.add('is-gone');
  }

  /* The poster costs a fraction of the film, so the first paint is a still.
     The encode is requested only when the visitor actually starts the intro
     (a scroll or a touch on the stage), and never when they take the skip. */
  var filmStarted = false;
  var filmSkipped = false;
  if (window.location.hash && window.location.hash !== '#stage') filmSkipped = true;

  function startFilm() {
    if (filmStarted || filmSkipped || !canScrub || !video) return;
    var source = filmSource();
    if (!source) return;
    filmStarted = true;
    video.poster = filmPoster();
    video.preload = 'auto';
    video.src = introSource();
    video.pause();
  }

  if (canScrub && video) {
    video.poster = filmPoster();
    video.preload = 'none';
    video.addEventListener('loadeddata', flush);
    video.addEventListener('seeked', flush);
    video.addEventListener('error', degrade);

    /* The second encode stays empty and unrequested until the playhead nears
       the intro's end, so a visitor who skips never asks for it at all. */
    if (rest) {
      rest.preload = 'none';
      /* The handover is driven by the file, not by the next scroll tick: the
         moment the full encode can draw a frame and the playhead is past the
         intro, it becomes the visible one. A visitor who stops scrolling at
         second nine still gets the picture rather than a stalled intro. */
      var takeOver = function () {
        if (want !== null && want >= INTRO_SECONDS - 1) activate(rest);
      };
      rest.addEventListener('loadeddata', takeOver);
      rest.addEventListener('canplay', takeOver);
      rest.addEventListener('seeked', function () { if (active === rest) flush(); });
      rest.addEventListener('error', degrade);
    }

    window.addEventListener('scroll', function () {
      if (window.scrollY > 2) startFilm();
    }, { passive: true });

    window.addEventListener('touchstart', function (event) {
      if (!event.target || !event.target.closest || !event.target.closest('.stage')) return;
      if (event.target.closest('[data-skip-film]')) return;
      startFilm();
      prime();
    }, { passive: true });

    Array.prototype.forEach.call(document.querySelectorAll('[data-skip-film]'), function (link) {
      link.addEventListener('click', function () { filmSkipped = true; });
    });

    /* a direct jump to a later section is not a scroll through the intro */
    Array.prototype.forEach.call(document.querySelectorAll('a[href^="#"]'), function (link) {
      if (link.getAttribute('href') === '#stage' || link.hasAttribute('data-skip-film')) return;
      link.addEventListener('click', function () { filmSkipped = true; });
    });

    Array.prototype.forEach.call(document.querySelectorAll('.masthead a[href="#stage"]'), function (link) {
      link.addEventListener('click', function () {
        filmSkipped = false;
        startFilm();
      });
    });
  }

  /* ================= the hint stands down after the first scroll ================= */

  if (hint && canScrub) {
    var dismissHint = function () {
      if (window.scrollY > 40) hint.classList.add('is-gone');
    };
    window.addEventListener('scroll', dismissHint, { passive: true });
  }

  /* ================= captions ride the film ================= */

  if (canScrub && !degraded) {
    var perSecond = 100 / DURATION;
    var life = function (seconds) { return seconds * perSecond; };
    var FADE = 0.9;             /* seconds of film a caption takes to come and go */

    /* [in, out] in seconds of film, each inside the shot it describes:
       hook 0-5.2, spark 5.2-9, turn 9-15, gods 15-22.2, press 22.2-30,
       many 30-35, and the mark from 35 with no caption over it */
    var CAPTIONS = [
      [2.6, 5.0],
      [5.6, 8.8],
      [9.6, 14.6],
      [15.8, 21.8],
      [23.0, 29.4],
      [30.8, 34.4]
    ];

    var timeline = gsap.timeline({
      scrollTrigger: {
        trigger: stage,
        start: 'top top',
        end: '+=' + (STAGE_SCREENS * 100) + '%',
        pin: true,
        scrub: 0.6,
        anticipatePin: 1,
        invalidateOnRefresh: true,
        onUpdate: function (self) { paintStage(self.progress); },
        onLeaveBack: function () { paintStage(0); }
      }
    });
    pinTrigger = timeline.scrollTrigger;
    timeline.to({}, { duration: 100 });

    /* every beat shares one cell, so only one is ever in the frame */
    gsap.set(beats, { autoAlpha: 0, y: 18 });
    var title = beats[0];
    gsap.set(title, { autoAlpha: 1, y: 0 });
    timeline.to(title, { autoAlpha: 0, y: -14, duration: life(FADE) }, life(2.2));

    beats.slice(1).forEach(function (beat, index) {
      var span = CAPTIONS[index];
      if (!span) return;
      timeline.to(beat, { autoAlpha: 1, y: 0, duration: life(FADE) }, life(span[0]));
      timeline.to(beat, { autoAlpha: 0, y: -14, duration: life(FADE) }, life(span[1] - FADE));
    });
  }

  /* ================= the download button knows the platform ================= */

  var ua = navigator.userAgent;
  /* an iPhone's UA contains both iPhone and Mac OS X: check the device first,
     or the mobile CTA offers a macOS download */
  var isPhone = /iPhone|iPad|iPod|Android/i.test(ua)
    || (navigator.maxTouchPoints > 1 && /Mac/i.test(ua));
  var isMac = !isPhone && /Mac/i.test(ua);
  var platformLabel = isPhone ? 'Get the desktop app'
    : isMac ? 'Download for macOS'
    : /Windows/i.test(ua) ? 'Download for Windows'
    : 'See the releases';
  Array.prototype.forEach.call(document.querySelectorAll('.js-platform'), function (el) {
    el.textContent = platformLabel;
  });

  /* the sizes are facts from the 1.0.2 release (bump with desktop/package.json):
     Windows 108 MB, macOS 124 MB on Apple silicon and 128 MB on Intel. The
     markup carries the Windows figure; only a Mac needs a different one. */
  if (isPhone) {
    Array.prototype.forEach.call(document.querySelectorAll('.js-meta'), function (el) {
      el.textContent = 'Windows and macOS · free';
    });
  } else if (isMac) {
    Array.prototype.forEach.call(document.querySelectorAll('.js-meta'), function (el) {
      el.textContent = 'Version 1.0.2 · 124 to 128 MB · free';
    });
  }

  /* ================= which section are we in ================= */

  var navLinks = Array.prototype.slice.call(document.querySelectorAll('.masthead__nav a:not(.masthead__take)'));
  var supportsScrollTargetGroup = typeof CSS !== 'undefined' && CSS.supports && CSS.supports('scroll-target-group: auto');

  if (supportsScrollTargetGroup) {
    var syncTargetCurrent = function () {
      var activeLink = document.querySelector('.masthead__nav a:target-current');
      navLinks.forEach(function (link) {
        if (link === activeLink) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      });
    };
    syncTargetCurrent();
    document.addEventListener('scrollend', syncTargetCurrent, { passive: true });
  } else if ('IntersectionObserver' in window) {
    var seen = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var hash = '#' + entry.target.id;
        navLinks.forEach(function (link) {
          /* 'location', not 'page': this marks the section being read, not the page */
          if (link.getAttribute('href') === hash) link.setAttribute('aria-current', 'location');
          else link.removeAttribute('aria-current');
        });
      });
    }, { rootMargin: '-45% 0px -50% 0px' });

    ['stage', 'press', 'layers', 'plugins', 'proofs', 'examples', 'take'].forEach(function (id) {
      var section = $(id);
      if (section) seen.observe(section);
    });
  }

  /* ================= the page sets itself as it is read ================= */

  if (hasScroll && document.documentElement.classList.contains('motion')) {
    window.__motionReady = true;

    var RISE = 0.62;      /* seconds, a caption's length of breath */
    var WIPE = 0.95;
    var line = window.innerHeight * 0.88;

    function rise(el, delay) {
      gsap.fromTo(el, { y: 18 }, {
        opacity: 1, y: 0, duration: RISE, ease: 'power3.out',
        delay: delay || 0, overwrite: true
      });
    }

    /* a heading opens from its baseline, a plate from its top edge */
    function open(el, delay) {
      var plate = el.tagName === 'IMG';
      gsap.to(el, {
        clipPath: plate ? 'inset(0 0 0% 0)' : 'inset(0 0 -8% 0)',
        duration: plate ? 0.85 : WIPE,
        ease: 'power4.out',
        delay: delay || 0,
        overwrite: true
      });
    }

    function arm(list, play) {
      list.forEach(function (el, index) {
        var box = el.getBoundingClientRect();
        if (box.bottom < 0) {
          /* already read past (a reload halfway down): never hide it again */
          gsap.set(el, { opacity: 1, y: 0, clipPath: 'none' });
          return;
        }
        if (box.top < line) {
          /* on screen at arrival: set it, without waiting for a scroll */
          play(el, (index % 4) * 0.07);
          return;
        }
        ScrollTrigger.create({
          trigger: el,
          start: 'top 88%',
          once: true,
          onEnter: function () { play(el); }
        });
      });
    }

    arm(gsap.utils.toArray('[data-reveal]'), rise);
    arm(gsap.utils.toArray('[data-clip]'), open);
  }

  /* ================= the masthead menu ================= */

  var masthead = document.querySelector('.masthead');
  var menuToggle = document.querySelector('.menu-toggle');
  var menuNav = $('site-menu');
  var menuMedia = window.matchMedia('(max-width: 960px)');

  if (masthead && menuToggle && menuNav) {
    var menuLabel = menuToggle.querySelector('.menu-toggle__label');

    var setMenu = function (open) {
      var next = !!(open && menuMedia.matches);
      masthead.setAttribute('data-menu-open', String(next));
      menuToggle.setAttribute('aria-expanded', String(next));
      menuToggle.setAttribute('aria-label', next ? 'Close menu' : 'Open menu');
      if (menuLabel) menuLabel.textContent = next ? 'Close' : 'Menu';
      document.body.classList.toggle('menu-open', next);
      var pageMain = document.querySelector('main');
      var pageFooter = document.querySelector('.byline');
      if (pageMain) pageMain.toggleAttribute('inert', next);
      if (pageFooter) pageFooter.toggleAttribute('inert', next);
    };

    menuToggle.addEventListener('click', function () {
      setMenu(masthead.getAttribute('data-menu-open') !== 'true');
    });

    menuNav.addEventListener('click', function (event) {
      if (event.target.closest && event.target.closest('a')) setMenu(false);
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && masthead.getAttribute('data-menu-open') === 'true') {
        setMenu(false);
        menuToggle.focus();
      }
    });

    var closeMenu = function () { setMenu(false); };
    if (menuMedia.addEventListener) menuMedia.addEventListener('change', closeMenu);
    else menuMedia.addListener(closeMenu);
    setMenu(false);
  }

  /* ================= the motion preference ================= */

  var motionButtons = Array.prototype.slice.call(document.querySelectorAll('[data-motion-toggle]'));

  function syncMotionButtons() {
    motionButtons.forEach(function (button) {
      button.setAttribute('aria-checked', String(reduce));
      button.setAttribute('title', reduce
        ? 'Motion is reduced. Turn it off; reloads the page.'
        : 'Motion is on. Reduce it; reloads the page.');
    });
  }

  motionButtons.forEach(function (button) {
    button.addEventListener('click', function () {
      try { window.localStorage.setItem(MOTION_KEY, reduce ? 'full' : 'reduce'); } catch (error) {}
      window.location.reload();
    });
  });
  syncMotionButtons();

  /* ================= the web demo loads only when asked ================= */

  var demo = $('press');
  if (demo && demo.hasAttribute('data-demo')) {
    var demoStage = demo.querySelector('[data-demo-stage]');
    var demoStart = demo.querySelector('[data-demo-start]');
    var demoClose = demo.querySelector('[data-demo-close]');
    var demoStatus = demo.querySelector('[data-demo-status]');
    var demoLoading = demo.querySelector('[data-demo-loading]');
    var demoFrame = null;
    var demoWatchdog = 0;
    var demoUrl = demoStart.getAttribute('href');

    function demoSet(state) {
      demo.setAttribute('data-state', state);
      if (demoClose) demoClose.hidden = state === 'idle';
      if (demoLoading) demoLoading.hidden = state !== 'loading';
      if (demoStatus) {
        demoStatus.textContent = state === 'live' ? 'Web demo / live'
          : state === 'loading' ? 'Web demo / opening'
          : 'Web demo / ready';
      }
      if (state === 'loading') demoStage.setAttribute('aria-busy', 'true');
      else demoStage.removeAttribute('aria-busy');
    }

    function demoOpen() {
      if (demoFrame) return;
      demoSet('loading');
      demoFrame = document.createElement('iframe');
      demoFrame.title = 'Dither Studio web demo';
      // The embedded console drops its own masthead and splash; the window
      // around it already carries the title, and the start card was the wait.
      demoFrame.src = demoUrl + (demoUrl.indexOf('?') === -1 ? '?' : '&') + 'embed=1';
      demoFrame.loading = 'eager';
      demoFrame.setAttribute('allow', 'clipboard-read; clipboard-write');
      demoFrame.addEventListener('load', function () {
        if (!demoFrame || demoFrame.parentNode !== demoStage) return;
        window.clearTimeout(demoWatchdog);
        demoSet('live');
        demoFrame.focus();
      });
      demoStage.insertBefore(demoFrame, demo.querySelector('.demo__veil'));
      demoWatchdog = window.setTimeout(function () {
        if (!demoFrame || demoFrame.parentNode !== demoStage) return;
        demoStage.removeChild(demoFrame);
        demoFrame = null;
        demoSet('idle');
        demoStart.focus();
      }, 30000);
    }

    function demoShut() {
      if (!demoFrame) return;
      window.clearTimeout(demoWatchdog);
      demoStage.removeChild(demoFrame);
      demoFrame = null;
      demoSet('idle');
      demoStart.focus();
    }

    demoStart.addEventListener('click', function (event) {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (!window.matchMedia('(min-width: 900px)').matches) return;
      event.preventDefault();
      demoOpen();
    });
    if (demoClose) demoClose.addEventListener('click', demoShut);
    demoSet('idle');
  }

  /* ================= the proof loupe ================= */

  var proofRail = document.querySelector('.proofs__rail');
  var proofLoupe = document.querySelector('[data-proof-loupe]');
  var proofLoupeLens = proofLoupe ? proofLoupe.querySelector('[data-proof-loupe-lens]') : null;
  var proofLoupeLabel = proofLoupe ? proofLoupe.querySelector('[data-proof-loupe-label]') : null;
  if (proofRail && proofLoupe && proofLoupeLens && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
    var hideLoupe = function () {
      proofLoupe.classList.remove('is-visible');
    };
    var trackLoupe = function (event) {
      var image = event.target.closest ? event.target.closest('.proof img') : null;
      if (!image) {
        hideLoupe();
        return;
      }
      var rect = image.getBoundingClientRect();
      var x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
      var y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
      var pad = 100;
      var lx = Math.max(pad, Math.min(window.innerWidth - pad, event.clientX));
      var ly = Math.max(pad, Math.min(window.innerHeight - pad - 24, event.clientY));
      proofLoupe.style.setProperty('--x', lx + 'px');
      proofLoupe.style.setProperty('--y', ly + 'px');
      proofLoupeLens.style.backgroundImage = 'url("' + (image.currentSrc || image.src) + '")';
      proofLoupeLens.style.backgroundPosition = (x * 100).toFixed(2) + '% ' + (y * 100).toFixed(2) + '%';
      if (proofLoupeLabel) {
        var card = image.closest('.proof');
        var spec = card ? card.querySelector('.proof__spec') : null;
        proofLoupeLabel.textContent = spec ? spec.textContent : '2× / pixel loupe';
      }
      proofLoupe.classList.add('is-visible');
    };
    proofRail.addEventListener('pointermove', trackLoupe, { passive: true });
    proofRail.addEventListener('pointerleave', hideLoupe);
    proofRail.addEventListener('scroll', hideLoupe, { passive: true });
  }

  /* ================= the proof rail: arrows and a count ================= */

  var railControls = document.querySelector('[data-rail-controls]');
  var railPrev = document.querySelector('[data-rail-prev]');
  var railNext = document.querySelector('[data-rail-next]');
  var railCount = document.querySelector('[data-rail-count]');
  var railProofs = proofRail ? Array.prototype.slice.call(proofRail.querySelectorAll('.proof')) : [];

  if (proofRail && railControls && railPrev && railNext && railCount && railProofs.length > 1) {
    var railIndex = 0;
    var railQueued = 0;
    var railPad = 0;
    var twoDigits = function (number) { return (number < 10 ? '0' : '') + number; };

    var applyRailIndex = function (nearest) {
      railIndex = nearest;
      railPrev.disabled = nearest === 0;
      railNext.disabled = nearest === railProofs.length - 1;
      railCount.textContent = twoDigits(nearest + 1) + ' / ' + twoDigits(railProofs.length);
      railCount.setAttribute('aria-label', 'Proof ' + (nearest + 1) + ' of ' + railProofs.length);
    };

    var measureRail = function () {
      railPad = parseFloat(window.getComputedStyle(proofRail).paddingLeft) || 0;
      var start = proofRail.getBoundingClientRect().left + railPad;
      var nearest = 0;
      var distance = Infinity;

      railProofs.forEach(function (proof, index) {
        var gap = Math.abs(proof.getBoundingClientRect().left - start);
        if (gap < distance) {
          distance = gap;
          nearest = index;
        }
      });

      applyRailIndex(nearest);
    };

    var queueRailMeasure = function () {
      if (railQueued) return;
      railQueued = window.requestAnimationFrame(function () {
        railQueued = 0;
        measureRail();
      });
    };

    var moveRail = function (delta) {
      measureRail();
      var next = Math.max(0, Math.min(railProofs.length - 1, railIndex + delta));
      var left = proofRail.scrollLeft
        + railProofs[next].getBoundingClientRect().left
        - proofRail.getBoundingClientRect().left
        - railPad;

      proofRail.scrollTo({ left: left, behavior: reduce ? 'auto' : 'smooth' });
      applyRailIndex(next);
    };

    railControls.hidden = false;
    railPrev.addEventListener('click', function () { moveRail(-1); });
    railNext.addEventListener('click', function () { moveRail(1); });
    if ('onscrollsnapchange' in HTMLElement.prototype) {
      proofRail.addEventListener('scrollsnapchange', function (event) {
        var target = event.snapTargetInline;
        var idx = railProofs.indexOf(target);
        if (idx >= 0) applyRailIndex(idx);
      });
    } else {
      proofRail.addEventListener('scroll', queueRailMeasure, { passive: true });
    }
    window.addEventListener('resize', queueRailMeasure);
    window.addEventListener('load', measureRail);
    measureRail();
  }

  /* ================= native modal proof lightbox ================= */

  var lightbox = $('proof-lightbox');
  if (lightbox && typeof lightbox.showModal === 'function') {
    var lbStage = lightbox.querySelector('[data-lightbox-stage]');
    var lbCount = lightbox.querySelector('[data-lightbox-count]');
    var lbTitle = lightbox.querySelector('[data-lightbox-title]');
    var lbSpec = lightbox.querySelector('[data-lightbox-spec]');
    var lbNote = lightbox.querySelector('[data-lightbox-note]');
    var lbRaw = lightbox.querySelector('[data-lightbox-raw]');
    var lbPrev = lightbox.querySelector('[data-lightbox-prev]');
    var lbNext = lightbox.querySelector('[data-lightbox-next]');
    var lbZoom = lightbox.querySelector('[data-lightbox-zoom]');
    var lbItems = [];
    var lbIndex = 0;
    var lbPixel = false;
    var padTwo = function (n) { return (n < 10 ? '0' : '') + n; };

    /* Fallback light-dismiss for browsers without <dialog closedby="any"> */
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      var outside = function (event) {
        var rect = lightbox.getBoundingClientRect();
        return event.clientX < rect.left || event.clientX > rect.right ||
          event.clientY < rect.top || event.clientY > rect.bottom;
      };
      var pressedOutside = false;
      lightbox.addEventListener('pointerdown', function (event) {
        pressedOutside = outside(event);
      });
      lightbox.addEventListener('pointerup', function (event) {
        if (pressedOutside && outside(event)) lightbox.close();
      });
    }

    function renderLightbox() {
      var item = lbItems[lbIndex];
      if (!item) return;
      if (lbCount) lbCount.textContent = padTwo(lbIndex + 1) + ' / ' + padTwo(lbItems.length);
      if (lbPrev) lbPrev.disabled = lbIndex <= 0;
      if (lbNext) lbNext.disabled = lbIndex >= lbItems.length - 1;
      if (lbTitle) lbTitle.textContent = item.title || '';
      if (lbSpec) {
        lbSpec.textContent = item.spec || '';
        lbSpec.hidden = !item.spec;
      }
      if (lbNote) {
        lbNote.textContent = item.note || '';
        lbNote.hidden = !item.note;
      }
      if (lbRaw) {
        lbRaw.href = item.rawUrl || item.src;
      }

      if (lbZoom) {
        lbZoom.hidden = item.kind === 'motion';
        lbZoom.setAttribute('aria-pressed', String(lbPixel && item.kind !== 'motion'));
      }
      if (lbStage) {
        lbStage.textContent = '';
        if (lbPixel && item.kind !== 'motion') lbStage.setAttribute('data-zoom', 'pixel');
        else lbStage.removeAttribute('data-zoom');
        var media;
        if (item.kind === 'motion') {
          media = document.createElement('video');
          media.controls = true;
          media.autoplay = true;
          media.loop = true;
          media.muted = true;
          media.playsInline = true;
        } else {
          media = document.createElement('img');
          media.alt = item.alt || item.title || '';
          if (item.width) media.width = item.width;
          if (item.height) media.height = item.height;
        }
        media.src = item.src;
        lbStage.appendChild(media);
        lbStage.scrollTop = 0;
        lbStage.scrollLeft = 0;
      }
    }

    function openLightbox(items, startIndex) {
      if (!items || !items.length) return;
      lbItems = items;
      lbIndex = Math.max(0, Math.min(items.length - 1, startIndex || 0));
      lbPixel = false;
      renderLightbox();
      if (!lightbox.open) lightbox.showModal();
    }

    if (lbPrev) lbPrev.addEventListener('click', function () {
      if (lbIndex > 0) { lbIndex -= 1; renderLightbox(); }
    });
    if (lbNext) lbNext.addEventListener('click', function () {
      if (lbIndex < lbItems.length - 1) { lbIndex += 1; renderLightbox(); }
    });
    if (lbZoom) lbZoom.addEventListener('click', function () {
      lbPixel = !lbPixel;
      renderLightbox();
    });

    lightbox.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowLeft' && lbIndex > 0) {
        event.preventDefault();
        lbIndex -= 1;
        renderLightbox();
      } else if (event.key === 'ArrowRight' && lbIndex < lbItems.length - 1) {
        event.preventDefault();
        lbIndex += 1;
        renderLightbox();
      }
    });

    lightbox.addEventListener('close', function () {
      lightbox.returnValue = '';
      if (lbStage) lbStage.textContent = '';
    });

    window.__publicityLightbox = { open: openLightbox };

    /* Curated proof cards on the ivory sheet */
    var curatedItems = railProofs.map(function (figure) {
      var img = figure.querySelector('img');
      var titleEl = figure.querySelector('figcaption b');
      var specEl = figure.querySelector('.proof__spec');
      var noteEl = figure.querySelector('.proof__note');
      return {
        src: img ? img.getAttribute('src') : '',
        rawUrl: img ? img.getAttribute('src') : '',
        alt: img ? img.getAttribute('alt') : '',
        width: img && img.getAttribute('width') ? Number(img.getAttribute('width')) : 0,
        height: img && img.getAttribute('height') ? Number(img.getAttribute('height')) : 0,
        kind: 'still',
        title: titleEl ? titleEl.textContent.replace(/\.$/, '') : '',
        spec: specEl ? specEl.textContent : '',
        note: noteEl ? noteEl.textContent : ''
      };
    });

    railProofs.forEach(function (figure, index) {
      var btn = figure.querySelector('[data-proof-open]');
      if (!btn) return;
      btn.addEventListener('click', function () {
        if (proofLoupe) proofLoupe.classList.remove('is-visible');
        openLightbox(curatedItems, index);
      });
    });
  }

  /* a hook for the checks */
  window.__publicity = {
    stageTo: paintStage,
    state: function () {
      var current = document.querySelector('.masthead__nav a[aria-current]');
      return {
        stageTime: active ? +active.currentTime.toFixed(2) : 0,
        beats: beats.length,
        mode: mode,
        pinned: !!pinTrigger,
        motionPreference: reduce ? 'reduced' : 'full',
        filmStarted: filmStarted,
        filmSkipped: filmSkipped,
        videosOnPage: document.querySelectorAll('video').length,
        film: active && active.currentSrc ? active.currentSrc.split('/').pop() : null,
        filmPart: active === rest ? 'rest' : 'intro',
        dims: active && active.videoWidth ? active.videoWidth + '×' + active.videoHeight : null,
        motion: document.documentElement.classList.contains('motion'),
        demo: demo ? demo.getAttribute('data-state') : null,
        demoFrame: !!(demo && demo.querySelector('iframe')),
        lightboxOpen: !!(lightbox && lightbox.open),
        nav: current ? current.getAttribute('href') : null
      };
    }
  };
})();
