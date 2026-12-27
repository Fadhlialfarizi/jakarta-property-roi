/**
 * Bandingkan dua kelurahan berdampingan, dalam dialog bawaan browser.
 * Batang menunjukkan posisi tiap kelurahan di antara 261 kelurahan daratan, supaya semua ukuran bisa dibaca dengan skala yang sama.
 */

import { iconSvg } from './icons.js';
import { totalBanjir } from './jakarta-map.js';
import { persentil } from './layers.js';
import { fmtInt, fmtNum, fmtPct, fmtRpM2 } from './ui.js';

/** arah: 1 lebih tinggi lebih baik, -1 lebih rendah lebih baik, 0 tergantung kebutuhan pembeli. */
export function ukuranBanding({ trMap, amMap, swMap }) {
  const km = (v) => `${fmtNum(v, 1)} km`;
  return [
    { kunci: 'njop', nama: 'Nilai tanah (NJOP)', arah: 0, nilai: (k) => k.resmi.nj[2], teks: fmtRpM2 },
    { kunci: 'scbd', nama: 'Jarak ke SCBD', arah: -1, nilai: (k) => swMap[k.kode_kel]?.jarak_scbd_km, teks: km, lebih: ['lebih dekat ke SCBD'] },
    { kunci: 'stasiun', nama: 'Jarak ke stasiun', arah: -1, nilai: (k) => trMap[k.kode_kel]?.d, teks: km, lebih: ['lebih dekat ke stasiun'] },
    { kunci: 'fasilitas', nama: 'Skor fasilitas', arah: 1, nilai: (k) => amMap[k.kode_kel]?.s, teks: (v) => `${fmtInt(v)}/100`, lebih: ['fasilitasnya lebih dekat'] },
    { kunci: 'harian', nama: 'Toko dan tempat makan', arah: 1, nilai: (k) => (k.ling?.bl != null ? k.ling.bl + k.ling.mk : null), teks: (v) => `${fmtInt(v)} tempat`, lebih: ['lebih banyak toko dan tempat makan'] },
    { kunci: 'banjir', nama: 'Banjir tercatat', arah: -1, nilai: (k) => totalBanjir(k.resmi), teks: (v) => (v ? `${fmtInt(v)} kejadian` : 'Tanpa catatan'), lebih: ['lebih jarang tercatat banjir'] },
    { kunci: 'tinggi', nama: 'Ketinggian', arah: 0, nilai: (k) => k.ling?.el, teks: (v) => `${fmtInt(v)} m` },
    { kunci: 'hijau', nama: 'Ruang hijau', arah: 1, nilai: (k) => k.ling?.hj, teks: (v) => fmtPct(v, 1), lebih: ['ruang hijaunya lebih luas'] },
    { kunci: 'padat', nama: 'Penduduk per km²', arah: 0, nilai: (k) => k.resmi.pd, teks: fmtInt },
  ];
}

/** Baris tabel: nilai, posisi 0 sampai 100, dan siapa yang unggul (null bila seri atau tergantung kebutuhan). */
export function bandingkan(a, b, semua, konteks) {
  return ukuranBanding(konteks).map((u) => {
    const daftar = semua.map(u.nilai).filter((v) => v !== null && v !== undefined);
    const [va, vb] = [u.nilai(a) ?? null, u.nilai(b) ?? null];
    const beda = va === null || vb === null ? 0 : Math.sign(va - vb) * u.arah;
    return { ...u, a: va, b: vb, posA: persentil(va, daftar), posB: persentil(vb, daftar), unggul: beda > 0 ? 'a' : beda < 0 ? 'b' : null };
  });
}

/** Satu atau dua kalimat yang bisa langsung dibaca. */
export function ringkasBanding(a, b, baris) {
  const nj = baris.find((r) => r.kunci === 'njop');
  const [mahal, murah, kali] = nj.a >= nj.b ? [a, b, nj.a / nj.b] : [b, a, nj.b / nj.a];
  const nilai = kali < 1.05 ? 'Nilai tanah keduanya hampir sama.' : `NJOP ${mahal.nama_kel} ${fmtNum(kali, 1)} kali ${murah.nama_kel}.`;
  const kelebihan = (sisi, k) => {
    const l = baris.filter((r) => r.unggul === sisi).map((r) => r.lebih[0]);
    if (!l.length) return '';
    return ` ${k.nama_kel} ${l.length > 1 ? `${l.slice(0, -1).join(', ')}, dan ${l.at(-1)}` : l[0]}.`;
  };
  return nilai + kelebihan('a', a) + kelebihan('b', b);
}

let dialog = null;

