import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { hitungKepekaan } from '../docs/js/kepekaan.js';
import { calculatePropertyRoi } from '../docs/js/roi-engine.js';

const pajak = JSON.parse(fs.readFileSync(new URL('../docs/config/tax.json', import.meta.url)));
const isian = {
  wilayah: 'jkt_pusat', hargaBeli: 1.5e9, jenisProperti: 'rumah', luasM2: 90, statusPerolehan: 'pertama', rasioNjopPct: 70,
  pakaiKpr: true, dpPct: 20, bungaKprPct: 7.47, tenorKprTahun: 15, tahunFixedKpr: 0, bungaFloatingPct: null,
  sewaBulanan: 5e6, vacancyPct: 10, iplBulanan: 5e5, periodeTahun: 10, pertumbuhanHargaPct: 1.29, inflasiPct: 2.5, komisiJualPct: 2.5,
};

test('hasil dasar sama dengan mesin ROI dan urut dari ayunan terbesar', () => {
  const k = hitungKepekaan(isian, pajak);
  assert.equal(k.dasar, calculatePropertyRoi(isian, pajak).roiRiilTahunanPct);
  assert.ok(k.baris.length >= 6);
  k.baris.forEach((b, i) => assert.ok(i === 0 || b.ayunan <= k.baris[i - 1].ayunan));
});

test('arah pengaruh masuk akal', () => {
  const b = Object.fromEntries(hitungKepekaan(isian, pajak).baris.map((x) => [x.kunci, x]));
  assert.ok(b.pertumbuhanHargaPct.tinggi > b.pertumbuhanHargaPct.rendah);
  assert.ok(b.sewaBulanan.tinggi > b.sewaBulanan.rendah);
  assert.ok(b.bungaKprPct.tinggi < b.bungaKprPct.rendah);
  assert.ok(b.vacancyPct.tinggi < b.vacancyPct.rendah);
});

test('asumsi yang tidak dipakai tidak ikut tampil', () => {
  const kunci = hitungKepekaan({ ...isian, pakaiKpr: false, dpPct: 100, sewaBulanan: 0 }, pajak).baris.map((x) => x.kunci);
  assert.ok(!kunci.some((x) => ['sewaBulanan', 'vacancyPct', 'bungaKprPct', 'dpPct'].includes(x)));
  assert.ok(kunci.includes('pertumbuhanHargaPct'));
});
