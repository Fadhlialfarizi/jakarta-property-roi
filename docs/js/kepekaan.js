/**
 * Kepekaan ROI: satu asumsi digeser turun dan naik, yang lain tetap.
 * Menjawab "asumsi mana yang paling mengubah hasil", supaya pengguna tahu angka mana yang perlu dicek lebih dulu.
 */

import { calculatePropertyRoi } from './roi-engine.js';
import { fmtNum, fmtPct } from './ui.js';

const jepit = (v, a, b) => Math.min(b, Math.max(a, v));
const poin = (d) => `±${fmtNum(d, Number.isInteger(d) ? 0 : 1)} poin`;

/** Geser tiap asumsi. `berlaku` menyembunyikan asumsi yang tidak dipakai pada isian itu. */
const ASUMSI = [
  { kunci: 'pertumbuhanHargaPct', nama: 'Kenaikan harga', geser: 2, geserTeks: poin(2), min: -20, maks: 30 },
  { kunci: 'hargaBeli', nama: 'Harga beli', persen: 10, geserTeks: '±10%' },
  { kunci: 'sewaBulanan', nama: 'Sewa', persen: 20, geserTeks: '±20%', berlaku: (i) => i.sewaBulanan > 0 },
  { kunci: 'vacancyPct', nama: 'Kekosongan sewa', geser: 10, geserTeks: poin(10), min: 0, maks: 100, berlaku: (i) => i.sewaBulanan > 0 },
  { kunci: 'bungaKprPct', nama: 'Bunga KPR', geser: 2, geserTeks: poin(2), min: 0, maks: 40, berlaku: (i) => i.pakaiKpr && i.dpPct < 100 },
  { kunci: 'dpPct', nama: 'Uang muka', geser: 10, geserTeks: poin(10), min: 0, maks: 100, berlaku: (i) => i.pakaiKpr },
  { kunci: 'periodeTahun', nama: 'Lama dimiliki', geser: 3, geserTeks: '±3 tahun', min: 1, maks: 30 },
  { kunci: 'inflasiPct', nama: 'Inflasi', geser: 1, geserTeks: poin(1), min: 0, maks: 30 },
  { kunci: 'iplBulanan', nama: 'IPL', persen: 25, geserTeks: '±25%', berlaku: (i) => i.iplBulanan > 0 },
];

/**
 * @returns {{ dasar: number, baris: Array<{kunci, nama, geserTeks, rendah, tinggi, ayunan}> }}
 *   rendah dan tinggi adalah ROI riil tahunan saat asumsinya diturunkan dan dinaikkan, urut dari yang paling berpengaruh
 */
export function hitungKepekaan(inputs, taxCfg) {
  const roi = (ubah) => calculatePropertyRoi({ ...inputs, ...ubah }, taxCfg).roiRiilTahunanPct;
  const dasar = roi({});
  const baris = ASUMSI.filter((a) => !a.berlaku || a.berlaku(inputs)).map((a) => {
    const v = Number(inputs[a.kunci]);
    const d = a.persen ? (v * a.persen) / 100 : a.geser;
    const [bawah, atas] = [v - d, v + d].map((x) => jepit(x, a.min ?? 0, a.maks ?? Infinity));
    const [rendah, tinggi] = [roi({ [a.kunci]: bawah }), roi({ [a.kunci]: atas })];
    return { kunci: a.kunci, nama: a.nama, geserTeks: a.geserTeks, rendah, tinggi, ayunan: Math.abs(tinggi - rendah) };
  }).filter((b) => Number.isFinite(b.rendah) && Number.isFinite(b.tinggi) && b.ayunan >= 0.05);
  return { dasar, baris: baris.sort((a, b) => b.ayunan - a.ayunan) };
}

export function renderKepekaan(host, { dasar, baris }) {
  if (!Number.isFinite(dasar) || !baris.length) {
    host.innerHTML = '<p class="ket">Kepekaan belum bisa dihitung dari isian ini.</p>';
    return;
  }
  const semua = baris.flatMap((b) => [b.rendah, b.tinggi]).concat(dasar);
  const [a, z] = [Math.min(...semua), Math.max(...semua)];
  const x = (v) => ((v - a) / (z - a || 1)) * 100;
  const batang = (v, cls, teks) => `<i class="${cls}" style="left:${Math.min(x(v), x(dasar))}%;width:${Math.abs(x(v) - x(dasar))}%" title="${teks}: ${fmtPct(v, 1, true)}"></i>`;
  host.innerHTML = `<p class="ket"><strong>${baris[0].nama}</strong> paling mengubah hasil${baris[1] ? `, disusul ${baris[1].nama.toLowerCase().replace('kpr', 'KPR').replace('ipl', 'IPL')}` : ''}. Garis tengah adalah hasil dari isianmu, ${fmtPct(dasar, 1, true)} per tahun setelah inflasi.</p>
    <div class="peka-kunci"><span><i></i>Asumsi diturunkan</span><span><i class="is-naik"></i>Asumsi dinaikkan</span></div>
    <div class="peka" style="--dasar:${x(dasar)}%">${baris.map((b) => `<div class="peka-baris"><span>${b.nama}<small>${b.geserTeks}</small></span>
      <span class="peka-jalur">${batang(b.rendah, 'is-turun', 'Diturunkan')}${batang(b.tinggi, 'is-naik', 'Dinaikkan')}</span>
      <span class="peka-nilai">${fmtPct(Math.min(b.rendah, b.tinggi), 1, true)} sampai ${fmtPct(Math.max(b.rendah, b.tinggi), 1, true)}</span></div>`).join('')}</div>
    <p class="ket">Satu asumsi diubah, yang lain tetap. Besar perubahannya dipilih sebagai contoh, bukan perkiraan peluang.</p>`;
}
