/**
 * Efek tetangga: hasil Spatial Durbin Model dari data-pipeline/build_spatial_models.py.
 * Berisi riak satu kelurahan ke sekitarnya, blok di profil kelurahan, dan halaman Data > Efek tetangga.
 */

import { fmtNum, fmtPct } from './ui.js';

export const RIAK_NAIK = 10;
const RIAK_MIN = 0.02;
const persenDariLog = (v) => (Math.exp(v) - 1) * 100;

/**
 * Kalau nilai satu kelurahan naik `naik` persen karena sebab di dalamnya sendiri, seberapa jauh sekitarnya ikut naik.
 * Menghitung satu kolom (I - rho W)^-1 lewat deret pangkat, lalu diskalakan agar kelurahan asal naik tepat `naik` persen.
 * @returns {Map<string, { persen: number, lapis: number }>} tanpa kelurahan asal; lapis 1 berarti berbatasan langsung
 */
export function hitungRiak(asal, bobot, rho, naik = RIAK_NAIK) {
  const kode = Object.keys(bobot).filter((k) => bobot[k].tipe_bobot === 'queen');
  const idx = new Map(kode.map((k, i) => [k, i]));
  if (!idx.has(asal)) return new Map();
  const tetangga = kode.map((k) => bobot[k].tetangga.map(([t]) => idx.get(t)).filter((t) => t !== undefined));
  let v = new Float64Array(kode.length);
  v[idx.get(asal)] = 1;
  const total = Float64Array.from(v);
  for (let langkah = 0; langkah < 80; langkah += 1) {
    const w = new Float64Array(kode.length);
    tetangga.forEach((ts, i) => {
      for (const t of ts) w[i] += v[t];
      w[i] *= rho / (ts.length || 1);
      total[i] += w[i];
    });
    v = w;
  }
  const lapis = new Map([[idx.get(asal), 0]]);
  let tepi = [idx.get(asal)];
  while (tepi.length) {
    const lanjut = [];
    for (const i of tepi) for (const t of tetangga[i]) if (!lapis.has(t)) { lapis.set(t, lapis.get(i) + 1); lanjut.push(t); }
    tepi = lanjut;
  }
  const dasar = Math.log(1 + naik / 100) / total[idx.get(asal)];
  const hasil = new Map();
  kode.forEach((k, i) => {
    const persen = persenDariLog(total[i] * dasar);
    if (k !== asal && persen >= RIAK_MIN) hasil.set(k, { persen, lapis: lapis.get(i) });
  });
  return hasil;
}

const batangUrai = (label, nilai, ket) => {
  // Skala log supaya dua kali lipat dan setengahnya sama panjang
  const panjang = Math.min(50, (Math.abs(Math.log(1 + nilai / 100)) / Math.log(4)) * 50);
  return `<div class="urai"><span>${label}</span>
    <span class="urai-jalur"><i class="${nilai < 0 ? 'is-neg' : ''}" style="${nilai < 0 ? 'right' : 'left'}:50%;width:${panjang}%"></i></span>
    <strong>${fmtPct(nilai, 0, true)}</strong><small>${ket}</small></div>`;
};

/** Isi blok "Efek tetangga" pada profil kelurahan. */
export function efekProfilHtml(item, riak, allKelMap, aktif) {
  const m = item.mdl;
  const dekat = [...riak].sort((a, b) => b[1].persen - a[1].persen).slice(0, 4);
  return `<p class="ket">NJOP ${item.nama_kel} dibanding rata-rata Jakarta, diurai menurut model.</p>
    ${batangUrai('Ciri sendiri', m.ci, 'kepadatan, fasilitas, dan lainnya')}
    ${batangUrai('Tetangga', m.tg, 'nilai dan ciri sekitarnya')}
    ${batangUrai('Tidak terjelaskan', m.ss, 'di luar perkiraan model')}
    <p class="ket">Kalau nilai di sini naik ${RIAK_NAIK}%, menurut pola model sekitarnya ikut naik:</p>
    <div class="riak-daftar">${dekat.map(([k, r]) => `<button type="button" class="riak-kel" data-pick-kel="${k}"><span>${allKelMap.get(k).nama_kel}</span><strong>${fmtPct(r.persen, 1, true)}</strong></button>`).join('')}</div>
    ${aktif ? '' : '<button type="button" class="btn btn-ghost" data-aksi="riak">Lihat sebarannya di peta</button>'}
    <p class="ket">NJOP ditetapkan per zona, jadi ini pola nilai pajak, bukan ramalan harga.</p>`;
}

// ---------------------------------------------------------------- Halaman Data > Efek tetangga

const SUMBU = Math.log(2.4);
const posisi = (v) => 50 + (Math.max(-SUMBU, Math.min(SUMBU, v)) / SUMBU) * 50;

function selang([nilai, bawah, atas], cls, nama) {
  const jelas = bawah * atas > 0;
  const teks = `${nama}: ${fmtPct(persenDariLog(nilai), 0, true)}, rentang 95% ${fmtPct(persenDariLog(bawah), 0, true)} sampai ${fmtPct(persenDariLog(atas), 0, true)}${jelas ? '' : ', belum jelas'}`;
  return `<span class="selang ${cls}${jelas ? '' : ' is-samar'}" tabindex="0" role="img" aria-label="${teks}" data-teks="${teks}">
    <i style="left:${posisi(bawah)}%;width:${posisi(atas) - posisi(bawah)}%"></i><b style="left:${posisi(nilai)}%"></b></span>`;
}

const minus = (v, d) => fmtNum(v, d).replace('-', '−');

