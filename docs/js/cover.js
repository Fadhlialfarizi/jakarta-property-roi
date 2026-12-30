/**
 * Page 1 — Minimalist Editorial Cover Controller (Jakarta Property ROI Observatory)
 * Mengelola 3 slide foto malam Jakarta 2K–4K seragam, switcher vertikal minimalis kanan,
 * pencarian autocomplete (267 kelurahan & 109 stasiun), dan perpindahan mulus ke Dashboard.
 */

const LAYER_OPTIONS = [
  { key: 'njop', label: 'Nilai tanah (NJOP)', desc: 'Pajak bumi 2026 per m²' },
  { key: 'klaster', label: 'Klaster wilayah', desc: 'K-Means 4 profil kota' },
  { key: 'lisa', label: 'Pola spasial (LISA)', desc: 'Moran lokal & tetangga' },
  { key: 'transit', label: 'Akses transit', desc: 'Rel MRT/LRT/KRL & TJ' },
  { key: 'amenities', label: 'Fasilitas publik', desc: 'RS, mal, kampus, sekolah' },
  { key: 'banjir', label: 'Banjir tercatat', desc: '12 bulan kejadian resmi' },
  { key: 'tinggi', label: 'Ketinggian', desc: 'Elevasi DEM (mdpl)' },
  { key: 'hijau', label: 'Ruang hijau', desc: 'Taman & hutan kota OSM' },
];

const TAB_OPTIONS = [
  { key: 'wilayah', label: 'Peta Interaktif', desc: 'Choropleth 267 kelurahan' },
  { key: 'temuan', label: 'Temuan utama', desc: 'Lima hal yang terlihat dari data' },
  { key: 'kalkulator', label: 'Kalkulator ROI', desc: 'Monte Carlo & perbandingan aset' },
  { key: 'data', label: 'Sumber & Data', desc: 'Metodologi, Moran & impor CSV' },
];

const SLIDE_COPY = [
  {
    eyebrow: 'DUKUH ATAS · JAKARTA PUSAT',
    title: ['Jakarta Property', 'ROI Observatory'],
    sub: 'Peta nilai tanah NJOP 2026, akses transit, catatan banjir, dan simulasi ROI di 267 kelurahan DKI Jakarta.',
    h: 'Sudirman & Dukuh Atas',
    p: 'Jakarta Pusat',
    pos: 'center 52%',
  },
  {
    eyebrow: 'SCBD · JAKARTA SELATAN',
    title: ['Pola Spasial', 'Nilai Tanah'],
    sub: 'Autokorelasi Moran’s I, LISA, dan pengelompokan wilayah lintas lima kota administrasi.',
    h: 'SCBD & Senayan',
    p: 'Jakarta Selatan',
    pos: 'center 50%',
  },
  {
    eyebrow: 'BUNDARAN HI · JAKARTA PUSAT',
    title: ['Simulasi ROI', 'Tanpa Tebakan'],
    sub: 'Monte Carlo 2.000 iterasi, pajak DKI terbaru, dan pembanding deposito hingga IHSG.',
    h: 'Bundaran HI & Thamrin',
    p: 'Jakarta Pusat',
    pos: 'center 52%',
  },
];

const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2);

