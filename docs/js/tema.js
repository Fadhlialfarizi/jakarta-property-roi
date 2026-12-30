/** Mode gelap atau terang. Pilihan disimpan di browser ini saja. */

import { iconSvg } from './icons.js';
import { pakaiWarnaPeta } from './jakarta-map.js';

const KUNCI = 'jpr-tema';

export const temaAktif = () => (document.documentElement.dataset.tema === 'terang' ? 'terang' : 'gelap');

function pasang(tema) {
  if (tema === 'terang') document.documentElement.dataset.tema = 'terang';
  else delete document.documentElement.dataset.tema;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', tema === 'terang' ? '#EDF1F7' : '#060A12');
  pakaiWarnaPeta(tema === 'terang');
  for (const b of document.querySelectorAll('[data-aksi-tema]')) {
    const mode = b.dataset.aksiTema;
    const teks = tema === 'terang' ? 'Mode gelap' : 'Mode terang';
    const labelSingkat = tema === 'terang' ? 'Gelap' : 'Terang';
    const suffix = mode === 'lengkap' ? `<span>${teks}</span>` : mode === 'label' ? `<span>${labelSingkat}</span>` : '';
    b.innerHTML = `${iconSvg(tema === 'terang' ? 'bulan' : 'matahari', 18)}${suffix}`;
    b.title = teks;
    b.setAttribute('aria-label', teks);
  }
}

/** @param {() => void} gambarUlang dipanggil setelah tema berganti, karena peta memakai kanvas */
export function siapkanTema(gambarUlang) {
  pasang(temaAktif());
  for (const b of document.querySelectorAll('[data-aksi-tema]')) {
    b.addEventListener('click', () => {
      const baru = temaAktif() === 'terang' ? 'gelap' : 'terang';
      try { localStorage.setItem(KUNCI, baru); } catch { /* penyimpanan bisa diblokir */ }
      pasang(baru);
      gambarUlang();
    });
  }
}
