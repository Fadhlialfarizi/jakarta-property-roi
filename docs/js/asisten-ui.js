/**
 * UI Drawer Panel Geser — Asisten ROI (kanan di desktop, sheet penuh di HP).
 * 100% lokal di browser, terhubung langsung ke aksi Peta, Banding, dan Kalkulator.
 */

import { iconSvg } from './icons.js';
import { createAsistenSession } from './asisten-engine.js';

const MOBILE_MQ = window.matchMedia('(max-width: 1023px)');

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Render bold sederhana **teks** setelah teks di-escape aman. */
function fmtRich(s) {
  return esc(s).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
}

function renderBotBody(res) {
  const kpisHtml = res.kpis?.length
    ? `<div class="asisten-kpis">${res.kpis.map((k) => `
        <div class="asisten-kpi${k.tone && k.tone !== 'neutral' ? ` is-${k.tone}` : ''}">
          <span>${esc(k.label)}</span>
          <strong>${esc(k.value)}</strong>
        </div>`).join('')}</div>`
    : '';

  const pHtml = (res.paragraphs || []).map((p) => `<p class="asisten-p">${fmtRich(p)}</p>`).join('');

  const ulHtml = res.bullets?.length
    ? `<ul class="asisten-list">${res.bullets.map((b) => `<li>${fmtRich(b)}</li>`).join('')}</ul>`
    : '';

  const tblHtml = res.table?.rows?.length
    ? `<div class="asisten-table-wrap"><table class="asisten-table">
        <thead><tr>${res.table.headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
        <tbody>${res.table.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody>
      </table></div>`
    : '';

  const metaParts = [];
  if (res.source) metaParts.push(`<div class="asisten-meta-line">Sumber: ${esc(res.source)}</div>`);
  if (res.disclaimer) metaParts.push(`<div class="asisten-meta-line is-disc">${esc(res.disclaimer)}</div>`);
  const metaHtml = metaParts.length ? `<div class="asisten-meta">${metaParts.join('')}</div>` : '';

  const actionsHtml = res.actions?.length
    ? `<div class="asisten-actions">${res.actions.map((a, idx) => `
        <button type="button" class="asisten-act-btn${idx === 0 ? ' is-primary' : ''}" data-act-idx="${idx}">${esc(a.label)}</button>`).join('')}</div>`
    : '';

  const followHtml = res.followUps?.length
    ? `<div class="asisten-followups">${res.followUps.map((f) => `
        <button type="button" class="asisten-chip" data-prompt="${esc(f)}">${esc(f)}</button>`).join('')}</div>`
    : '';

  return `
    <div class="asisten-title">${esc(res.title)}</div>
    ${kpisHtml}
    ${pHtml}
    ${ulHtml}
    ${tblHtml}
    ${metaHtml}
    ${actionsHtml}
    ${followHtml}`;
}

