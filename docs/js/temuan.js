/**
 * Halaman Temuan: kesimpulan utama dengan peta kecil yang mengikuti temuan terpilih, serta tabel Metode di halaman Data.
 * Semua angka dihitung dari data yang sedang dimuat, tidak ada yang ditulis tangan.
 */

import { colorForValue, getMetricValue, totalBanjir } from './jakarta-map.js';
import { gambarPetaMini } from './peta-mini.js';
import { KOTA, median } from './layers.js';
import { renderIhprChartSvg } from './charts.js';
import { fmtInt, fmtNum, fmtPct, fmtRpM2 } from './ui.js';

const tanpaM2 = (v) => fmtRpM2(v).replace('/m²', '');
const jumlah = (arr) => arr.reduce((a, b) => a + b, 0);

/** @returns {Array<{id, judul, angka, isi, lapisan?, tab?, aksi, kunci?}>} */
export function susunTemuan({ kelurahan, transit, official, spatialAnalysis, market, benchmarks, model = null }) {
  const nj = (k) => k.resmi.nj[2];
  const kota = KOTA.map(([wid, nama]) => ({ nama, med: median(kelurahan.filter((k) => k.wilayah_id === wid).map(nj)) })).sort((a, b) => b.med - a.med);
  const [atas, bawah] = [kota[0], kota[kota.length - 1]];
  const hasil = [{
    id: 'tengah', lapisan: 'njop', aksi: 'Buka peta nilai tanah',
    judul: 'Tanah termahal mengumpul di tengah kota',
    angka: `${fmtNum(atas.med / bawah.med, 1)}×`,
    isi: `NJOP tengah di Jakarta ${atas.nama} ${tanpaM2(atas.med)} per m², sedangkan di Jakarta ${bawah.nama} ${tanpaM2(bawah.med)}. NJOP adalah nilai pajak, bukan harga jual.`,
  }];

  if (spatialAnalysis?.status === 'aktif' && spatialAnalysis.basis === 'njop') {
    const { HH, LL } = spatialAnalysis.lisaCounts;
    hasil.push({
      id: 'tetangga', lapisan: 'lisa', aksi: 'Buka peta pola spasial',
      judul: 'Nilai tanah mirip dengan sekitarnya',
      angka: fmtNum(spatialAnalysis.globalMoran.I, 2),
      isi: `Moran's I ${fmtNum(spatialAnalysis.globalMoran.I, 2)} dari skala paling tinggi sekitar 1. Ada ${HH} kelurahan bernilai tinggi yang dikelilingi nilai tinggi dan ${LL} kelurahan rendah yang dikelilingi nilai rendah.${model ? ` Menurut Spatial Durbin, kekuatan ikatan dengan tetangga ${fmtNum(model.rho, 2)}.` : ''}`,
    });
  }

  const jarak = (k) => transit[k.kode_kel]?.d;
  const dekat = kelurahan.filter((k) => jarak(k) <= 1);
  const jauh = kelurahan.filter((k) => jarak(k) > 2);
  const [mDekat, mJauh] = [median(dekat.map(nj)), median(jauh.map(nj))];
  hasil.push({
    id: 'stasiun', lapisan: 'transit', aksi: 'Buka peta transit',
    judul: 'Tanah di dekat stasiun bernilai lebih tinggi',
    angka: `${fmtNum(mDekat / mJauh, 1)}×`,
    isi: `NJOP tengah ${dekat.length} kelurahan yang berjarak paling jauh 1 km dari stasiun ${tanpaM2(mDekat)} per m². Pada ${jauh.length} kelurahan yang lebih dari 2 km, ${tanpaM2(mJauh)}. Letaknya di pusat kota juga ikut berperan, jadi ini belum tentu karena stasiunnya.`,
  });

  const banjir = kelurahan.map((k) => totalBanjir(k.resmi)).sort((a, b) => b - a);
  const sepuluh = Math.round(kelurahan.length / 10);
  const bagian = fmtPct((jumlah(banjir.slice(0, sepuluh)) / jumlah(banjir)) * 100, 0);
  hasil.push({
    id: 'banjir', lapisan: 'banjir', aksi: 'Buka peta banjir',
    judul: 'Banjir berulang di tempat yang sama',
    angka: bagian,
    isi: `${sepuluh} kelurahan, sepersepuluh dari semuanya, menyumbang ${bagian} dari ${fmtInt(jumlah(banjir))} kejadian yang tercatat dalam ${official.metadata.bulan_banjir.length} bulan data. ${fmtInt(banjir.filter((v) => !v).length)} kelurahan tidak punya catatan.`,
  });

  const naik = market.ringkasan_eksekutif.ihpr_jabodebek_yoy_pct;
  const inflasi = benchmarks.acuan_suku_bunga.inflasi_acuan.nilai_pct;
  hasil.push({
    id: 'pasar', tab: 'kalkulator', aksi: 'Hitung ROI properti',
    judul: naik < inflasi ? 'Harga rumah baru naik lebih lambat dari inflasi' : 'Harga rumah baru naik lebih cepat dari inflasi',
    angka: fmtPct(naik, 2, true),
    isi: `Kenaikan setahun di Jabodebek-Banten menurut survei Bank Indonesia, dibanding inflasi acuan ${fmtPct(inflasi, 1)} dan deposito ${fmtPct(benchmarks.acuan_suku_bunga.deposito_lps.nilai_bersih_pct, 1)} setelah pajak. Tanpa sewa, membeli lalu menunggu harga naik sulit mengalahkan deposito.`,
  });
  return hasil;
}