export function renderEfekTetangga(host, model) {
  if (!host) return;
  if (!model) {
    host.innerHTML = '<section class="kartu"><h2>Efek tetangga</h2><p class="ket">Hasil model tidak bisa dimuat. Muat ulang halaman untuk mencoba lagi.</p></section>';
    return;
  }
  const cari = (k) => model.banding.find((m) => m.kunci === k);
  const [sdm, biasa] = [cari('SDM'), cari('OLS')];
  const rho = model.bobot.map((b) => b.rho);
  const kuat = model.dampak.filter((f) => f.sekitar[1] * f.sekitar[2] > 0).map((f) => f.nama.toLowerCase());
  host.innerHTML = `
    <section class="kartu">
      <h2>Nilai tanah ikut tetangganya</h2>
      <p class="ket">Kalau rata-rata NJOP kelurahan yang berbatasan lebih tinggi 10%, NJOP kelurahan itu cenderung lebih tinggi sekitar <strong>${fmtPct(persenDariLog(model.rho * Math.log(1.1)), 1)}</strong>, setelah cirinya sendiri dan ciri sekitarnya diperhitungkan.</p>
      <div class="metric-grid-2">
        <div class="metric-cell"><span class="metric-label">Kekuatan ikatan (ρ)</span><span class="metric-val is-lamp">${fmtNum(model.rho, 2)}</span><span class="metric-delta">0 berarti tidak ada, galat baku ${fmtNum(model.rho_se, 2)}</span></div>
        <div class="metric-cell"><span class="metric-label">Tebakan wilayah baru</span><span class="metric-val">R² ${fmtNum(sdm.r2_blok, 2)}</span><span class="metric-delta">regresi biasa ${fmtNum(biasa.r2_blok, 2)}</span></div>
      </div>
      <h3>Hasilnya bertahan dengan cara lain menentukan tetangga</h3>
      <div class="tabel-gulir"><table class="compact-table"><thead><tr><th>Tetangga</th><th class="num">ρ</th><th class="num">Sisa pola</th></tr></thead>
        <tbody>${model.bobot.map((b) => `<tr><td>${b.nama}</td><td class="num">${fmtNum(b.rho, 2)}</td><td class="num">${minus(b.moran_sdm, 2)}</td></tr>`).join('')}</tbody></table></div>
      <p class="ket">ρ antara ${fmtNum(Math.min(...rho), 2)} dan ${fmtNum(Math.max(...rho), 2)}. Sisa pola adalah Moran's I pada galat model, makin dekat 0 makin bersih.</p>
      <button type="button" class="btn btn-lamp" data-aksi="peta-efek">Lihat di peta</button>
    </section>
    <section class="kartu">
      <h2>Yang ikut menentukan NJOP</h2>
      <p class="ket" id="efek-info">Selisih NJOP bila satu faktor lebih tinggi satu simpangan baku. Sorot titiknya untuk melihat angka.</p>
      <div class="efek-kunci"><span><b></b>Di kelurahan itu</span><span class="is-sekitar"><b></b>Di sekitarnya</span><span class="is-samar"><b></b>Belum jelas</span></div>
      <div class="efek-daftar">${model.dampak.map((f) => `<div class="efek-baris"><span>${f.nama}</span><span class="efek-jalur">${selang(f.langsung, 'is-dalam', 'Di kelurahan itu')}${selang(f.sekitar, 'is-sekitar', 'Di sekitarnya')}</span></div>`).join('')}
        <div class="efek-baris efek-sumbu"><span></span><span class="efek-jalur">${[-0.5, 0, 1].map((v) => `<em style="left:${posisi(Math.log(1 + v))}%">${fmtPct(v * 100, 0, true)}</em>`).join('')}</span></div></div>
      <p class="ket">Pengaruh dari sekitar yang jelas: ${kuat.join(' dan ')}. Garis adalah rentang 95%. Titik samar berarti rentangnya melewati nol.</p>
    </section>
    <section class="kartu">
      <h2>Model yang dibandingkan</h2>
      <p class="ket">R² wilayah baru: menebak blok kelurahan yang tidak ikut dilatih, rata-rata 10 kali.</p>
      <div class="tabel-gulir"><table class="compact-table"><thead><tr><th>Model</th><th class="num">R² acak</th><th class="num">R² wilayah baru</th><th class="num">AIC</th><th class="num">BIC</th><th class="num">Sisa pola</th></tr></thead>
        <tbody>${model.banding.map((m) => `<tr${m.kunci === 'SDM' ? ' class="is-pakai"' : ''}><td>${m.nama}</td><td class="num">${fmtNum(m.r2_acak, 2)}</td><td class="num">${fmtNum(m.r2_blok, 2)}</td><td class="num">${m.aic === null ? '–' : fmtNum(m.aic, 0)}</td><td class="num">${m.bic === null ? '–' : fmtNum(m.bic, 0)}</td><td class="num">${m.moran === null ? '–' : minus(m.moran, 2)}</td></tr>`).join('')}</tbody></table></div>
      <p class="ket">Spatial Durbin dipakai karena paling baik menebak wilayah baru, AIC-nya terkecil, dan uji rasio likelihood menolak dua versi sederhananya (p &lt; 0,001). BIC lebih memilih SEM karena menghukum jumlah parameter lebih berat.</p>
      <p class="ket">${model.metadata.keterbatasan}</p>
    </section>`;
  const info = host.querySelector('#efek-info');
  const asli = info.textContent;
  for (const s of host.querySelectorAll('[data-teks]')) {
    const nama = s.closest('.efek-baris').firstElementChild.textContent;
    for (const ev of ['pointerenter', 'focus']) s.addEventListener(ev, () => { info.textContent = `${nama}. ${s.dataset.teks}.`; });
    for (const ev of ['pointerleave', 'blur']) s.addEventListener(ev, () => { info.textContent = asli; });
  }
}
