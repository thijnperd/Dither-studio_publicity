/* The proof shelf, now part of the one-pager.
   It loads examples/manifest.json and examples/captions.json immediately when
   the shelf nears the viewport, then checks GitHub's contents API in the
   background so newly dropped files still appear automatically when online. */

(function () {
  'use strict';

  var REPO = 'thijnperd/Dither-studio_publicity';
  var DIR = 'examples';
  var IMAGE = /\.(avif|gif|jpe?g|png|webp)$/i;
  var VIDEO = /\.(mp4|mov|webm)$/i;
  var CACHE_KEY = 'dither:shelf:v4';
  var CACHE_MS = 60000;

  /* Curated display names for the files already in the folder. A new file
     still appears without editing this map; its file name becomes the title. */
  var TITLES = {
    'oedipus-crepuscular-euphoria': 'Oedipus, Crepuscular Euphoria',
    'thor-phosphor-slot': 'Thor, slot-mask phosphor',
    'council-riso-teal-amber': 'Council, Riso teal & amber',
    'oedipus-modulation-waves': 'Oedipus, modulation waves',
    'thor-neo-glow-medieval': 'Thor, medieval runes',
    'council-guilloche-rosette': 'Council, guilloche rosette',
    'oedipus-paper-distress': 'Oedipus, aged parchment',
    'council-shape-rings': 'Council, concentric rings',
    'adam-line-dmg': 'The Creation, line-damaged',
    'adam-the-gap': 'The gap, in ice',
    'hoplite-cyan-study': 'Hoplite, cyan study',
    'hoplite-full-figure': 'Hoplite, full figure',
    'hoplite-ink-study': 'Hoplite, ink study',
    'oedipus-glitch-sort': 'Oedipus, signal decay',
    'oedipus-gold-leaf': 'Oedipus, gold leaf',
    'oedipus-line-gameboy': 'Oedipus, four greens',
    'oedipus-the-answer': 'The answer',
    'orator-cyanotype': 'The orator, cyanotype',
    'thor-the-strike': 'Thor, the strike',
    'thor-thermal-cam': 'Thor, thermal',
    'oedipus-sweetie-16': 'Oedipus, Sweetie 16',
    'thor-endesga-strike': 'Thor, Endesga strike',
    'oedipus-nord-riddle': 'Oedipus, Nord',
    'oedipus-nord-wing': 'The wing, Nord',
    'council-sweetie-16': 'The Council, Sweetie 16',
    'council-endesga-court': 'The Council, Endesga court',
    'thor-oxide-rust': 'Thor, oxide',
    'thor-kaleido-mask': 'Thor, kaleidoscope',
    'oedipus-starfield': 'Oedipus, starfield',
    'oedipus-selenium-wing': 'The wing, selenium',
    'oedipus-tape-touch': 'The touch, tape',
    'oedipus-channel-roll': 'The touch, channel roll',
    'council-ripple-swirl': 'The Council, swirl'
  };

  /* The 1.0 plates lead the shelf, followed by the 0.3.0 set and earlier proofs. */
  var NEW_V1_FILES = {
    'oedipus-crepuscular-euphoria': 0,
    'thor-phosphor-slot': 1,
    'council-riso-teal-amber': 2,
    'oedipus-modulation-waves': 3,
    'thor-neo-glow-medieval': 4,
    'council-guilloche-rosette': 5,
    'oedipus-paper-distress': 6,
    'council-shape-rings': 7
  };

  var LEGACY_030_ORDER = {
    'council-sweetie-16': 10,
    'thor-kaleido-mask': 11,
    'oedipus-sweetie-16': 12,
    'thor-endesga-strike': 13,
    'oedipus-nord-wing': 14,
    'council-ripple-swirl': 15,
    'oedipus-nord-riddle': 16,
    'council-endesga-court': 17,
    'oedipus-selenium-wing': 18,
    'oedipus-tape-touch': 19,
    'oedipus-channel-roll': 20,
    'oedipus-starfield': 21,
    'thor-oxide-rust': 22
  };

  var section = document.getElementById('examples');
  var rail = document.getElementById('shelf-rail');
  var grid = document.getElementById('shelf-grid');
  var scroller = rail || grid;
  var note = document.getElementById('shelf-status');
  var liveRegion = document.getElementById('shelf-live');
  var count = document.getElementById('shelf-count');
  var countNote = document.getElementById('shelf-count-note');
  var controls = document.querySelector('[data-shelf-controls]');
  var railPrev = document.querySelector('[data-shelf-prev]');
  var railNext = document.querySelector('[data-shelf-next]');
  var railCount = document.querySelector('[data-shelf-count]');
  var filters = Array.prototype.slice.call(document.querySelectorAll('.examples__filters [data-filter]'));
  if (!section || !grid || !scroller || !note) return;

  var CAPTIONS = {};
  var currentFilter = 'all';
  var total = 0;
  var renderedFiles = [];
  var loaded = false;
  var loading = false;
  var railMoved = false;

  function visibleItems() {
    return Array.prototype.slice.call(grid.children).filter(function (item) {
      return !item.hidden;
    });
  }

  function numberItems() {
    visibleItems().forEach(function (item, index) {
      var plateIndex = item.querySelector('.shelf__index');
      if (plateIndex) plateIndex.textContent = (index < 9 ? '0' : '') + (index + 1);
    });
  }

  function baseName(name) {
    return name.replace(/\.[^.]+$/, '');
  }

  function badgeLabel(name, kind) {
    var key = baseName(name);
    if (Object.prototype.hasOwnProperty.call(NEW_V1_FILES, key)) return { text: '1.0', isNew: true };
    if (Object.prototype.hasOwnProperty.call(LEGACY_030_ORDER, key)) return { text: '0.3', isNew: false };
    return { text: kind === 'motion' ? 'Motion' : 'Still', isNew: false };
  }

  function sortRank(name) {
    var key = baseName(name);
    if (Object.prototype.hasOwnProperty.call(NEW_V1_FILES, key)) return NEW_V1_FILES[key];
    if (Object.prototype.hasOwnProperty.call(LEGACY_030_ORDER, key)) return LEGACY_030_ORDER[key];
    return 99;
  }

  function sortFiles(list) {
    return list.slice().sort(function (a, b) {
      var rankA = sortRank(a.name);
      var rankB = sortRank(b.name);
      var clipA = VIDEO.test(a.name) ? 1 : 0;
      var clipB = VIDEO.test(b.name) ? 1 : 0;
      return rankA - rankB || clipA - clipB ||
        a.name.localeCompare(b.name, 'en', { numeric: true, sensitivity: 'base' });
    });
  }

  function weight(bytes) {
    if (!bytes) return '';
    return bytes >= 1048576
      ? (bytes / 1048576).toFixed(bytes >= 10485760 ? 0 : 1) + ' MB'
      : Math.max(1, Math.round(bytes / 1024)) + ' KB';
  }

  function extension(name) {
    var found = /\.([^.]+)$/.exec(name);
    return found ? found[1].toUpperCase() : '';
  }

  function caption(name) {
    var base = name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
    return base ? base.charAt(0).toUpperCase() + base.slice(1) : name;
  }

  function displayTitle(name) {
    return TITLES[baseName(name)] || caption(name);
  }

  function fileCaption(name) {
    return CAPTIONS[name] || CAPTIONS[baseName(name)] || '';
  }

  function localURL(name) {
    return DIR + '/' + encodeURIComponent(name);
  }

  function downloadURL(file) {
    return file.download_url || 'https://github.com/' + REPO + '/raw/main/' + DIR + '/' + encodeURIComponent(file.name);
  }

  function specText(file, w, h) {
    var parts = [extension(file.name)];
    if (w && h) parts.push(w + ' × ' + h);
    var sizeText = weight(file.size);
    if (sizeText) parts.push(sizeText);
    return parts.join(' · ');
  }

  function setBusy(isBusy) {
    if (isBusy) grid.setAttribute('aria-busy', 'true');
    else grid.removeAttribute('aria-busy');
  }

  function buildLightboxItems() {
    var items = [];
    Array.prototype.forEach.call(grid.children, function (item, index) {
      if (item.hidden) return;
      var file = renderedFiles[index];
      if (!file) return;
      var kind = VIDEO.test(file.name) ? 'motion' : 'still';
      var specEl = item.querySelector('.shelf__spec');
      items.push({
        src: localURL(file.name),
        rawUrl: downloadURL(file),
        alt: displayTitle(file.name),
        width: file.width || 0,
        height: file.height || 0,
        kind: kind,
        title: displayTitle(file.name),
        spec: specEl ? specEl.textContent : specText(file, file.width, file.height),
        note: fileCaption(file.name)
      });
    });
    return items;
  }

  function render(list) {
    var sorted = sortFiles(list);
    renderedFiles = sorted;
    total = sorted.length;
    loaded = true;
    loading = false;
    railMoved = false;
    setBusy(false);

    if (!total) {
      grid.textContent = '';
      note.hidden = false;
      note.textContent = 'The shelf is empty. Drop a still or a clip into examples/ and push it.';
      if (count) count.textContent = '…';
      if (countNote) countNote.textContent = 'the folder is empty';
      return;
    }

    var hasMotion = sorted.some(function (file) { return VIDEO.test(file.name); });
    filters.forEach(function (button) {
      if (button.getAttribute('data-filter') === 'motion') button.hidden = !hasMotion;
    });
    if (!hasMotion && currentFilter === 'motion') {
      currentFilter = 'all';
      grid.setAttribute('data-filter', 'all');
    }

    grid.textContent = '';
    var shelf = document.createDocumentFragment();

    sorted.forEach(function (file) {
      var kind = VIDEO.test(file.name) ? 'motion' : 'still';
      var title = displayTitle(file.name);
      var src = localURL(file.name);
      var link = document.createElement('a');

      var item = document.createElement('li');
      item.className = 'shelf__item';
      item.setAttribute('data-kind', kind);
      item.hidden = currentFilter !== 'all' && kind !== currentFilter;

      link.className = 'shelf__link';
      link.href = downloadURL(file);
      link.target = '_blank';
      link.rel = 'noopener';
      link.setAttribute('aria-label', title + ', inspect full plate');

      link.addEventListener('click', function (event) {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        if (window.__publicityLightbox && typeof window.__publicityLightbox.open === 'function') {
          event.preventDefault();
          var visible = Array.prototype.slice.call(grid.children).filter(function (el) { return !el.hidden; });
          var visibleIdx = visible.indexOf(item);
          if (visibleIdx >= 0) window.__publicityLightbox.open(buildLightboxItems(), visibleIdx);
        }
      });

      var plate = document.createElement('span');
      plate.className = 'shelf__plate';

      var media;
      if (kind === 'motion') {
        media = document.createElement('video');
        media.muted = true;
        media.playsInline = true;
        media.preload = 'metadata';
        media.setAttribute('aria-hidden', 'true');
      } else {
        media = document.createElement('img');
        media.alt = '';
        media.loading = 'lazy';
        media.decoding = 'async';
        media.fetchPriority = 'low';
        if (file.width) media.width = file.width;
        if (file.height) media.height = file.height;
      }
      media.src = src;
      plate.appendChild(media);

      var badge = badgeLabel(file.name, kind);
      var tag = document.createElement('span');
      tag.className = 'shelf__tag' + (badge.isNew ? ' is-new' : '');
      tag.textContent = badge.text;
      plate.appendChild(tag);

      var meta = document.createElement('span');
      meta.className = 'shelf__meta';

      var indexEl = document.createElement('span');
      indexEl.className = 'shelf__index';
      indexEl.setAttribute('aria-hidden', 'true');

      var copy = document.createElement('span');
      copy.className = 'shelf__copy';

      var name = document.createElement('b');
      name.textContent = title;
      var spec = document.createElement('span');
      spec.className = 'shelf__spec';
      spec.textContent = specText(file, file.width, file.height);
      copy.appendChild(name);
      copy.appendChild(spec);

      var line = fileCaption(file.name);
      if (line) {
        var noteLine = document.createElement('span');
        noteLine.className = 'shelf__note';
        noteLine.textContent = line;
        copy.appendChild(noteLine);
      }

      meta.appendChild(indexEl);
      meta.appendChild(copy);

      media.addEventListener(kind === 'motion' ? 'loadedmetadata' : 'load', function () {
        var w = kind === 'motion' ? media.videoWidth : media.naturalWidth;
        var h = kind === 'motion' ? media.videoHeight : media.naturalHeight;
        if (w && h) {
          file.width = w;
          file.height = h;
          spec.textContent = specText(file, w, h);
        }
      }, { once: true });

      link.appendChild(plate);
      link.appendChild(meta);
      item.appendChild(link);
      shelf.appendChild(item);
    });

    grid.appendChild(shelf);
    note.textContent = '';
    note.hidden = true;
    scroller.scrollLeft = 0;
    numberItems();
    updateCount();
    updateRail();
    if (controls) controls.hidden = false;
    window.requestAnimationFrame(settleRail);
    window.setTimeout(settleRail, 600);
    window.setTimeout(settleRail, 1400);
  }

  function settleRail() {
    if (railMoved) return;
    scroller.scrollLeft = 0;
    updateRail();
  }

  function updateCount() {
    var shown = visibleItems().length;
    if (count) count.textContent = String(currentFilter === 'all' ? total : shown);
    if (countNote) {
      countNote.textContent = currentFilter === 'all'
        ? (total === 1 ? 'proof in the folder' : 'proofs in the folder')
        : 'of ' + total + ' proofs shown';
    }
  }

  function applyShelfIndex(nearest, totalItems) {
    railPrev.disabled = nearest === 0;
    railNext.disabled = nearest === totalItems - 1;
    railCount.textContent = (nearest < 9 ? '0' : '') + (nearest + 1) + ' / ' +
      (totalItems < 10 ? '0' : '') + totalItems;
    railCount.setAttribute('aria-label', 'Proof ' + (nearest + 1) + ' of ' + totalItems);
  }

  function updateRail() {
    if (!controls || !railPrev || !railNext || !railCount) return;
    var items = visibleItems();
    if (!items.length) {
      controls.hidden = true;
      return;
    }
    controls.hidden = false;
    var pad = parseFloat(window.getComputedStyle(scroller).paddingLeft) || 0;
    var start = scroller.getBoundingClientRect().left + pad;
    var nearest = 0;
    var best = Infinity;
    items.forEach(function (item, index) {
      var distance = Math.abs(item.getBoundingClientRect().left - start);
      if (distance < best) { best = distance; nearest = index; }
    });
    applyShelfIndex(nearest, items.length);
  }

  function moveRail(delta) {
    railMoved = true;
    var items = visibleItems();
    if (!items.length) return;
    var pad = parseFloat(window.getComputedStyle(scroller).paddingLeft) || 0;
    var start = scroller.getBoundingClientRect().left + pad;
    var nearest = 0;
    var best = Infinity;
    items.forEach(function (item, index) {
      var distance = Math.abs(item.getBoundingClientRect().left - start);
      if (distance < best) { best = distance; nearest = index; }
    });
    var next = Math.max(0, Math.min(items.length - 1, nearest + delta));
    var target = items[next];
    var left = scroller.scrollLeft + target.getBoundingClientRect().left - scroller.getBoundingClientRect().left - pad;
    var reduce = document.documentElement.getAttribute('data-motion') === 'reduce';
    scroller.scrollTo({ left: left, behavior: reduce ? 'auto' : 'smooth' });
    applyShelfIndex(next, items.length);
  }

  function show(filterName) {
    currentFilter = filterName;
    grid.setAttribute('data-filter', currentFilter);
    Array.prototype.forEach.call(grid.children, function (item) {
      item.hidden = currentFilter !== 'all' && item.getAttribute('data-kind') !== currentFilter;
    });
    scroller.scrollLeft = 0;
    filters.forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-filter') === currentFilter));
    });
    numberItems();
    updateCount();
    updateRail();
    if (liveRegion) {
      var shown = visibleItems().length;
      liveRegion.textContent = shown + (shown === 1 ? ' proof shown' : ' proofs shown');
    }
  }

  function filter() {
    filters.forEach(function (button) {
      button.addEventListener('click', function () {
        show(button.getAttribute('data-filter'));
      });
    });
  }

  function cached() {
    try {
      var held = sessionStorage.getItem(CACHE_KEY);
      if (!held) return null;
      var copy = JSON.parse(held);
      return Date.now() - copy.at < CACHE_MS ? copy.files : null;
    } catch (error) {
      return null;
    }
  }

  function readCaptions() {
    return fetch(DIR + '/captions.json', { cache: 'no-store' })
      .then(function (response) { return response.ok ? response.json() : {}; })
      .catch(function () { return {}; });
  }

  function readManifest() {
    return fetch(DIR + '/manifest.json', { cache: 'no-store' })
      .then(function (response) { return response.ok ? response.json() : null; })
      .catch(function () { return null; });
  }

  function fetchGitHubListing() {
    if (window.location.protocol === 'file:') return Promise.resolve(null);
    return fetch('https://api.github.com/repos/' + REPO + '/contents/' + DIR + '?ref=main', {
      headers: { Accept: 'application/vnd.github+json' }
    })
      .then(function (response) {
        if (!response.ok) return null;
        return response.json();
      })
      .then(function (entries) {
        if (!Array.isArray(entries)) return null;
        return entries.filter(function (entry) {
          return entry.type === 'file' && entry.name !== 'captions.json' && entry.name !== 'manifest.json' &&
            (IMAGE.test(entry.name) || VIDEO.test(entry.name));
        });
      })
      .catch(function () { return null; });
  }

  function mergeListings(baseList, remoteList) {
    if (!remoteList || !remoteList.length) return { files: baseList, changed: false };
    var byName = {};
    baseList.forEach(function (entry) { byName[entry.name] = entry; });
    var changed = false;
    remoteList.forEach(function (entry) {
      if (!byName[entry.name]) {
        byName[entry.name] = entry;
        changed = true;
      } else if (entry.download_url && !byName[entry.name].download_url) {
        byName[entry.name].download_url = entry.download_url;
      }
    });
    if (!changed) return { files: baseList, changed: false };
    return {
      files: Object.keys(byName).map(function (k) { return byName[k]; }),
      changed: true
    };
  }

  function failed(error) {
    loading = false;
    setBusy(false);
    note.hidden = false;
    note.textContent = '';
    if (count) count.textContent = '…';
    if (countNote) countNote.textContent = 'the folder could not be read';
    note.appendChild(document.createTextNode('The shelf could not be read (' + (error ? error.message : 'unavailable') + '). '));
    var link = document.createElement('a');
    link.href = 'https://github.com/' + REPO + '/tree/main/' + DIR;
    link.textContent = 'Open the folder on GitHub';
    note.appendChild(link);
  }

  function load() {
    if (loaded || loading) return;
    loading = true;
    setBusy(true);
    note.hidden = false;
    note.textContent = 'Reading the shelf…';
    if (count) count.textContent = '…';
    if (countNote) countNote.textContent = 'reading the folder';

    Promise.all([readCaptions(), readManifest()]).then(function (results) {
      var map = results[0];
      var manifest = results[1];
      CAPTIONS = map && typeof map === 'object' ? map : {};

      var held = cached();
      if (held && held.length) {
        render(held);
        return;
      }

      if (Array.isArray(manifest) && manifest.length) {
        render(manifest);
        fetchGitHubListing().then(function (remote) {
          var merged = mergeListings(manifest, remote);
          try {
            sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), files: merged.files }));
          } catch (error) {}
          if (merged.changed) render(merged.files);
        });
        return;
      }

      fetchGitHubListing().then(function (remote) {
        if (!remote || !remote.length) {
          failed(new Error('no manifest or API listing'));
          return;
        }
        try {
          sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), files: remote }));
        } catch (error) {}
        render(remote);
      });
    });
  }

  if (controls && railPrev && railNext) {
    var railQueued = 0;
    ['pointerdown', 'wheel', 'touchstart', 'keydown'].forEach(function (type) {
      scroller.addEventListener(type, function () { railMoved = true; }, { passive: true, once: true });
    });
    railPrev.addEventListener('click', function () { moveRail(-1); });
    railNext.addEventListener('click', function () { moveRail(1); });
    if ('onscrollsnapchange' in HTMLElement.prototype) {
      scroller.addEventListener('scrollsnapchange', function (event) {
        var items = visibleItems();
        var target = event.snapTargetInline;
        var idx = items.indexOf(target);
        if (idx >= 0) applyShelfIndex(idx, items.length);
      });
    } else {
      scroller.addEventListener('scroll', function () {
        if (railQueued) return;
        railQueued = window.requestAnimationFrame(function () {
          railQueued = 0;
          updateRail();
        });
      }, { passive: true });
    }
    window.addEventListener('resize', function () {
      if (railQueued) return;
      railQueued = window.requestAnimationFrame(function () {
        railQueued = 0;
        updateRail();
      });
    }, { passive: true });
  }

  filter();

  if (!('IntersectionObserver' in window)) {
    load();
    return;
  }

  var observer = new IntersectionObserver(function (entries) {
    if (!entries.some(function (entry) { return entry.isIntersecting; })) return;
    observer.disconnect();
    load();
  }, { rootMargin: '600px 0px' });
  observer.observe(section);
})();