export function createCoverController({
  rootEl,
  coverMediaItems = [],
  onEnterDashboard,
}) {
  if (!rootEl) return null;

  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const heroEl = rootEl.querySelector('#cover-hero');
  const slidesWrap = rootEl.querySelector('#cover-slides');
  const mistEl = rootEl.querySelector('#cover-mist');
  const railEl = rootEl.querySelector('#cover-rail');
  const thumbsWrap = rootEl.querySelector('#cover-thumbs') || railEl;
  const capEl = rootEl.querySelector('#cover-cap');

  const locInput = rootEl.querySelector('#cover-kel-search');
  const locList = rootEl.querySelector('#cover-kel-listbox');
  const layerBtn = rootEl.querySelector('#cover-layer-btn');
  const layerValEl = rootEl.querySelector('#cover-layer-val');
  const layerPop = rootEl.querySelector('#cover-layer-pop');
  const tabBtn = rootEl.querySelector('#cover-tab-btn');
  const tabValEl = rootEl.querySelector('#cover-tab-val');
  const tabPop = rootEl.querySelector('#cover-tab-pop');
  const goBtn = rootEl.querySelector('#cover-go');

  const mediaItems = coverMediaItems.length
    ? coverMediaItems
    : [
        { id: 'sudirman', night: 'assets/cover/sudirman-night.webp?v=32', day: 'assets/cover/sudirman-day.webp?v=32', thumb_night: 'assets/cover/thumb-sudirman-night.webp?v=32', thumb_day: 'assets/cover/thumb-sudirman-day.webp?v=32' },
        { id: 'scbd', night: 'assets/cover/scbd-night.webp?v=32', day: 'assets/cover/scbd-day.webp?v=32', thumb_night: 'assets/cover/thumb-scbd-night.webp?v=32', thumb_day: 'assets/cover/thumb-scbd-day.webp?v=32' },
        { id: 'bundaran-hi', night: 'assets/cover/bundaran-hi-night.webp?v=32', day: 'assets/cover/bundaran-hi-day.webp?v=32', thumb_night: 'assets/cover/thumb-bundaran-hi-night.webp?v=32', thumb_day: 'assets/cover/thumb-bundaran-hi-day.webp?v=32' },
      ];

  let kelurahanList = [];
  let stationList = [];
  let selectedKel = null;
  let selectedStation = null;
  let selectedMetric = 'njop';
  let selectedTab = 'wilayah';

  let cur = 0;
  let busy = false;
  let paused = true;
  let timer = null;
  let kbRaf = null;
  let px = 0;
  let py = 0;
  let searchMatches = [];
  let searchIdx = -1;

  // Bangun slide dengan pasangan lapisan Malam + Siang identik
  slidesWrap.innerHTML = '';
  const slideEls = SLIDE_COPY.map((copy, i) => {
    const media = mediaItems[i] || mediaItems[0];
    const nightSrc = media.night || media.path;
    const daySrc = media.day || nightSrc;
    const div = document.createElement('div');
    div.className = 'cover-slide';
    div.dataset.i = String(i);
    const wordsHtml = copy.title
      .map((line) => line.split(' ').map((w) => `<span class="cw"><span>${w}</span></span>`).join(' '))
      .join('<br>');
    div.innerHTML = `
      <div class="cover-ph">
        <div class="cover-img is-night" style="background-image:url('${nightSrc}');background-position:${copy.pos}"></div>
        <div class="cover-img is-day" style="background-image:url('${daySrc}');background-position:${copy.pos}"></div>
      </div>
      <div class="cover-tint"></div>
      <div class="cover-copy">
        <div class="cover-eyebrow">${copy.eyebrow}</div>
        <h1 class="cover-ttl">${wordsHtml}</h1>
        <p class="cover-sub">${copy.sub}</p>
      </div>`;
    div.style.zIndex = i === 0 ? '2' : '0';
    div.style.visibility = i === 0 ? 'visible' : 'hidden';
    slidesWrap.appendChild(div);
    return div;
  });

  // Bangun 3 thumbnail switcher minimalis (ikut crossfade siang/malam)
  thumbsWrap.innerHTML = '';
  const thumbBtns = SLIDE_COPY.map((copy, i) => {
    const media = mediaItems[i] || mediaItems[0];
    const tNight = media.thumb_night || media.thumb || media.night || media.path;
    const tDay = media.thumb_day || tNight;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `cover-thumb${i === 0 ? ' on' : ''}`;
    btn.dataset.i = String(i);
    btn.setAttribute('aria-label', `Tampilkan slide ${media.judul || copy.h}`);
    btn.innerHTML = `
      <span class="cover-thumb-img is-night" style="background-image:url('${tNight}')"></span>
      <span class="cover-thumb-img is-day" style="background-image:url('${tDay}')"></span>`;
    btn.addEventListener('click', () => go(i));
    thumbsWrap.appendChild(btn);
    return btn;
  });

  function updateRailState(active) {
    thumbBtns.forEach((btn, i) => btn.classList.toggle('on', i === active));
    if (capEl) {
      capEl.classList.remove('show');
      setTimeout(() => {
        if (paused) return;
        const m = mediaItems[active];
        capEl.querySelector('strong').textContent = m?.judul || SLIDE_COPY[active].h;
        capEl.querySelector('span').textContent = m?.lokasi || SLIDE_COPY[active].p;
        capEl.classList.add('show');
      }, reduceMotion ? 0 : 120);
    }
  }

  function applyMask(el, p) {
    const a = (p * 135 - 35).toFixed(2);
    const b = (p * 135).toFixed(2);
    const m = `linear-gradient(to left, #000 ${a}%, rgba(0,0,0,0.6) ${((+a + +b) / 2).toFixed(2)}%, transparent ${b}%)`;
    el.style.webkitMaskImage = m;
    el.style.maskImage = m;
  }

  function stopKb() {
    if (kbRaf) {
      cancelAnimationFrame(kbRaf);
      kbRaf = null;
    }
  }

  function startKb() {
    stopKb();
    if (paused || reduceMotion) return;
    const ph = slideEls[cur].querySelector('.cover-ph');
    const t0 = performance.now();
    const mySlide = cur;
    const tick = () => {
      if (paused || cur !== mySlide || busy) {
        kbRaf = null;
        return;
      }
      const sec = (performance.now() - t0) / 1000;
      const sc = 1.03 + Math.min(sec, 12) * 0.0028;
      ph.style.transform = `translate3d(${(px * -0.45).toFixed(2)}%, ${(py * -0.35).toFixed(2)}%, 0) scale3d(${sc.toFixed(4)}, ${sc.toFixed(4)}, 1)`;
      kbRaf = requestAnimationFrame(tick);
    };
    kbRaf = requestAnimationFrame(tick);
  }

  function scheduleNext() {
    clearTimeout(timer);
    if (paused || reduceMotion) return;
    timer = setTimeout(() => go((cur + 1) % SLIDE_COPY.length), 6000);
  }

  function go(nextIdx) {
    if (busy || paused || nextIdx === cur) return;
    busy = true;
    clearTimeout(timer);
    stopKb();

    const A = slideEls[cur];
    const B = slideEls[nextIdx];
    B.style.visibility = 'visible';
    B.style.zIndex = '3';
    A.style.zIndex = '2';
    slideEls.forEach((s, i) => {
      if (i !== cur && i !== nextIdx) {
        s.style.visibility = 'hidden';
        s.style.zIndex = '0';
      }
    });
    B.querySelectorAll('.cw > span').forEach((s) => {
      s.style.transition = 'none';
      s.style.transform = 'none';
    });

    updateRailState(nextIdx);

    if (reduceMotion) {
      B.style.webkitMaskImage = 'none';
      B.style.maskImage = 'none';
      A.style.visibility = 'hidden';
      A.style.zIndex = '0';
      B.style.zIndex = '2';
      cur = nextIdx;
      busy = false;
      return;
    }

    applyMask(B, 0);
    const pa = A.querySelector('.cover-ph');
    const pb = B.querySelector('.cover-ph');
    const t0 = performance.now();
    const dur = 1050;

    const frame = () => {
      if (paused) {
        busy = false;
        return;
      }
      const t = Math.min(1, (performance.now() - t0) / dur);
      const e = easeInOutCubic(t);
      applyMask(B, e);
      pb.style.transform = `translate3d(${((1 - e) * 1.4).toFixed(2)}%, 0, 0) scale3d(${(1.09 - 0.06 * e).toFixed(4)}, ${(1.09 - 0.06 * e).toFixed(4)}, 1)`;
      pa.style.transform = `translate3d(${(-e * 1.4).toFixed(2)}%, 0, 0) scale3d(${(1.03 + 0.04 * e).toFixed(4)}, ${(1.03 + 0.04 * e).toFixed(4)}, 1)`;
      if (mistEl) {
        const edge = 100 - (e * 135 - 17.5);
        mistEl.style.transform = `translate3d(${edge.toFixed(2)}vw, 0, 0)`;
        mistEl.style.opacity = (Math.sin(Math.PI * t) * 0.85).toFixed(3);
      }
      if (t < 1) {
        requestAnimationFrame(frame);
      } else {
        B.style.webkitMaskImage = 'none';
        B.style.maskImage = 'none';
        A.style.visibility = 'hidden';
        A.style.zIndex = '0';
        B.style.zIndex = '2';
        if (mistEl) mistEl.style.opacity = '0';
        cur = nextIdx;
        busy = false;
        startKb();
        scheduleNext();
      }
    };
    requestAnimationFrame(frame);
  }

  // ---------- Entry bar popovers & autocomplete ----------
  function closeAllPops() {
    if (locList) locList.hidden = true;
    if (layerPop) layerPop.hidden = true;
    if (tabPop) tabPop.hidden = true;
    locInput?.setAttribute('aria-expanded', 'false');
    layerBtn?.setAttribute('aria-expanded', 'false');
    tabBtn?.setAttribute('aria-expanded', 'false');
    layerBtn?.classList.remove('is-open');
    tabBtn?.classList.remove('is-open');
  }

  function renderLayerPop() {
    if (!layerPop) return;
    layerPop.innerHTML = LAYER_OPTIONS.map((opt) => `
      <button type="button" class="cover-pop-item${opt.key === selectedMetric ? ' is-active' : ''}" data-layer="${opt.key}">
        <strong>${opt.label}</strong>
        <small>${opt.desc}</small>
      </button>`).join('');
    layerPop.querySelectorAll('[data-layer]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        selectedMetric = b.dataset.layer;
        if (layerValEl) layerValEl.textContent = LAYER_OPTIONS.find((x) => x.key === selectedMetric)?.label || selectedMetric;
        renderLayerPop();
        closeAllPops();
      });
    });
  }

  function renderTabPop() {
    if (!tabPop) return;
    tabPop.innerHTML = TAB_OPTIONS.map((opt) => `
      <button type="button" class="cover-pop-item${opt.key === selectedTab ? ' is-active' : ''}" data-dest-tab="${opt.key}">
        <strong>${opt.label}</strong>
        <small>${opt.desc}</small>
      </button>`).join('');
    tabPop.querySelectorAll('[data-dest-tab]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        selectedTab = b.dataset.destTab;
        if (tabValEl) tabValEl.textContent = TAB_OPTIONS.find((x) => x.key === selectedTab)?.label || selectedTab;
        renderTabPop();
        closeAllPops();
      });
    });
  }

  function renderLocMatches(query) {
    if (!locList) return;
    const q = String(query || '').trim().toLowerCase();
    const stHits = q.length >= 2
      ? stationList.filter((s) => s.n.toLowerCase().includes(q) || s.m.toLowerCase().includes(q)).slice(0, 3).map((s) => ({ kind: 'station', data: s }))
      : [];
    const kelHits = kelurahanList
      .filter((k) => !q || k.nama_kel.toLowerCase().includes(q) || k.nama_kec.toLowerCase().includes(q) || k.nama_kota.toLowerCase().includes(q))
      .slice(0, stHits.length ? 6 : 8)
      .map((k) => ({ kind: 'kel', data: k }));
    searchMatches = [...stHits, ...kelHits];
    searchIdx = searchMatches.length ? 0 : -1;

    if (!searchMatches.length) {
      locList.innerHTML = '<div class="cover-pop-item"><small>Kelurahan atau stasiun tidak ditemukan</small></div>';
    } else {
      locList.innerHTML = searchMatches.map((entry, idx) => {
        if (entry.kind === 'station') {
          return `<button type="button" class="cover-pop-item" role="option" data-loc-idx="${idx}" aria-selected="${idx === 0}">
            <div class="cover-pop-opt-row"><strong>${entry.data.n}</strong><span class="cover-pop-tag">${entry.data.m}</span></div>
            <small>Stasiun rel · radius 1,5 km</small>
          </button>`;
        }
        const k = entry.data;
        return `<button type="button" class="cover-pop-item" role="option" data-loc-idx="${idx}" aria-selected="${idx === 0}">
          <strong>${k.nama_kel}</strong>
          <small>${k.nama_kec} · ${k.nama_kota}</small>
        </button>`;
      }).join('');
      locList.querySelectorAll('[data-loc-idx]').forEach((b) => {
        b.addEventListener('mousedown', (e) => {
          e.preventDefault();
          pickSearchEntry(searchMatches[Number(b.dataset.locIdx)]);
        });
      });
    }
    locList.hidden = false;
    locInput?.setAttribute('aria-expanded', 'true');
  }

  function pickSearchEntry(entry) {
    if (!entry) return;
    if (entry.kind === 'station') {
      selectedStation = entry.data;
      selectedKel = null;
      if (locInput) locInput.value = `${entry.data.m} ${entry.data.n}`;
    } else {
      selectedKel = entry.data;
      selectedStation = null;
      if (locInput) locInput.value = entry.data.nama_kel;
    }
    closeAllPops();
  }

  function launchDashboard(overrides = {}) {
    closeAllPops();
    const payload = {
      tab: overrides.tab || selectedTab,
      metric: overrides.metric || selectedMetric,
      kodeKel: overrides.kodeKel !== undefined ? overrides.kodeKel : (selectedKel?.kode_kel || null),
      station: overrides.station !== undefined ? overrides.station : selectedStation,
    };
    onEnterDashboard?.(payload);
  }

  layerBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const willOpen = layerPop.hidden;
    closeAllPops();
    if (willOpen) {
      layerPop.hidden = false;
      layerBtn.setAttribute('aria-expanded', 'true');
      layerBtn.classList.add('is-open');
    }
  });

  tabBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const willOpen = tabPop.hidden;
    closeAllPops();
    if (willOpen) {
      tabPop.hidden = false;
      tabBtn.setAttribute('aria-expanded', 'true');
      tabBtn.classList.add('is-open');
    }
  });

  locInput?.addEventListener('focus', () => {
    if (layerPop) layerPop.hidden = true;
    if (tabPop) tabPop.hidden = true;
    layerBtn?.classList.remove('is-open');
    tabBtn?.classList.remove('is-open');
    renderLocMatches(locInput.value);
  });

  locInput?.addEventListener('input', () => {
    selectedKel = null;
    selectedStation = null;
    renderLocMatches(locInput.value);
  });

  locInput?.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && searchMatches.length) {
      e.preventDefault();
      searchIdx = (searchIdx + 1) % searchMatches.length;
      locList.querySelectorAll('[data-loc-idx]').forEach((b, i) => b.setAttribute('aria-selected', String(i === searchIdx)));
    } else if (e.key === 'ArrowUp' && searchMatches.length) {
      e.preventDefault();
      searchIdx = (searchIdx - 1 + searchMatches.length) % searchMatches.length;
      locList.querySelectorAll('[data-loc-idx]').forEach((b, i) => b.setAttribute('aria-selected', String(i === searchIdx)));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (!locList.hidden && searchIdx >= 0 && searchMatches[searchIdx]) {
        pickSearchEntry(searchMatches[searchIdx]);
      } else {
        launchDashboard();
      }
    } else if (e.key === 'Escape') {
      closeAllPops();
    }
  });

  goBtn?.addEventListener('click', () => launchDashboard());

  rootEl.querySelectorAll('[data-cover-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      launchDashboard({ tab: btn.dataset.coverNav, kodeKel: null, station: null });
    });
  });

  rootEl.addEventListener('click', (e) => {
    if (!e.target.closest('.cover-fld')) closeAllPops();
  });

  const onPointerMove = (e) => {
    if (paused) return;
    px = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
    py = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
  };
  const onVisibility = () => {
    if (document.hidden) {
      clearTimeout(timer);
      stopKb();
    } else if (!paused) {
      startKb();
      scheduleNext();
    }
  };
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  document.addEventListener('visibilitychange', onVisibility);

  renderLayerPop();
  renderTabPop();

  return {
    setData(kelurahan = [], stations = []) {
      kelurahanList = kelurahan;
      stationList = stations;
    },
    show() {
      paused = false;
      rootEl.classList.remove('is-leaving');
      rootEl.hidden = false;
      updateRailState(cur);
      if (heroEl.classList.contains('is-intro')) {
        setTimeout(() => {
          slideEls[0].querySelectorAll('.cw > span').forEach((s, i) => {
            s.style.transition = `transform 0.9s var(--ease-city) ${i * 0.07}s`;
          });
          heroEl.classList.remove('is-intro');
          startKb();
          scheduleNext();
        }, reduceMotion ? 0 : 100);
      } else {
        startKb();
        scheduleNext();
      }
    },
    pause() {
      paused = true;
      clearTimeout(timer);
      stopKb();
      closeAllPops();
    },
    hideAnimated(done) {
      this.pause();
      if (reduceMotion) {
        rootEl.hidden = true;
        done?.();
        return;
      }
      rootEl.classList.add('is-leaving');
      setTimeout(() => {
        rootEl.hidden = true;
        rootEl.classList.remove('is-leaving');
        done?.();
      }, 300);
    },
    pulseThemeShift() {
      if (!heroEl || reduceMotion) return;
      heroEl.classList.remove('is-mode-shifting');
      void heroEl.offsetWidth;
      heroEl.classList.add('is-mode-shifting');
      setTimeout(() => heroEl.classList.remove('is-mode-shifting'), 1000);
    },
    destroy() {
      this.pause();
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
