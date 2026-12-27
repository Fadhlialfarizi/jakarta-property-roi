/**
 * Kawasan yang menyambung dan pengaruh lokal (MGWR), dari data-pipeline/build_local_models.py.
 */

import { gambarPetaMini } from './peta-mini.js';
import { KAWASAN, KLASTER_COLORS, LAMP_RAMP, NEG_RAMP } from './jakarta-map.js';
import { KOTA, LAPISAN } from './layers.js';
import { fmtInt, fmtNum, fmtPct } from './ui.js';

/** Muat hasil lalu tempelkan ke tiap kelurahan sebagai `lok`. Tanpa berkasnya, kedua lapisan dihapus dari menu. */
export async function pasangKawasan(metrics) {
  const d = await fetch('data/local_models_jakarta.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!d) {
    delete LAPISAN.kawasan;
    delete LAPISAN.lokal;
    return null;
  }
  KAWASAN.push(...d.kawasan.daftar);
  for (const k of metrics.kelurahan) k.lok = d.kelurahan[k.kode_kel] || null;
  return d;
}

const minus = (v, d) => fmtNum(v, d).replace('-', '−');

/** Warna koefisien: biru muda bila NJOP turun saat faktornya naik, oranye bila naik, kosong bila tidak jelas. */
export function warnaKoefisien(b, batas) {
  if (b === null || b === undefined) return null;
  const ramp = b < 0 ? NEG_RAMP : LAMP_RAMP.slice(2);
  return ramp[Math.min(ramp.length - 1, Math.floor((Math.abs(b) / batas) * ramp.length))];
}

/** Empat faktor dengan jangkauan paling sempit, jadi pengaruhnya paling berbeda antarwilayah. */
const ARTI = {
  scbd: 'Makin jauh dari SCBD, NJOP makin rendah.',
  padat: 'Makin padat penduduknya, NJOP makin rendah.',
  tinggi: 'Makin tinggi datarannya, NJOP makin rendah.',
  stasiun: 'Makin jauh dari stasiun, NJOP makin rendah.',
};

/** Di kota mana pengaruhnya jelas, diurutkan dari yang terbanyak. */
function sebaranKota(kelurahan, j) {
  const isi = KOTA.map(([wid, nama]) => {
    const k = kelurahan.filter((x) => x.wilayah_id === wid && x.lok);
    return { nama, n: k.filter((x) => x.lok.b[j] !== null).length, dari: k.length };
  }).filter((x) => x.n).sort((a, b) => b.n - a.n);
  return isi.slice(0, 2).map((x) => `${x.nama} (${x.n} dari ${x.dari})`).join(' dan ');
}