function gambarPeta(kanvas, c, lapisan) {
  const byKode = new Map(c.kelurahan.map((k) => [k.kode_kel, getMetricValue(k, c.lisa[k.kode_kel], lapisan, c.transit[k.kode_kel], null)]));
  const angka = [...byKode.values()].filter((v) => typeof v === 'number');
  const rentang = { minPos: Math.min(...angka), maxPos: Math.max(...angka), minNeg: 0 };
  gambarPetaMini(kanvas, c.geojson, (kode) => colorForValue(byKode.get(kode), rentang, lapisan));
}

let terpilih = 'tengah';

/** @param {object} c data dari state, ditambah geojson, lisa, onBuka(temuan) */
export function renderTemuan(host, c) {
  const temuan = susunTemuan(c);
  if (!temuan.some((t) => t.id === terpilih)) terpilih = temuan[0].id;
  host.innerHTML = `
    <div class="temuan-gambar"><canvas role="img"></canvas><div class="temuan-grafik svg-chart" hidden></div><p class="ket"></p></div>
    <div class="temuan-daftar">${temuan.map((t) => `<article class="temuan" data-temuan="${t.id}">
        <button type="button" class="temuan-kepala" aria-expanded="false" aria-controls="temuan-${t.id}"><strong>${t.angka}</strong><span>${t.judul}</span></button>
        <div class="temuan-isi" id="temuan-${t.id}" hidden><p>${t.isi}</p><button type="button" class="btn btn-ghost" data-buka="${t.id}">${t.aksi}</button></div>
      </article>`).join('')}
      <p class="ket temuan-batas"><strong>Yang belum bisa dijawab:</strong> ROI per kelurahan. Harga jual dan sewa per kelurahan belum tersedia terbuka, jadi dashboard ini tidak menebaknya. Kamu bisa memuat sampelmu sendiri di halaman Data.</p>
    </div>`;
  const kanvas = host.querySelector('canvas');
  const grafik = host.querySelector('.temuan-grafik');
  const ket = host.querySelector('.temuan-gambar .ket');

  const gambar = () => {
    const t = temuan.find((x) => x.id === terpilih);
    kanvas.hidden = !t.lapisan;
    grafik.hidden = Boolean(t.lapisan);
    if (t.lapisan) {
      gambarPeta(kanvas, c, t.lapisan);
      kanvas.setAttribute('aria-label', `Peta 261 kelurahan daratan: ${t.judul}`);
      ket.textContent = { njop: 'Makin kuat warnanya, makin tinggi NJOP per m².', lisa: 'Oranye: tinggi di antara yang tinggi. Biru: rendah di antara yang rendah.', transit: 'Makin kuat warnanya, makin dekat ke stasiun dan halte.', banjir: 'Makin kuat warnanya, makin sering tercatat banjir.' }[t.lapisan];
    } else {
      renderIhprChartSvg(grafik, c.market.seri_jabodebek_banten, new Map(c.market.seri_nasional.map((r) => [r.periode, r.total])));
      ket.textContent = 'Indeks harga rumah baru, 2018 = 100.';
    }
  };
  const pilih = (id) => {
    terpilih = id;
    for (const a of host.querySelectorAll('.temuan')) {
      const buka = a.dataset.temuan === id;
      a.classList.toggle('is-buka', buka);
      a.querySelector('.temuan-kepala').setAttribute('aria-expanded', String(buka));
      a.querySelector('.temuan-isi').hidden = !buka;
    }
    gambar();
  };
  for (const b of host.querySelectorAll('.temuan-kepala')) b.addEventListener('click', () => pilih(b.closest('.temuan').dataset.temuan));
  for (const b of host.querySelectorAll('[data-buka]')) b.addEventListener('click', () => c.onBuka(temuan.find((t) => t.id === b.dataset.buka)));
  pilih(terpilih);
  return gambar;
}