export function createAsistenDrawer({ rootEl, triggerBtn, getContext, actions }) {
  if (!rootEl) return null;

  const session = createAsistenSession();
  let isOpen = false;
  let lastTrigger = triggerBtn;

  rootEl.innerHTML = `
    <header class="asisten-head">
      <div class="asisten-head-txt">
        <h2 class="asisten-head-title">${iconSvg('asisten', 16)}<span>Asisten ROI</span></h2>
        <span class="asisten-ctx-pill" id="asisten-ctx-pill">267 kelurahan · Data lokal</span>
      </div>
      <div class="asisten-head-btns">
        <button type="button" class="asisten-ghost-btn" id="asisten-clear" title="Bersihkan percakapan">Bersihkan</button>
        <button type="button" class="icon-btn" id="asisten-close" aria-label="Tutup asisten">${iconSvg('x', 16)}</button>
      </div>
    </header>
    <div class="asisten-feed" id="asisten-feed" role="log" aria-live="polite" aria-label="Riwayat percakapan"></div>
    <form class="asisten-form" id="asisten-form" autocomplete="off">
      <label class="sr-only" for="asisten-input">Tanya asisten ROI</label>
      <input
        type="text"
        id="asisten-input"
        class="asisten-input"
        placeholder="Tanya NJOP, bandingkan kelurahan, atau hitung ROI..."
        spellcheck="false"
      />
      <button type="submit" class="asisten-send" id="asisten-send" aria-label="Kirim">${iconSvg('send', 16)}</button>
    </form>`;

  const feedEl = rootEl.querySelector('#asisten-feed');
  const ctxPillEl = rootEl.querySelector('#asisten-ctx-pill');
  const formEl = rootEl.querySelector('#asisten-form');
  const inputEl = rootEl.querySelector('#asisten-input');
  const clearBtn = rootEl.querySelector('#asisten-clear');
  const closeBtn = rootEl.querySelector('#asisten-close');

  function syncContext() {
    const ctx = getContext?.() || {};
    const kel = ctx.selectedKodeKel ? ctx.allKelMap?.get(ctx.selectedKodeKel) : null;
    if (ctxPillEl) {
      if (kel) ctxPillEl.textContent = `${kel.nama_kel} · ${kel.nama_kota.replace('Jakarta ', 'Jak')}`;
      else if (ctx.lastCalc?.kelName) ctxPillEl.textContent = `Kalkulator: ${ctx.lastCalc.kelName.split(' · ')[0]}`;
      else ctxPillEl.textContent = '267 kelurahan · Data lokal';
    }
  }

  function renderWelcome() {
    const ctx = getContext?.() || {};
    const starters = session.getStarterPrompts(ctx);
    feedEl.innerHTML = `
      <div class="asisten-welcome">
        <p class="asisten-welcome-lead">Tanyakan angka NJOP, akses transit, banjir, perbandingan dua wilayah, atau langsung hitung simulasi ROI dari data lokal dashboard.</p>
        <p class="asisten-welcome-note">Berjalan 100% di browser tanpa API key dan tanpa angka karangan.</p>
        <div class="asisten-starters">
          ${starters.map((s) => `<button type="button" class="asisten-chip is-starter" data-prompt="${esc(s)}">${esc(s)}</button>`).join('')}
        </div>
      </div>`;
    wirePromptChips(feedEl);
  }

  function runAction(act) {
    if (!act || !actions) return;
    if (act.type === 'select_kel') actions.selectKel?.(act.payload?.kode);
    else if (act.type === 'set_metric') actions.setMetric?.(act.payload?.metric);
    else if (act.type === 'open_calc_kel') actions.openCalcKel?.(act.payload?.kode);
    else if (act.type === 'fill_calc') actions.fillCalc?.(act.payload);
    else if (act.type === 'open_banding') actions.openBanding?.(act.payload?.a, act.payload?.b);
    else if (act.type === 'open_banding_one') actions.openBanding?.(act.payload?.a, null);
    else if (act.type === 'focus_station') actions.focusStation?.(act.payload?.station);
    else if (act.type === 'apply_screener') actions.applyScreener?.(act.payload);
    else if (act.type === 'open_tab') actions.openTab?.(act.payload?.tab);

    // Di HP, tutup drawer otomatis setelah aksi navigasi agar hasil peta/kalkulator langsung terlihat
    if (MOBILE_MQ.matches && act.type !== 'open_banding' && act.type !== 'open_banding_one') {
      close(false);
    }
  }

  function wirePromptChips(container) {
    container.querySelectorAll('[data-prompt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = btn.getAttribute('data-prompt');
        if (q) submitQuery(q);
      });
    });
  }

  function scrollBottom() {
    feedEl.scrollTop = feedEl.scrollHeight;
  }

  function submitQuery(raw) {
    const q = String(raw || '').trim();
    if (!q) return;

    // Bersihkan welcome box pada pesan pertama
    feedEl.querySelector('.asisten-welcome')?.remove();

    const userMsg = document.createElement('div');
    userMsg.className = 'asisten-msg is-user';
    userMsg.innerHTML = `<div class="asisten-bubble-user" data-tanpa-terjemah>${esc(q)}</div>`;
    feedEl.appendChild(userMsg);

    const ctx = getContext?.() || {};
    const res = session.ask(q, ctx);

    const botMsg = document.createElement('div');
    botMsg.className = 'asisten-msg is-bot';
    botMsg.innerHTML = `<div class="asisten-bubble-bot">${renderBotBody(res)}</div>`;
    feedEl.appendChild(botMsg);

    botMsg.querySelectorAll('[data-act-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = res.actions?.[Number(btn.getAttribute('data-act-idx'))];
        runAction(act);
      });
    });
    wirePromptChips(botMsg);
    scrollBottom();
  }

  function open(invoker = null) {
    if (invoker) lastTrigger = invoker;
    syncContext();
    if (isOpen) {
      inputEl.focus();
      return;
    }
    isOpen = true;
    rootEl.hidden = false;
    // Paksa frame agar animasi translate3d berjalan mulus
    requestAnimationFrame(() => rootEl.classList.add('is-open'));
    triggerBtn?.setAttribute('aria-expanded', 'true');
    setTimeout(() => { if (isOpen) inputEl.focus(); }, 60);
  }

  function close(restoreFocus = true) {
    if (!isOpen) return;
    isOpen = false;
    rootEl.classList.remove('is-open');
    triggerBtn?.setAttribute('aria-expanded', 'false');
    const finish = () => { if (!isOpen) rootEl.hidden = true; };
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) finish();
    else setTimeout(finish, 300);
    if (restoreFocus) lastTrigger?.focus?.();
  }

  function toggle(invoker = null) {
    if (isOpen) close(true);
    else open(invoker);
  }

  formEl.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = inputEl.value;
    inputEl.value = '';
    submitQuery(val);
    inputEl.focus();
  });

  clearBtn.addEventListener('click', () => {
    session.reset();
    renderWelcome();
    inputEl.focus();
  });

  closeBtn.addEventListener('click', () => close(true));
  triggerBtn?.addEventListener('click', () => toggle(triggerBtn));

  renderWelcome();
  syncContext();

  return {
    open,
    close,
    toggle,
    isOpen: () => isOpen,
    syncContext,
    ask: submitQuery,
  };
}
