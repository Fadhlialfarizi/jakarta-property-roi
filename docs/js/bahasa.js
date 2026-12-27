/**
 * Terjemahan Inggris di atas halaman berbahasa Indonesia.
 *
 * Kode lain tetap menulis teks Indonesia. Saat bahasa Inggris aktif, tiap teks yang muncul dicari di kamus
 * (docs/js/kamus-en.js), dan format angkanya diubah: 7,5 jadi 7.5, "jt" jadi "M", "M" jadi "B".
 * Teks yang belum ada di kamus tetap tampil dalam bahasa Indonesia.
 */

const KUNCI = 'jpr-bahasa';
const ATRIBUT = ['title', 'aria-label', 'placeholder', 'alt'];
const LEWATI = 'script, style, [data-tanpa-terjemah]';

let aktif = 'id';
let kamus = null;
/** Teks asli tiap node, supaya bisa dikembalikan ke bahasa Indonesia tanpa memuat ulang halaman. */
const asli = new WeakMap();

/** Angka Indonesia ke format Inggris: 1.234,5 jadi 1,234.5 dan satuan rupiahnya ikut. */
export function angkaEn(teks) {
  return teks
    .replace(/(Rp\s?[\d.,]+) (?:M|miliar)\b|(\d)M\b/g, '$1$2B')
    .replace(/(\d)\s?(?:jt|juta)\b/g, '$1M')
    .replace(/\d{1,3}(?:\.\d{3})+(?:,\d+)?(?![\d.])|\d+,\d+/g, (a) => a.replace(/[.,]/g, (c) => (c === '.' ? ',' : '.')));
}

/** Cari di kamus, lalu di pola. Angka dibiarkan dalam format Indonesia supaya aman dipanggil bertingkat. */
function cari(teks, k) {
  const angka = teks.match(/\d+(?:[.,]\d+)*/g) || [];
  let urut = 0;
  const tetap = k.tetap[k.kunci(teks)]?.replace(/#(\d)?/g, (_, i) => (i ? angka[i - 1] : angka[urut++]));
  if (tetap !== undefined) return tetap;
  const [pola, ganti] = k.pola.find(([p]) => p.test(teks)) || [];
  if (!pola) return teks;
  return teks.replace(pola, typeof ganti === 'string' ? ganti : (...m) => ganti((x) => cari(x, k), ...m));
}

/** Terjemahkan satu potong teks. Spasi di ujung dipertahankan karena kalimat bisa terpotong oleh <strong>. */
export function terjemahkan(teks, k) {
  const [, awal, inti, akhir] = teks.match(/^(\s*)([\s\S]*?)(\s*)$/);
  return inti ? awal + angkaEn(cari(inti.replace(/\s+/g, ' '), k)) + akhir : teks;
}

function olahNode(node) {
  if (node.nodeType === Node.TEXT_NODE) {
    if (!node.data.trim() || node.parentElement?.closest(LEWATI)) return;
    const catat = asli.get(node);
    if (catat && node.data === catat.hasil) return;
    const hasil = terjemahkan(node.data, kamus);
    if (hasil === node.data) return;
    asli.set(node, { asli: node.data, hasil });
    node.data = hasil;
  } else if (node.nodeType === Node.ELEMENT_NODE && !node.closest(LEWATI)) {
    olahAtribut(node);
    for (const anak of node.childNodes) olahNode(anak);
  }
}

function olahAtribut(el) {
  for (const a of ATRIBUT) {
    const v = el.getAttribute(a);
    if (!v) continue;
    const catat = asli.get(el) || {};
    if (catat[a]?.hasil === v) continue;
    const hasil = terjemahkan(v, kamus);
    if (hasil === v) continue;
    asli.set(el, { ...catat, [a]: { asli: v, hasil } });
    el.setAttribute(a, hasil);
  }
}

function kembalikan(node) {
  const catat = asli.get(node);
  if (node.nodeType === Node.TEXT_NODE) {
    if (catat && node.data === catat.hasil) node.data = catat.asli;
    return;
  }
  if (catat) for (const a of ATRIBUT) if (catat[a] && node.getAttribute(a) === catat[a].hasil) node.setAttribute(a, catat[a].asli);
  for (const anak of node.childNodes) kembalikan(anak);
}

const pengamat = typeof MutationObserver === 'undefined' ? null : new MutationObserver((daftar) => {
  for (const m of daftar) {
    if (m.type === 'childList') m.addedNodes.forEach(olahNode);
    else if (m.type === 'characterData') olahNode(m.target);
    else if (!m.target.closest(LEWATI)) olahAtribut(m.target);
  }
});

async function pakai(bahasa) {
  pengamat.disconnect();
  kembalikan(document.body);
  aktif = bahasa;
  document.documentElement.lang = bahasa;
  if (bahasa === 'en') {
    kamus ??= (await import('./kamus-en.js')).KAMUS;
    olahNode(document.body);
    pengamat.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATRIBUT });
  }
  for (const b of document.querySelectorAll('[data-aksi-bahasa]')) {
    b.textContent = bahasa === 'en' ? 'ID' : 'EN';
    b.lang = bahasa === 'en' ? 'id' : 'en';
    const teks = bahasa === 'en' ? 'Ganti ke bahasa Indonesia' : 'Switch to English';
    b.title = teks;
    b.setAttribute('aria-label', teks);
  }
}

/** Urutan pilihan: ?lang=en di alamat, lalu pilihan tersimpan, lalu bahasa Indonesia. */
export async function siapkanBahasa() {
  let simpan = null;
  try { simpan = localStorage.getItem(KUNCI); } catch { /* penyimpanan bisa diblokir */ }
  const alamat = new URLSearchParams(window.location.search).get('lang');
  for (const b of document.querySelectorAll('[data-aksi-bahasa]')) {
    b.addEventListener('click', () => {
      const baru = aktif === 'en' ? 'id' : 'en';
      try { localStorage.setItem(KUNCI, baru); } catch { /* penyimpanan bisa diblokir */ }
      pakai(baru);
    });
  }
  await pakai((alamat || simpan) === 'en' ? 'en' : 'id');
}