/** @param {object} c kelurahan (daratan), trMap, amMap, swMap, awal (kode kiri), kanan (kode atau null), onHitung(item), onBuka(kode) */
export function bukaBanding(c) {
  const semua = c.kelurahan;
  const byKode = new Map(semua.map((k) => [k.kode_kel, k]));
  const nama = (k) => `${k.nama_kel}, ${k.nama_kec}`;
  const byNama = new Map(semua.map((k) => [nama(k).toLowerCase(), k.kode_kel]));
  let [kiri, kanan] = [c.awal, c.kanan || c.swMap[c.awal]?.tetangga.map(([t]) => t).find((t) => byKode.has(t))];

  if (!dialog) {
    dialog = document.createElement('dialog');
    dialog.className = 'banding';
    dialog.setAttribute('aria-labelledby', 'banding-judul');
    document.body.append(dialog);
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  }
  dialog.innerHTML = `
    <div class="banding-isi">
      <header class="banding-kepala"><h2 id="banding-judul">Bandingkan dua kelurahan</h2>
        <button type="button" class="icon-btn" data-aksi="tutup" aria-label="Tutup perbandingan">${iconSvg('x', 18)}</button></header>
      <div class="banding-pilih">
        ${['a', 'b'].map((s, i) => `<label class="banding-sisi is-${s}"><span>Kelurahan ${i ? 'kedua' : 'pertama'}</span><input type="text" list="banding-daftar" data-sisi="${s}" autocomplete="off" spellcheck="false" /></label>`).join('')}
        <datalist id="banding-daftar">${semua.map((k) => `<option value="${nama(k)}"></option>`).join('')}</datalist>
      </div>
      <p class="banding-galat" role="alert" hidden></p>
      <div class="banding-hasil" aria-live="polite"></div>
    </div>`;
  const hasil = dialog.querySelector('.banding-hasil');
  const galat = dialog.querySelector('.banding-galat');
  const [inA, inB] = dialog.querySelectorAll('[data-sisi]');

  const gambar = () => {
    const [a, b] = [byKode.get(kiri), byKode.get(kanan)];
    inA.value = nama(a);
    inB.value = nama(b);
    const baris = bandingkan(a, b, semua, c);
    const batang = (pos, sisi) => `<span class="banding-jalur is-${sisi}"><i style="width:${pos ?? 0}%"></i></span>`;
    hasil.innerHTML = `
      <p class="banding-ringkas">${ringkasBanding(a, b, baris)}</p>
      <table class="banding-tabel"><thead class="sr-only"><tr><th>${a.nama_kel}</th><th>Ukuran</th><th>${b.nama_kel}</th></tr></thead><tbody>
        ${baris.map((r) => `<tr><td class="is-a${r.unggul === 'a' ? ' is-unggul' : ''}"><strong>${r.a === null ? '–' : r.teks(r.a)}</strong>${batang(r.posA, 'a')}</td>
          <th scope="row">${r.nama}</th>
          <td class="is-b${r.unggul === 'b' ? ' is-unggul' : ''}"><strong>${r.b === null ? '–' : r.teks(r.b)}</strong>${batang(r.posB, 'b')}</td></tr>`).join('')}
      </tbody></table>
      <p class="ket">Panjang batang adalah posisi di antara 261 kelurahan daratan, makin panjang makin besar angkanya. Angka tebal berwarna lebih baik untuk ukuran itu. NJOP, ketinggian, dan kepadatan tidak dinilai karena tergantung kebutuhanmu.</p>
      <div class="banding-aksi">${[a, b].map((k) => `<div><button type="button" class="btn btn-ghost" data-buka="${k.kode_kel}">Buka profil ${k.nama_kel}</button><button type="button" class="btn btn-lamp" data-hitung="${k.kode_kel}">Hitung ROI</button></div>`).join('')}</div>`;
    for (const x of hasil.querySelectorAll('[data-buka]')) x.addEventListener('click', () => { dialog.close(); c.onBuka(x.dataset.buka); });
    for (const x of hasil.querySelectorAll('[data-hitung]')) x.addEventListener('click', () => { dialog.close(); c.onHitung(byKode.get(x.dataset.hitung)); });
  };

  for (const inp of [inA, inB]) {
    inp.addEventListener('focus', () => inp.select());
    inp.addEventListener('change', () => {
      const teks = inp.value.trim().toLowerCase();
      const kode = byNama.get(teks) || semua.find((k) => k.nama_kel.toLowerCase() === teks)?.kode_kel;
      const lain = inp === inA ? kanan : kiri;
      const pesan = !kode ? 'Kelurahan itu tidak ditemukan. Pilih dari daftar yang muncul saat mengetik.' : kode === lain ? 'Pilih dua kelurahan yang berbeda.' : '';
      galat.textContent = pesan;
      galat.hidden = !pesan;
      inp.toggleAttribute('aria-invalid', Boolean(pesan));
      if (pesan) return;
      if (inp === inA) kiri = kode;
      else kanan = kode;
      gambar();
    });
  }
  dialog.querySelector('[data-aksi="tutup"]').addEventListener('click', () => dialog.close());
  gambar();
  dialog.showModal();
}
