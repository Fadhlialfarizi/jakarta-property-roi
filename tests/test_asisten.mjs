import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createAsistenSession, answerQuestion } from '../docs/js/asisten-engine.js';
import { calculatePropertyRoi } from '../docs/js/roi-engine.js';
import { totalBanjir } from '../docs/js/jakarta-map.js';

const loadJson = (rel) => JSON.parse(fs.readFileSync(new URL(`../docs/${rel}`, import.meta.url), 'utf8'));

function buildRealContext() {
  const official = loadJson('data/official_context_jakarta.json');
  const lingkungan = loadJson('data/lingkungan_jakarta.json');
  const regionMetrics = loadJson('data/region_metrics.json');
  const kelurahan = regionMetrics.kelurahan.map((k) => ({
    ...k,
    resmi: official.kelurahan[k.kode_kel] || null,
    ling: lingkungan.kelurahan[k.kode_kel] || null,
  }));
  const allKelMap = new Map(kelurahan.map((k) => [k.kode_kel, k]));
  return {
    kelurahan,
    allKelMap,
    official,
    transitAccess: loadJson('data/transit_accessibility.json'),
    amenities: loadJson('data/amenities_jakarta.json'),
    spatialWeights: loadJson('data/spatial_weights_jakarta.json'),
    spatialAnalysis: { status: 'aktif', basis: 'NJOP 2026', moranI: 0.647, pValue: 0.001, lisaByKode: {} },
    market: loadJson('data/market_summary.json'),
    benchmarks: loadJson('data/benchmarks.json'),
    taxCfg: loadJson('config/tax.json'),
    selectedKodeKel: null,
    lastCalc: null,
  };
}

const ctx = buildRealContext();

test('profil kelurahan mengembalikan NJOP & banjir nyata sesuai official_context', () => {
  const menteng = ctx.kelurahan.find((k) => k.nama_kel === 'Menteng');
  const res = answerQuestion('Bagaimana NJOP dan banjir di Menteng?', ctx);
  assert.equal(res.intent, 'profil_kelurahan');
  assert.equal(res.title, 'Menteng');
  const expectedNj = (menteng.resmi.nj[2] / 1e6).toFixed(1).replace('.', ',');
  assert.ok(res.kpis.some((k) => k.value.includes(expectedNj)), `Expected NJOP ${expectedNj} in KPIs`);
  assert.ok(res.disclaimer?.includes('bukan harga pasar'));
  assert.ok(res.actions.some((a) => a.type === 'select_kel' && a.payload.kode === menteng.kode_kel));
});

test('perbandingan dua kelurahan memakai data nyata & menghasilkan aksi open_banding', () => {
  const res = answerQuestion('Bandingkan Melawai vs Tebet Barat', ctx);
  assert.equal(res.intent, 'banding_kelurahan');
  assert.equal(res.title, 'Melawai vs Tebet Barat');
  assert.ok(res.table && res.table.rows.length >= 5);
  assert.ok(res.actions.some((a) => a.type === 'open_banding'));
});

test('simulasi ROI bahasa natural konsisten dengan calculatePropertyRoi & punya disclaimer', () => {
  const session = createAsistenSession();
  const res = session.ask('Hitung ROI rumah 2M di Menteng DP 20% tenor 15 tahun', ctx);
  assert.equal(res.intent, 'simulasi_roi');
  assert.ok(res.disclaimer?.includes('bukan nasihat keuangan'));
  const fillAct = res.actions.find((a) => a.type === 'fill_calc');
  assert.ok(fillAct, 'Expected fill_calc action');
  assert.equal(fillAct.payload.hargaBeli, 2_000_000_000);
  assert.equal(fillAct.payload.dpPct, 20);
  assert.equal(fillAct.payload.tenorKprTahun, 15);
  const direct = calculatePropertyRoi(fillAct.payload, ctx.taxCfg);
  const irrKpi = res.kpis.find((k) => k.label === 'IRR/thn');
  assert.ok(irrKpi && irrKpi.value.includes(Math.abs(direct.irrTahunanPct).toFixed(1).replace('.', ',')));

  // Follow-up mempertahankan harga & kelurahan, hanya mengubah DP
  const follow = session.ask('Kalau DP 30%?', ctx);
  assert.equal(follow.intent, 'simulasi_roi');
  const followFill = follow.actions.find((a) => a.type === 'fill_calc');
  assert.equal(followFill.payload.hargaBeli, 2_000_000_000);
  assert.equal(followFill.payload.dpPct, 30);
});

test('filter MRT + NJOP + minim banjir mengembalikan hanya kelurahan yang memenuhi syarat', () => {
  const res = answerQuestion('Kelurahan dekat MRT NJOP di bawah 10 jt minim banjir', ctx);
  assert.equal(res.intent, 'cari_filter');
  assert.ok(res.actions.some((a) => a.type === 'apply_screener'));
  const rows = res.table?.rows || [];
  for (const r of rows) {
    const namaKel = r[0].split(' (')[0];
    const k = ctx.kelurahan.find((x) => x.nama_kel === namaKel);
    assert.ok(k, `Kelurahan ${namaKel} must exist`);
    assert.ok(ctx.transitAccess.kelurahan[k.kode_kel].d_mrt <= 1.0);
    assert.ok(k.resmi.nj[2] <= 10e6);
    assert.ok(totalBanjir(k.resmi) <= 1);
  }
});

test('penjelasan kalkulator memakai lastCalc aktif', () => {
  const session = createAsistenSession();
  const sim = session.ask('Hitung ROI rumah 1,5M di Tebet Barat sewa 6 jt/bln', ctx);
  const exp = session.ask('Jelaskan hasil kalkulator', { ...ctx, lastCalc: sim.nextMemory.lastCalcResult });
  assert.equal(exp.intent, 'jelas_kalkulator');
  assert.ok(exp.bullets.some((b) => b.includes('sensitivitas') || b.includes('Penggerak')));
});

test('pertanyaan pajak, pasar BI, dan glosarium dijawab akurat dari data repo', () => {
  const taxRes = answerQuestion('Berapa tarif BPHTB dan PPh penjual?', ctx);
  assert.equal(taxRes.intent, 'pasar_pembanding');
  assert.ok(taxRes.table.rows.some((r) => r[0].includes('BPHTB') && r[1].includes('5')));

  const mktRes = answerQuestion('Bagaimana kondisi pasar properti Jakarta?', ctx);
  assert.equal(mktRes.intent, 'pasar_pembanding');
  const yoyStr = ctx.market.ringkasan_eksekutif.ihpr_jabodebek_yoy_pct.toFixed(2).replace('.', ',');
  assert.ok(mktRes.kpis.some((k) => k.value.includes(yoyStr)));

  const gloRes = answerQuestion('Apa itu IRR?', ctx);
  assert.equal(gloRes.intent, 'glosarium');
  assert.ok(gloRes.title.includes('IRR'));
});

test('pertanyaan tidak dikenal tidak mengarang angka', () => {
  const res = answerQuestion('Berapa harga rumah di Planet Mars?', ctx);
  assert.equal(res.intent, 'tidak_dikenal');
  assert.ok(!res.kpis);
  assert.ok(res.followUps.length >= 2);
});