/** Tabel "dihitung dari apa, dan batasnya di mana". */
export function renderMetode(host, { official, transit }) {
  if (!host) return;
  const u = official.klaster.uji_k.find((x) => x.k === official.klaster.k);
  const baris = [
    ['Nilai tanah', 'Median NJOP bumi 2026 dari semua baris jalan dan blok di satu kelurahan.', 'Nilai pajak per zona, bukan harga pasar.'],
    ['Skor transit', `70% kedekatan ke stasiun rel dan 30% ke halte Transjakarta. Median Jakarta ${transit.metadata.median_skor}.`, 'Jarak garis lurus dari titik tengah kelurahan, bukan waktu tempuh.'],
    ['Skor fasilitas', '35% rumah sakit, 35% mal, 30% sekolah dan kampus di sekitarnya.', 'Bergantung pada kelengkapan OpenStreetMap.'],
    ['Banjir', `Jumlah kejadian pada ${official.metadata.bulan_banjir.length} bulan data Satu Data Jakarta.`, 'Tinggi air tidak dihitung. Oktober sampai Desember 2025 kosong.'],
    ['Klaster wilayah', `K-Means pada lima ukuran terstandar, ${official.klaster.k} klaster. Silhouette ${fmtNum(u.silhouette, 2)}.`, 'Batas antarklaster tidak tegas, jadi hanya ringkasan.'],
    ['Pola spasial', "Moran's I dan LISA pada log NJOP, tetangga Queen, 1.999 permutasi, koreksi FDR 5%.", 'Kemiripan bisa berasal dari cara zona NJOP ditetapkan.'],
    ['ROI', 'Arus kas tahunan memuat pajak DKI, biaya beli dan jual, KPR, dan sewa. Hasil riil memakai persamaan Fisher.', 'Semua mengikuti asumsi yang kamu isi.'],
    ['Rentang hasil', 'Monte Carlo 2.000 simulasi atas pertumbuhan harga, inflasi, dan kekosongan sewa.', 'Ketiganya diacak terpisah, padahal di dunia nyata bisa saling terkait.'],
  ];
  const uji = [
    ['Rumus ROI, KPR, dan pajak', 'Dicocokkan dengan rumus tertutup dan hitungan tangan.'],
    ['Statistik spasial', 'Diuji pada pola buatan yang jawabannya sudah diketahui.'],
    ['Data Bank Indonesia', 'Indeks dan persentase pada dua tabel dicocokkan, selisih paling besar 0,12 poin persen.'],
    ['Klaster', `Diulang dengan bootstrap (kestabilan ${fmtNum(u.stabilitas, 2)}) dan dibanding Ward (${fmtNum(u.ari_ward, 2)}, rendah).`],
  ];
  host.innerHTML = `
    <section class="kartu">
      <h2>Cara menghitung dan batasannya</h2>
      <div class="metode">${baris.map(([n, cara, batas]) => `<div><strong>${n}</strong><span>${cara}</span><span class="metode-batas">${batas}</span></div>`).join('')}</div>
    </section>
    <section class="kartu">
      <h2>Yang sudah diuji</h2>
      <div class="metode metode-uji">${uji.map(([n, isi]) => `<div><strong>${n}</strong><span>${isi}</span></div>`).join('')}</div>
      <h2>Cara membaca angkanya</h2>
      <p class="ket">P10, P50, dan P90 berarti 10%, 50%, dan 90% simulasi menghasilkan angka di bawahnya. Hasil riil sudah dikurangi inflasi.</p>
      <p class="ket">ρ (Spearman) dekat 1 atau −1 berarti dua ukuran naik turun bersama. Itu bukan bukti sebab akibat.</p>
      <p class="ket">Kode, data, dan pengujian ada di <a href="https://github.com/Muhamad-Fadhli-Alfarizi/jakarta-property-roi" target="_blank" rel="noopener noreferrer">repo GitHub</a>.</p>
    </section>`;
}
