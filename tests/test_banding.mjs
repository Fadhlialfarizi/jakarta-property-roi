import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { bandingkan, ringkasBanding } from '../docs/js/banding.js';

const baca = (f) => JSON.parse(fs.readFileSync(new URL(`../docs/data/${f}.json`, import.meta.url))).kelurahan;
const [resmi, ling] = [baca('official_context_jakarta'), baca('lingkungan_jakarta')];
const konteks = { trMap: baca('transit_accessibility'), amMap: baca('amenities_jakarta'), swMap: baca('spatial_weights_jakarta') };
const semua = baca('region_metrics').filter((k) => k.wilayah_id !== 'kep_seribu').map((k) => ({ ...k, resmi: resmi[k.kode_kel], ling: ling[k.kode_kel] }));
const cari = (n) => semua.find((k) => k.nama_kel === n);

test('unggul mengikuti arah tiap ukuran dan tidak menilai NJOP', () => {
  const baris = Object.fromEntries(bandingkan(cari('Melawai'), cari('Kapuk Muara'), semua, konteks).map((r) => [r.kunci, r]));
  assert.ok(baris.scbd.a < baris.scbd.b && baris.scbd.unggul === 'a');
  assert.ok(baris.banjir.a < baris.banjir.b && baris.banjir.unggul === 'a');
  assert.equal(baris.njop.unggul, null);
  assert.ok(Object.values(baris).every((r) => r.posA >= 0 && r.posA <= 100 && r.posB >= 0 && r.posB <= 100));
});

test('membalik urutan hanya menukar sisi', () => {
  const [a, b] = [cari('Menteng'), cari('Cilandak Barat')];
  const maju = bandingkan(a, b, semua, konteks);
  const mundur = bandingkan(b, a, semua, konteks);
  const tukar = { a: 'b', b: 'a' };
  maju.forEach((r, i) => {
    assert.equal(r.a, mundur[i].b);
    assert.equal(tukar[r.unggul] ?? null, mundur[i].unggul);
  });
  assert.match(ringkasBanding(a, b, maju), /^NJOP Menteng [\d,]+ kali Cilandak Barat\./);
  assert.equal(bandingkan(a, a, semua, konteks).every((r) => r.unggul === null), true);
});