/** @param {object} c data, geojson, kelurahan, onPeta(lapisan) */
export function renderKawasan(host, { data, geojson, kelurahan, onPeta }) {
  if (!host) return;
  if (!data) {
    host.innerHTML = '<section class="kartu"><h2>Kawasan</h2><p class="ket">Hasil kawasan tidak bisa dimuat. Muat ulang halaman untuk mencoba lagi.</p></section>';
    return;
  }
  const { kawasan: kw, faktor, banding } = data;
  const lokal = Object.keys(ARTI).map((k) => faktor.findIndex((f) => f.kunci === k)).sort((a, b) => faktor[a].jangkauan - faktor[b].jangkauan);
  const n = Object.keys(data.kelurahan).length;
  const [, , mgwr] = banding;
  host.innerHTML = `
    <section class="kartu">
      <h2>${kw.k} kawasan yang menyambung</h2>
      <p class="ket">Tiap kawasan adalah satu hamparan utuh dengan nilai tanah, kepadatan, banjir, dan jarak stasiun yang mirip. Nomor 1 punya NJOP tengah tertinggi.</p>
      <canvas class="kw-peta" role="img" aria-label="Peta ${kw.k} kawasan yang menyambung"></canvas>
      <div class="tabel-gulir"><table class="compact-table"><thead><tr><th>Kawasan</th><th class="num">Kelurahan</th><th class="num">NJOP</th><th class="num">Banjir</th><th class="num">Stasiun</th></tr></thead>
        <tbody>${kw.daftar.map((d, i) => `<tr><td><span class="kw-nama" title="${d.kecamatan.join(', ')}"><i style="background:${KLASTER_COLORS[d.warna]}">${i + 1}</i>${d.nama}</span></td><td class="num">${d.n}</td><td class="num">${fmtNum(d.njop / 1e6, 1)} jt</td><td class="num">${fmtNum(d.banjir, 1)}</td><td class="num">${fmtNum(d.stasiun, 1)} km</td></tr>`).join('')}</tbody></table></div>
      <p class="ket">Nama diambil dari dua kecamatan terbanyak. NJOP per m² dan jarak stasiun: nilai tengah. Banjir: rata-rata kejadian tiap kelurahan.</p>
      <button type="button" class="btn btn-lamp" data-peta="kawasan">Lihat di peta</button>
    </section>
    <section class="kartu">
      <h2>Pengaruhnya tidak sama di tiap wilayah</h2>
      <p class="ket">Empat faktor yang pengaruhnya paling berbeda antarwilayah. <span class="kw-kunci"><i style="background:${NEG_RAMP[3]}"></i>NJOP lebih rendah</span> <span class="kw-kunci"><i class="kw-kosong"></i>tidak jelas</span></p>
      <div class="kw-mini">${lokal.map((j) => `<figure><canvas role="img" data-faktor="${j}" aria-label="Peta pengaruh ${faktor[j].nama.toLowerCase()}: jelas di ${faktor[j].n_jelas} dari ${n} kelurahan"></canvas>
        <figcaption><strong>${faktor[j].nama}</strong><span>${ARTI[faktor[j].kunci]} Jelas di ${fmtInt(faktor[j].n_jelas)} kelurahan, paling banyak di ${sebaranKota(kelurahan, j)}.</span></figcaption></figure>`).join('')}</div>
      <button type="button" class="btn btn-ghost" data-peta="lokal">Lihat faktor terkuat di peta</button>
    </section>
    <section class="kartu">
      <h2>Seberapa jauh jangkauannya</h2>
      <p class="ket">Jumlah kelurahan terdekat yang dipakai untuk menaksir tiap faktor. Batang pendek berarti pengaruhnya khas setempat, batang penuh berarti hampir sama di seluruh Jakarta.</p>
      <div class="baris-list kw-jangkau">${[...faktor].sort((a, b) => a.jangkauan - b.jangkauan).map((f) => `<div class="baris"><span class="baris-nama">${f.nama}</span><span class="baris-jalur"><i style="width:${(f.jangkauan / n) * 100}%"${f.n_jelas ? '' : ' class="is-samar"'}></i></span><span class="baris-nilai">${f.jangkauan}</span></div>`).join('')}</div>
      <p class="ket">${faktor.filter((f) => !f.n_jelas).map((f) => f.nama).join(' dan ')} (batang samar) tidak jelas pengaruhnya di kelurahan mana pun.</p>
      <div class="tabel-gulir"><table class="compact-table"><thead><tr><th>Model</th><th class="num">AICc</th><th class="num">R²</th><th class="num">Sisa pola</th></tr></thead>
        <tbody>${banding.map((b) => `<tr${b === mgwr ? ' class="is-pakai"' : ''}><td>${b.nama}</td><td class="num">${fmtNum(b.aicc, 0)}</td><td class="num">${fmtNum(b.r2, 2)}</td><td class="num">${minus(b.moran, 2)}</td></tr>`).join('')}</tbody></table></div>
      <p class="ket">AICc makin kecil makin baik. Sisa pola adalah Moran's I pada residual, makin dekat 0 makin bersih. R² dihitung pada data yang sama dengan yang dilatih, jadi jangan dibaca sebagai kemampuan menebak.</p>
      <h3>Dibanding klaster K-Means</h3>
      <p class="ket">K-Means menjelaskan ${fmtPct(kw.kmeans.terjelaskan * 100, 0)} perbedaan antarkelurahan, tetapi ${kw.kmeans.k} klasternya terpencar jadi ${kw.kmeans.potongan} potongan. Kawasan menjelaskan ${fmtPct(kw.terjelaskan * 100, 0)} dan selalu utuh. Batasnya tetap bergantung pada metode.</p>
    </section>`;
  const byKode = new Map(kelurahan.map((k) => [k.kode_kel, k.lok]));
  gambarPetaMini(host.querySelector('.kw-peta'), geojson, (k) => KLASTER_COLORS[kw.daftar[byKode.get(k)?.kw]?.warna] || null, {
    label: kw.daftar.map((d, i) => ({ teks: String(i + 1), lng: d.label[0], lat: d.label[1] })),
  });
  for (const c of host.querySelectorAll('[data-faktor]')) {
    const j = Number(c.dataset.faktor);
    const batas = Math.max(...kelurahan.map((k) => Math.abs(k.lok?.b[j] ?? 0)));
    gambarPetaMini(c, geojson, (k) => warnaKoefisien(byKode.get(k)?.b[j], batas), { tepi: 4, garis: 0.4 });
  }
  for (const b of host.querySelectorAll('[data-peta]')) b.addEventListener('click', () => onPeta(b.dataset.peta));
}
