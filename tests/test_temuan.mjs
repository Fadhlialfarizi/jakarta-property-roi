import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { susunTemuan } from '../docs/js/temuan.js';

const baca = (f) => JSON.parse(fs.readFileSync(new URL(`../docs/data/${f}`, import.meta.url)));
const official = baca('official_context_jakarta.json');
const kelurahan = baca('region_metrics.json').kelurahan.filter((k) => k.wilayah_id !== 'kep_seribu').map((k) => ({ ...k, resmi: official.kelurahan[k.kode_kel] }));
const dasar = { kelurahan, official, transit: baca('transit_accessibility.json').kelurahan, market: baca('market_summary.json'), benchmarks: baca('benchmarks.json') };
const spasial = { status: 'aktif', basis: 'njop', globalMoran: { I: 0.647 }, lisaCounts: { HH: 27, LL: 30, HL: 0, LH: 0 } };

test('temuan dihitung dari data, bukan teks tetap', () => {
  const t = Object.fromEntries(susunTemuan({ ...dasar, spatialAnalysis: spasial }).map((x) => [x.id, x]));
  assert.deepEqual(Object.keys(t), ['tengah', 'tetangga', 'stasiun', 'banjir', 'pasar']);
  assert.match(t.tengah.isi, /Pusat Rp 12,3 jt .*Timur Rp 4,6 jt/);
  assert.equal(t.banjir.angka, '61%');
  assert.equal(t.stasiun.angka, '1,9×');
  const setengah = kelurahan.map((k) => ({ ...k, resmi: { ...k.resmi, nj: k.resmi.nj.map((v) => (k.wilayah_id === 'jkt_pusat' ? v / 2 : v)) } }));
  assert.notEqual(susunTemuan({ ...dasar, kelurahan: setengah, spatialAnalysis: spasial })[0].angka, t.tengah.angka);
});

test('judul pasar mengikuti arah angka, dan temuan pola spasial hilang bila tidak dihitung dari NJOP', () => {
  const market = structuredClone(dasar.market);
  market.ringkasan_eksekutif.ihpr_jabodebek_yoy_pct = 5;
  const t = susunTemuan({ ...dasar, market, spatialAnalysis: { ...spasial, basis: 'harga' } });
  assert.match(t.at(-1).judul, /lebih cepat/);
  assert.ok(!t.some((x) => x.id === 'tetangga'));
});
