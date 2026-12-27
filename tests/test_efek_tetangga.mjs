import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { hitungRiak } from '../docs/js/efek-tetangga.js';

const baca = (f) => JSON.parse(fs.readFileSync(new URL(`../docs/data/${f}`, import.meta.url)));
const model = baca('spatial_models_jakarta.json');
const bobot = baca('spatial_weights_jakarta.json').kelurahan;
const resmi = baca('official_context_jakarta.json').kelurahan;

test('hitungRiak cocok dengan invers (I - rho W) pada rantai tiga wilayah', () => {
  const w = Object.fromEntries([['a', ['b']], ['b', ['a', 'c']], ['c', ['b']]].map(([k, t]) => [k, { tipe_bobot: 'queen', tetangga: t.map((x) => [x, 1, 'q']) }]));
  // rho 0,5: kolom pertama invers sebanding dengan 7/6, 1/3 * 1, 1/6
  const r = hitungRiak('a', w, 0.5, 10);
  const log = (k) => Math.log(1 + r.get(k).persen / 100) / Math.log(1.1);
  assert.ok(Math.abs(log('b') - 2 / 7) < 1e-9);
  assert.ok(Math.abs(log('c') - 1 / 7) < 1e-9);
  assert.deepEqual([r.get('b').lapis, r.get('c').lapis, r.has('a')], [1, 2, false]);
});

test('riak mengecil di lapis yang lebih jauh dan tidak melewati laut', () => {
  const r = [...hitungRiak('31.74.07.1002', bobot, model.rho)];
  const rata = (l) => { const p = r.filter(([, x]) => x.lapis === l).map(([, x]) => x.persen); return p.reduce((a, b) => a + b, 0) / p.length; };
  assert.ok(rata(1) > rata(2) && rata(2) > rata(3));
  assert.ok(r.every(([k, x]) => !k.startsWith('31.01') && x.persen < 10));
  assert.equal(hitungRiak('31.01.01.1001', bobot, model.rho).size, 0);
});

test('uraian model menjumlah kembali ke NJOP tiap kelurahan', () => {
  const kode = Object.keys(model.kelurahan);
  assert.equal(kode.length, 261);
  const f = (p) => 1 + p / 100;
  for (const k of kode) {
    const m = model.kelurahan[k];
    const hasil = model.rata_njop * f(m.ci) * f(m.tg) * f(m.ss);
    assert.ok(Math.abs(hasil / resmi[k].nj[2] - 1) < 0.01, `${k}: ${hasil} lawan ${resmi[k].nj[2]}`);
  }
});

test('model yang dipakai memang paling baik menurut aturan yang ditulis', () => {
  const m = Object.fromEntries(model.banding.map((x) => [x.kunci, x]));
  assert.equal(model.banding.reduce((a, b) => (b.r2_blok > a.r2_blok ? b : a)).kunci, 'SDM');
  assert.ok(m.SDM.aic < m.SAR.aic && m.SDM.aic < m.SEM.aic && m.SEM.aic < m.OLS.aic);
  assert.ok(model.uji.sdm_lawan_sar.p < 0.001 && model.uji.sdm_lawan_sem.p < 0.001);
  assert.ok(m.OLS.moran > 0.3 && Math.abs(m.SDM.moran) < 0.05);
});
