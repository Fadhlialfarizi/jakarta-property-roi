/**
 * Mesin Asisten ROI Lokal (Pure ES Module, tanpa dependensi DOM).
 * Identik di browser & Node.js unit test (`node --test tests/test_asisten.mjs`).
 *
 * Seluruh angka diambil langsung dari data lokal repo (`region_metrics`, `official_context`,
 * `transit_accessibility`, `amenities`, `spatial_weights`, `market_summary`, `benchmarks`,
 * `config/tax.json`) dan mesin perhitungan resmi dashboard (`roi-engine.js`, `monte-carlo.js`,
 * `banding.js`, `kepekaan.js`). Tidak ada angka karangan.
 */

import {
  calculatePropertyRoi,
  compareAlternativeAssets,
  solveDecisionTargets,
  evaluateInvestmentMetrics,
} from './roi-engine.js';
import { runMonteCarloSimulation } from './monte-carlo.js';
import { bandingkan, ringkasBanding } from './banding.js';
import { hitungKepekaan } from './kepekaan.js';
import { totalBanjir } from './jakarta-map.js';
import { LISA_NAMA, median } from './layers.js';

// ---------- Formatter angka lokal id-ID (tanpa ketergantungan DOM) ----------
function fmtNum(val, digits = 1) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  return Number(val).toLocaleString('id-ID', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function fmtInt(val) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  return Math.round(Number(val)).toLocaleString('id-ID');
}

function fmtPct(val, digits = 1, withSign = false) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  const n = Number(val);
  const sign = withSign && n > 0 ? '+' : n < 0 ? '−' : '';
  return `${sign}${fmtNum(Math.abs(n), digits)}%`;
}

function fmtRpM2(val) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  const n = Number(val);
  if (n >= 1e6) return `Rp ${fmtNum(n / 1e6, 1)} jt/m²`;
  return `Rp ${fmtInt(n)}/m²`;
}

function fmtRpShort(val) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  const sign = val < 0 ? '−' : '';
  const av = Math.abs(Number(val));
  if (av >= 1e9) return `${sign}Rp ${fmtNum(av / 1e9, 2)} M`;
  if (av >= 1e6) return `${sign}Rp ${fmtNum(av / 1e6, 1)} jt`;
  return `${sign}Rp ${fmtInt(av)}`;
}

const DISCLAIMER_ROI = 'Estimasi berdasarkan asumsi, bukan nasihat keuangan.';
const DISCLAIMER_NJOP = 'NJOP adalah nilai tanah untuk pajak (bukan harga pasar).';

// ---------- Normalisasi & Parser Entitas ----------
function norm(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9.,%/+\-\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseLocaleFloat(raw) {
  let s = String(raw || '').trim().replace(/\s+/g, '');
  if (!s) return NaN;
  if (s.includes(',') && s.includes('.')) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (s.includes(',')) {
    s = s.replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const r = Math.PI / 180;
  const p1 = lat1 * r;
  const p2 = lat2 * r;
  const dp = (lat2 - lat1) * r;
  const dl = (lng2 - lng1) * r;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(a)));
}

const KOTA_ALIASES = [
  ['jkt_pusat', ['jakarta pusat', 'jakpus', 'central jakarta']],
  ['jkt_utara', ['jakarta utara', 'jakut', 'north jakarta']],
  ['jkt_barat', ['jakarta barat', 'jakbar', 'west jakarta']],
  ['jkt_selatan', ['jakarta selatan', 'jaksel', 'south jakarta']],
  ['jkt_timur', ['jakarta timur', 'jaktim', 'east jakarta']],
  ['kep_seribu', ['kepulauan seribu', 'kep seribu', 'kep. seribu', 'thousand islands']],
];

/** Alias kawasan populer -> kelurahan terdekat/utama yang ada di data DKI Jakarta. */
const KEL_ALIASES = [
  { alias: 'scbd', target: 'senayan', note: 'Kawasan SCBD berada di Kelurahan Senayan' },
  { alias: 'kemang', target: 'bangka', note: 'Kawasan Kemang berada di sekitar Kelurahan Bangka & Pela Mampang' },
  { alias: 'pik', target: 'kamal muara', note: 'Kawasan PIK berada di sekitar Kelurahan Kamal Muara & Kapuk Muara' },
  { alias: 'blok m', target: 'melawai', note: 'Kawasan Blok M berada di Kelurahan Melawai' },
  { alias: 'sudirman', target: 'karet semanggi', note: 'Koridor Sudirman diwakili Kelurahan Karet Semanggi' },
  { alias: 'mega kuningan', target: 'kuningan timur', note: 'Mega Kuningan berada di Kelurahan Kuningan Timur' },
  { alias: 'bundaran hi', target: 'gondangdia', note: 'Bundaran HI berada di sekitar Kelurahan Gondangdia & Menteng' },
  { alias: 'dukuh atas', target: 'setia budi', note: 'Dukuh Atas berada di sekitar Kelurahan Setia Budi' },
];

function matchKota(qNorm) {
  for (const [id, names] of KOTA_ALIASES) {
    for (const nm of names) {
      if (new RegExp(`\\b${nm.replace(/\./g, '\\.')}\\b`).test(qNorm)) return id;
    }
  }
  return '';
}

function kotaLabel(id) {
  const map = {
    jkt_pusat: 'Jakarta Pusat',
    jkt_utara: 'Jakarta Utara',
    jkt_barat: 'Jakarta Barat',
    jkt_selatan: 'Jakarta Selatan',
    jkt_timur: 'Jakarta Timur',
    kep_seribu: 'Kepulauan Seribu',
  };
  return map[id] || id;
}

/**
 * Cari seluruh penyebutan kelurahan (diurutkan berdasarkan posisi kemunculan di kalimat).
 * Prioritas nama lengkap/panjang lebih dulu agar "Tebet Barat" tidak terpotong menjadi "Tebet".
 */
function extractKelurahanMentions(qRaw, kelList) {
  const q = ` ${norm(qRaw)} `;
  const found = [];
  const usedSpans = [];

  const overlaps = (start, end) => usedSpans.some(([s, e]) => start < e && end > s);
  const record = (item, start, end, aliasNote = null) => {
    if (overlaps(start, end)) return;
    if (found.some((f) => f.item.kode_kel === item.kode_kel)) return;
    usedSpans.push([start, end]);
    found.push({ item, start, end, aliasNote });
  };

  // Urutkan nama terpanjang terlebih dahulu
  const sorted = kelList
    .map((k) => ({ item: k, name: norm(k.nama_kel) }))
    .sort((a, b) => b.name.length - a.name.length);

  for (const entry of sorted) {
    if (!entry.name || entry.name.length < 3) continue;
    const escName = entry.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?<=\\s)${escName}(?=\\s)`, 'g');
    let m;
    while ((m = re.exec(q)) !== null) {
      record(entry.item, m.index, m.index + m[0].length, null);
      break;
    }
  }

  // Alias populer jika belum cocok pada rentang itu
  for (const a of KEL_ALIASES) {
    const escAlias = a.alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?<=\\s)${escAlias}(?=\\s)`, 'g');
    const m = re.exec(q);
    if (!m) continue;
    const target = kelList.find((k) => norm(k.nama_kel) === a.target);
    if (target) record(target, m.index, m.index + m[0].length, a.note);
  }

  // Fallback nama kecamatan bila user menulis e.g. "Tebet" atau "Kebayoran Baru"
  if (found.length < 2) {
    const kecSeen = new Set();
    const byKec = kelList
      .map((k) => ({ item: k, kec: norm(k.nama_kec) }))
      .filter((x) => {
        if (!x.kec || x.kec.length < 4 || kecSeen.has(x.kec)) return false;
        kecSeen.add(x.kec);
        return true;
      })
      .sort((a, b) => b.kec.length - a.kec.length);

    for (const entry of byKec) {
      const escKec = entry.kec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(?<=\\s)${escKec}(?=\\s)`, 'g');
      const m = re.exec(q);
      if (!m) continue;
      if (overlaps(m.index, m.index + m[0].length)) continue;
      // Ambil kelurahan pertama di kecamatan itu yang punya NJOP tertinggi sebagai wakil
      const inKec = kelList.filter((k) => norm(k.nama_kec) === entry.kec && k.wilayah_id !== 'kep_seribu');
      inKec.sort((a, b) => (b.resmi?.nj?.[2] || 0) - (a.resmi?.nj?.[2] || 0));
      if (inKec[0]) {
        record(inKec[0], m.index, m.index + m[0].length, `Mewakili Kec. ${inKec[0].nama_kec} (NJOP tertinggi: ${inKec[0].nama_kel})`);
      }
    }
  }

  return found.sort((a, b) => a.start - b.start);
}

function matchStation(qRaw, stations = []) {
  const q = norm(qRaw);
  if (!stations.length) return null;
  const wantsStation = /\b(stasiun|station|mrt|lrt|krl|radius)\b/.test(q);
  const sorted = stations.slice().sort((a, b) => b.n.length - a.n.length);
  for (const st of sorted) {
    const nm = norm(st.n);
    if (nm.length < 3) continue;
    const re = new RegExp(`\\b${nm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`);
    if (re.test(q) && (wantsStation || q.includes(`stasiun ${nm}`) || nm.length >= 6)) {
      return st;
    }
  }
  return null;
}

/** Parsing nilai uang rupiah dari teks natural (mis. "2M", "1,5 miliar", "850 jt", "Rp 1.500.000.000"). */
function parseMoneyIdr(text) {
  const s = String(text || '').toLowerCase();
  // Format lengkap >= 7 digit dengan titik ribuan atau angka polos besar
  const full = s.match(/(?:rp\.?\s*)?(\d{1,3}(?:\.\d{3}){2,})\b/);
  if (full) {
    const v = parseLocaleFloat(full[1]);
    if (Number.isFinite(v) && v > 0) return v;
  }
  const m = s.match(/(?:rp\.?\s*)?(\d+(?:[.,]\d+)?)\s*(miliar|milyar|billion|m|b|jt|juta|million|rb|ribu)\b/i);
  if (!m) return null;
  const num = parseLocaleFloat(m[1]);
  if (!Number.isFinite(num) || num <= 0) return null;
  const unit = m[2].toLowerCase();
  if (['miliar', 'milyar', 'billion', 'm', 'b'].includes(unit)) return num * 1e9;
  if (['jt', 'juta', 'million'].includes(unit)) return num * 1e6;
  if (['rb', 'ribu'].includes(unit)) return num * 1e3;
  return null;
}

/** Ekstrak parameter ROI (harga, sewa, DP, tenor, bunga, periode, luas, jenis, skema, growth, inflasi). */
function extractRoiParams(qRaw) {
  const raw = String(qRaw || '');
  const q = raw.toLowerCase();
  const out = {};

  // Sewa bulanan/tahunan (ambil lebih dulu agar angkanya tidak tertukar dengan harga beli)
  let remaining = q;
  const rentMatch = q.match(
    /\b(?:sewa|rent|disewakan|kontrak(?:an)?)\s+(?:sebesar\s+|rp\.?\s*)?(\d+(?:[.,]\d+)?(?:\.\d{3})*)\s*(miliar|milyar|m|b|jt|juta|rb|ribu)?\s*(?:\/|\s*per\s*)?(bln|bulan|month|mo|thn|tahun|yr|year)?\b/i
  );
  if (rentMatch) {
    const rawNum = parseLocaleFloat(rentMatch[1]);
    const unit = (rentMatch[2] || '').toLowerCase();
    const per = (rentMatch[3] || 'bln').toLowerCase();
    let mult = 1;
    if (['miliar', 'milyar', 'm', 'b'].includes(unit)) mult = 1e9;
    else if (['jt', 'juta'].includes(unit)) mult = 1e6;
    else if (['rb', 'ribu'].includes(unit)) mult = 1e3;
    else if (rawNum < 500) mult = 1e6;
    const totalRent = rawNum * mult;
    if (Number.isFinite(totalRent) && totalRent > 0) {
      out.sewaBulanan = ['thn', 'tahun', 'yr', 'year'].includes(per) ? totalRent / 12 : totalRent;
    }
    remaining = remaining.replace(rentMatch[0], ' ');
  }

  // Buang klausa batas NJOP agar "NJOP di bawah 10 jt" tidak dianggap harga beli
  remaining = remaining.replace(/\bnjop\s*(?:di\s*bawah|under|<|<=|maks(?:imal)?|di\s*atas|over|>|>=)?\s*(?:rp\.?\s*)?\d+(?:[.,]\d+)?\s*(?:jt|juta|miliar|m)?/gi, ' ');

  // Harga beli
  const explicitPrice = remaining.match(/\b(?:harga|price|beli|rumah|apartemen|apt|tanah|properti|property)\s+(?:seharga\s+|senilai\s+|di\s+)?(?:rp\.?\s*)?(\d+(?:[.,]\d+)?(?:\.\d{3})*)\s*(miliar|milyar|billion|m|b|jt|juta|million)?\b/i);
  if (explicitPrice) {
    const candidate = parseMoneyIdr(explicitPrice[0].replace(/^[^\d]+/, ''));
    if (candidate && candidate >= 50e6) out.hargaBeli = candidate;
  }
  if (!out.hargaBeli) {
    const anyPrice = parseMoneyIdr(remaining);
    if (anyPrice && anyPrice >= 50e6) out.hargaBeli = anyPrice;
  }

  const dpMatch = q.match(/\bdp\s*(\d+(?:[.,]\d+)?)\s*%?/i);
  if (dpMatch) {
    const v = parseLocaleFloat(dpMatch[1]);
    if (Number.isFinite(v) && v >= 0 && v <= 100) {
      out.dpPct = v;
      out.pakaiKpr = v < 100;
    }
  }

  if (/\b(tunai|cash|lunas|tanpa kpr)\b/.test(q)) {
    out.pakaiKpr = false;
  } else if (/\bkpr|cicilan|mortgage\b/.test(q) && out.pakaiKpr === undefined) {
    out.pakaiKpr = true;
  }

  const tenorMatch = q.match(/\btenor\s*(\d+)\s*(?:thn|tahun|yr|year)?\b/i);
  if (tenorMatch) {
    const v = Number(tenorMatch[1]);
    if (v >= 1 && v <= 35) out.tenorKprTahun = v;
  }

  const periodMatch = q.match(/\b(?:selama|periode|tahan|hold(?:ing)?|jual\s+dalam|horizon)\s*(\d+)\s*(?:thn|tahun|yr|year)\b/i)
    || (!tenorMatch ? q.match(/\b(\d+)\s*(?:thn|tahun|yr|year)\b/i) : null);
  if (periodMatch) {
    const v = Number(periodMatch[1]);
    if (v >= 1 && v <= 30) out.periodeTahun = v;
  }

  const bungaMatch = q.match(/\b(?:bunga|rate|interest)(?:\s+kpr)?\s*(\d+(?:[.,]\d+)?)\s*%?/i);
  if (bungaMatch) {
    const v = parseLocaleFloat(bungaMatch[1]);
    if (Number.isFinite(v) && v >= 0 && v <= 30) out.bungaKprPct = v;
  }

  const growthMatch = q.match(/\b(?:growth|pertumbuhan|kenaikan(?:\s+harga)?)\s*(\d+(?:[.,]\d+)?)\s*%?/i);
  if (growthMatch) {
    const v = parseLocaleFloat(growthMatch[1]);
    if (Number.isFinite(v) && v >= -15 && v <= 30) out.pertumbuhanHargaPct = v;
  }

  const infMatch = q.match(/\b(?:inflasi|inflation)\s*(\d+(?:[.,]\d+)?)\s*%?/i);
  if (infMatch) {
    const v = parseLocaleFloat(infMatch[1]);
    if (Number.isFinite(v) && v >= 0 && v <= 30) out.inflasiPct = v;
  }

  const vacMatch = q.match(/\b(?:vacancy|kosong|kekosongan)\s*(\d+(?:[.,]\d+)?)\s*%?/i);
  if (vacMatch) {
    const v = parseLocaleFloat(vacMatch[1]);
    if (Number.isFinite(v) && v >= 0 && v <= 100) out.vacancyPct = v;
  }

  const luasMatch = q.match(/\bluas\s*(\d+(?:[.,]\d+)?)\s*(?:m2|m²)?\b/i) || q.match(/\b(\d+(?:[.,]\d+)?)\s*(?:m2|m²)\b/i);
  if (luasMatch) {
    const v = parseLocaleFloat(luasMatch[1]);
    if (Number.isFinite(v) && v >= 10 && v <= 5000) out.luasM2 = v;
  }

  if (/\b(apartemen|apt|apartment|kondominium)\b/.test(q)) out.jenisProperti = 'apartemen';
  else if (/\b(tanah|kavling|land)\b/.test(q)) out.jenisProperti = 'tanah';
  else if (/\b(rumah|house|landed)\b/.test(q)) out.jenisProperti = 'rumah';

  return out;
}

function buildDefaultInputs(ctx, overrides = {}, memory = {}) {
  const histCagr = ctx.market?.statistik_historis?.jabodebek_banten_2022_2026?.cagr_total_pct ?? 1.29;
  const ac = ctx.benchmarks?.acuan_suku_bunga || {};
  const defaultKode = overrides.kodeKel || memory.lastCalcInputs?.kodeKel || ctx.selectedKodeKel || '31.71.06.1001';
  const kel = ctx.allKelMap?.get(defaultKode) || null;
  const base = memory.lastCalcInputs || {
    kodeKel: defaultKode,
    wilayah: kel?.wilayah_id || 'jkt_pusat',
    hargaBeli: 1_500_000_000,
    jenisProperti: 'rumah',
    luasM2: 90,
    statusPerolehan: 'pertama',
    rasioNjopPct: 70,
    pakaiKpr: true,
    dpPct: 20,
    bungaKprPct: ac.suku_bunga_kpr_bi?.nilai_pct ?? 7.47,
    tenorKprTahun: 15,
    tahunFixedKpr: 0,
    bungaFloatingPct: 10.5,
    sewaBulanan: 0,
    vacancyPct: 10,
    iplBulanan: 500_000,
    periodeTahun: 10,
    pertumbuhanHargaPct: histCagr,
    inflasiPct: ac.inflasi_acuan?.nilai_pct ?? 2.5,
    komisiJualPct: (ctx.taxCfg?.komisi_agen_jual?.tarif ?? 0.025) * 100,
    sdGrowthPct: 2.5,
  };
  const merged = { ...base, ...overrides, kodeKel: defaultKode };
  if (kel) merged.wilayah = kel.wilayah_id;
  if (merged.pakaiKpr === false) merged.dpPct = 100;
  return merged;
}

function getBenchRates(ctx) {
  const ac = ctx.benchmarks?.acuan_suku_bunga || {};
  const sp = ctx.benchmarks?.seri_pasar || {};
  return {
    depositoPct: ac.deposito_lps?.nilai_pct ?? 4.25,
    sbnPct: ac.sbn_10y?.nilai_pct ?? 6.75,
    emasPct: sp.emas_idr?.cagr_tahunan_pct ?? 0,
    ihsgPct: sp.ihsg?.cagr_tahunan_pct ?? 0,
  };
}

// ---------- Handler Per Intent ----------
function handleSimulasiRoi(ctx, parsedParams, kelMentions, memory) {
  const chosenKel = kelMentions[0]?.item || null;
  const overrides = { ...parsedParams };
  if (chosenKel) overrides.kodeKel = chosenKel.kode_kel;
  const inputs = buildDefaultInputs(ctx, overrides, memory);
  const kelObj = ctx.allKelMap?.get(inputs.kodeKel) || null;
  const kelName = kelObj ? `${kelObj.nama_kel} (${kelObj.nama_kota})` : inputs.kodeKel;

  const roi = calculatePropertyRoi(inputs, ctx.taxCfg);
  const mc = runMonteCarloSimulation(inputs, ctx.taxCfg, {
    iterations: 2000,
    seed: 2026,
    sdGrowthPct: inputs.sdGrowthPct,
    sdInflationPct: 1.0,
    sdVacancyPct: 8.0,
  });
  const assets = compareAlternativeAssets(inputs.periodeTahun, inputs.inflasiPct, getBenchRates(ctx), ctx.taxCfg);
  const dep = assets[0];
  const tgt = solveDecisionTargets(inputs, ctx.taxCfg, dep.tahunanRiilPct);
  const sens = hitungKepekaan(inputs, ctx.taxCfg);

  const p = mc.roiRiilTahunan;
  const pt = mc.roiRiilTotal;
  const evalStd = evaluateInvestmentMetrics(inputs, roi, mc, dep.tahunanRiilPct, {
    transitScore: ctx.transitAccess?.kelurahan?.[inputs.kodeKel]?.s ?? null,
    amenityScore: ctx.amenities?.kelurahan?.[inputs.kodeKel]?.s ?? null,
  });

  const skemaText = inputs.pakaiKpr
    ? `KPR DP ${fmtNum(inputs.dpPct, 0)}% · bunga ${fmtNum(inputs.bungaKprPct, 2)}% · tenor ${inputs.tenorKprTahun} thn`
    : 'Tunai penuh';
  const sewaText = inputs.sewaBulanan > 0
    ? `sewa ${fmtRpShort(inputs.sewaBulanan)}/bln (vacancy ${fmtNum(inputs.vacancyPct, 0)}%)`
    : 'tanpa sewa (capital gain saja)';

  const paragraphs = [
    `Simulasi **${inputs.jenisProperti}** seharga **${fmtRpShort(inputs.hargaBeli)}** di **${kelName}** (${skemaText}, tahan ${inputs.periodeTahun} thn, ${sewaText}).`,
    `Setelah inflasi ${fmtNum(inputs.inflasiPct, 1)}%/thn, estimasi imbal hasil riil berada di **${fmtPct(p.p50, 1, true)}/thn** (rentang P10–P90: ${fmtPct(p.p10, 1, true)} s.d. ${fmtPct(p.p90, 1, true)}), dibanding deposito bersih **${fmtPct(dep.tahunanRiilPct, 1, true)}/thn** riil. Total ${inputs.periodeTahun} thn: properti ${fmtPct(pt.p50, 1, true)} vs deposito ${fmtPct(dep.totalRiilPct, 1, true)}.`,
  ];

  const bullets = [];
  if (kelMentions[0]?.aliasNote) bullets.push(kelMentions[0].aliasNote);
  if (roi.arusKasBulananTahun1 < 0) {
    bullets.push(`Arus kas tahun ke-1 defisit **${fmtRpShort(roi.arusKasBulananTahun1)}/bln** (cicilan & operasional melebihi sewa).`);
  } else {
    bullets.push(`Arus kas tahun ke-1 surplus **${fmtRpShort(roi.arusKasBulananTahun1)}/bln**.`);
  }
  if (sens.baris.length) {
    bullets.push(`Asumsi paling berpengaruh: **${sens.baris[0].nama}** (ayunan ${fmtNum(sens.baris[0].ayunan, 1)} poin % untuk geser ${sens.baris[0].geserTeks}).`);
  }
  if (tgt.sudahMelampaui) {
    bullets.push('Hasil median sudah melampaui deposito setelah pajak dan inflasi.');
  } else {
    const parts = [];
    if (tgt.hargaBeliMaksIdr !== null) parts.push(`harga beli maks **${fmtRpShort(tgt.hargaBeliMaksIdr)}** (${fmtPct(tgt.diskonNegoPct, 1, true)})`);
    if (tgt.sewaBulananMinIdr !== null) parts.push(`sewa min **${fmtRpShort(tgt.sewaBulananMinIdr)}/bln**`);
    if (tgt.pertumbuhanMinPct !== null) parts.push(`kenaikan harga min **${fmtPct(tgt.pertumbuhanMinPct, 1, true)}/thn**`);
    if (parts.length) bullets.push(`Agar setara deposito, butuh salah satu: ${parts.join(', atau ')}.`);
  }
  if (evalStd?.dsr?.rasioPct !== null && evalStd?.dsr?.rasioPct !== undefined && inputs.pakaiKpr) {
    bullets.push(`Estimasi biaya awal (BPHTB, PPAT, balik nama, provisi KPR): **${fmtRpShort(roi.biayaAkuisisi)}** (total modal awal ${fmtRpShort(roi.modalAwal)}).`);
  } else {
    bullets.push(`Estimasi biaya awal (BPHTB, PPAT, balik nama): **${fmtRpShort(roi.biayaAkuisisi)}**.`);
  }

  const actions = [
    { type: 'fill_calc', label: 'Buka di Kalkulator', payload: inputs },
  ];
  if (kelObj) {
    actions.push({ type: 'select_kel', label: 'Lihat di Peta', payload: { kode: kelObj.kode_kel } });
  }

  const followUps = [];
  if (inputs.sewaBulanan <= 0) followUps.push('Kalau disewakan 6 jt/bln?');
  else followUps.push('Kalau tanpa sewa?');
  if (inputs.pakaiKpr) followUps.push(inputs.dpPct < 30 ? 'Kalau DP 30%?' : 'Kalau beli tunai?');
  else followUps.push('Kalau pakai KPR DP 20% tenor 15 tahun?');
  followUps.push('Jelaskan hasil kalkulator');

  return {
    intent: 'simulasi_roi',
    title: `Simulasi ROI · ${kelObj?.nama_kel || 'Jakarta'}`,
    kpis: [
      { label: 'ROI riil P50/thn', value: fmtPct(p.p50, 1, true), tone: p.p50 < 0 ? 'cyan' : 'lamp' },
      { label: 'P10–P90/thn', value: `${fmtPct(p.p10, 1, true)} – ${fmtPct(p.p90, 1, true)}`, tone: 'neutral' },
      { label: 'IRR/thn', value: roi.irrTahunanPct !== null ? fmtPct(roi.irrTahunanPct, 1, true) : '—', tone: 'neutral' },
      { label: 'Kas/bln thn 1', value: fmtRpShort(roi.arusKasBulananTahun1), tone: roi.arusKasBulananTahun1 < 0 ? 'cyan' : 'lamp' },
    ],
    paragraphs,
    bullets,
    source: `BI SHPR ${ctx.market?.label_periode_terbaru || ''} (growth default ${fmtPct(inputs.pertumbuhanHargaPct, 2, true)}/thn) · tax.json ${ctx.taxCfg?.tanggal_pembaruan || ''}`,
    disclaimer: DISCLAIMER_ROI,
    actions,
    followUps,
    nextMemory: {
      ...memory,
      lastKelKode: inputs.kodeKel,
      lastCalcInputs: inputs,
      lastCalcResult: { inputs, roi, mc, assets, kelName },
    },
  };
}

function handleExplainCalc(ctx, memory) {
  const active = ctx.lastCalc || memory.lastCalcResult;
  if (!active || !active.inputs) {
    return {
      intent: 'jelas_kalkulator',
      title: 'Belum ada hasil kalkulator',
      paragraphs: [
        'Belum ada perhitungan ROI yang aktif di Kalkulator. Kamu bisa langsung menyebut harga properti di chat ini, atau buka tab Kalkulator lalu isi harga beli.',
      ],
      actions: [{ type: 'open_tab', label: 'Buka Kalkulator', payload: { tab: 'kalkulator' } }],
      followUps: [
        'Hitung ROI rumah 2M di Menteng DP 20% tenor 15 tahun',
        'Hitung ROI apartemen 850 jt di Tebet Barat sewa 6 jt/bln',
      ],
      nextMemory: memory,
    };
  }

  const { inputs, roi, mc, assets, kelName } = active;
  const dep = assets?.[0] || compareAlternativeAssets(inputs.periodeTahun, inputs.inflasiPct, getBenchRates(ctx), ctx.taxCfg)[0];
  const sens = hitungKepekaan(inputs, ctx.taxCfg);
  const tgt = solveDecisionTargets(inputs, ctx.taxCfg, dep.tahunanRiilPct);
  const p = mc.roiRiilTahunan;

  const paragraphs = [
    `Hasil aktif untuk **${kelName}** (harga ${fmtRpShort(inputs.hargaBeli)}, tahan ${inputs.periodeTahun} thn): ROI riil median **${fmtPct(p.p50, 1, true)}/thn** (P10 ${fmtPct(p.p10, 1, true)}, P90 ${fmtPct(p.p90, 1, true)}), dibanding deposito bersih **${fmtPct(dep.tahunanRiilPct, 1, true)}/thn**.`,
  ];

  const bullets = [];
  if (p.p50 < dep.tahunanRiilPct) {
    if (inputs.sewaBulanan <= 0) {
      bullets.push('**Penyebab utama:** properti tidak disewakan sehingga imbal hasil hanya bertumpu pada kenaikan harga setelah dipotong pajak beli/jual dan inflasi.');
    } else if (roi.netYieldPct < inputs.bungaKprPct && inputs.pakaiKpr) {
      bullets.push(`**Negative leverage:** yield bersih (${fmtPct(roi.netYieldPct, 1)}) masih di bawah bunga KPR (${fmtNum(inputs.bungaKprPct, 2)}%).`);
    }
    if (inputs.pertumbuhanHargaPct < inputs.inflasiPct) {
      bullets.push(`Asumsi kenaikan harga (${fmtPct(inputs.pertumbuhanHargaPct, 2, true)}/thn) lebih rendah dari inflasi (${fmtNum(inputs.inflasiPct, 1)}%/thn).`);
    }
  }
  if (sens.baris.length) {
    const top2 = sens.baris.slice(0, 3).map((b) => `**${b.nama}** (${b.geserTeks} → ayunan ${fmtNum(b.ayunan, 1)} poin %)`);
    bullets.push(`Penggerak sensitivitas terbesar: ${top2.join('; ')}.`);
  }
  if (!tgt.sudahMelampaui) {
    const lever = [];
    if (tgt.hargaBeliMaksIdr !== null) lever.push(`nego harga ke **${fmtRpShort(tgt.hargaBeliMaksIdr)}**`);
    if (tgt.sewaBulananMinIdr !== null) lever.push(`sewa **${fmtRpShort(tgt.sewaBulananMinIdr)}/bln**`);
    if (tgt.pertumbuhanMinPct !== null) lever.push(`pertumbuhan harga **${fmtPct(tgt.pertumbuhanMinPct, 1, true)}/thn**`);
    if (lever.length) bullets.push(`Tuas untuk menyamai deposito: ${lever.join(', atau ')}.`);
  } else {
    bullets.push(`Probabilitas ROI riil positif dari ${fmtInt(mc.iterations)} simulasi: **${fmtNum(p.probPositifPct, 0)}%**.`);
  }

  return {
    intent: 'jelas_kalkulator',
    title: 'Penjelasan Hasil Kalkulator',
    kpis: [
      { label: 'ROI riil P50/thn', value: fmtPct(p.p50, 1, true), tone: p.p50 < 0 ? 'cyan' : 'lamp' },
      { label: 'Deposito riil', value: fmtPct(dep.tahunanRiilPct, 1, true), tone: 'neutral' },
      { label: 'Yield bersih', value: fmtPct(roi.netYieldPct, 1), tone: 'neutral' },
      { label: 'Peluang > 0%', value: `${fmtNum(p.probPositifPct, 0)}%`, tone: p.probPositifPct >= 50 ? 'lamp' : 'cyan' },
    ],
    paragraphs,
    bullets,
    source: 'dihitung dari hitungKepekaan() & solveDecisionTargets() pada skenario aktif',
    disclaimer: DISCLAIMER_ROI,
    actions: [{ type: 'open_tab', label: 'Lihat di Kalkulator', payload: { tab: 'kalkulator' } }],
    followUps: ['Kalau DP 30%?', 'Apa itu P10, P50, P90?', 'Berapa tarif BPHTB dan PPh penjual?'],
    nextMemory: { ...memory, lastCalcInputs: inputs, lastCalcResult: active },
  };
}

function handleBanding(ctx, a, b, aliasNotes, memory) {
  const daratan = (ctx.kelurahan || []).filter((k) => k.wilayah_id !== 'kep_seribu');
  const konteks = {
    trMap: ctx.transitAccess?.kelurahan || {},
    amMap: ctx.amenities?.kelurahan || {},
    swMap: ctx.spatialWeights?.kelurahan || {},
  };

  if (a.wilayah_id === 'kep_seribu' || b.wilayah_id === 'kep_seribu') {
    return {
      intent: 'banding_kelurahan',
      title: 'Perbandingan terbatas',
      paragraphs: [
        `Perbandingan berdampingan saat ini hanya mencakup 261 kelurahan daratan DKI Jakarta karena data jarak darat SCBD dan stasiun tidak berlaku untuk **Kepulauan Seribu**.`,
      ],
      followUps: ['Bandingkan Menteng vs Tebet Barat', 'Kelurahan minim banjir di Jakarta Selatan'],
      nextMemory: memory,
    };
  }

  const baris = bandingkan(a, b, daratan, konteks);
  const ringkas = ringkasBanding(a, b, baris);
  const pickKeys = ['njop', 'scbd', 'stasiun', 'fasilitas', 'banjir', 'tinggi'];
  const rows = pickKeys
    .map((key) => baris.find((r) => r.kunci === key))
    .filter(Boolean)
    .map((r) => [
      r.nama,
      r.a !== null ? r.teks(r.a) : '—',
      r.b !== null ? r.teks(r.b) : '—',
    ]);

  const bullets = aliasNotes.filter(Boolean);

  return {
    intent: 'banding_kelurahan',
    title: `${a.nama_kel} vs ${b.nama_kel}`,
    paragraphs: [ringkas],
    bullets: bullets.length ? bullets : undefined,
    table: {
      headers: ['Ukuran', a.nama_kel, b.nama_kel],
      rows,
    },
    source: 'Bapenda DKI (NJOP 2026), Satu Data Jakarta (banjir), OSM & GTFS',
    disclaimer: DISCLAIMER_NJOP,
    actions: [
      { type: 'open_banding', label: 'Buka Banding Lengkap', payload: { a: a.kode_kel, b: b.kode_kel } },
      { type: 'select_kel', label: `Peta ${a.nama_kel}`, payload: { kode: a.kode_kel } },
    ],
    followUps: [
      `Hitung ROI rumah 2M di ${a.nama_kel}`,
      `Hitung ROI rumah 2M di ${b.nama_kel}`,
    ],
    nextMemory: { ...memory, lastKelKode: a.kode_kel },
  };
}

function handleProfilKelurahan(ctx, kelObj, aliasNote, memory) {
  const tr = ctx.transitAccess?.kelurahan?.[kelObj.kode_kel] || null;
  const am = ctx.amenities?.kelurahan?.[kelObj.kode_kel] || null;
  const sw = ctx.spatialWeights?.kelurahan?.[kelObj.kode_kel] || null;
  const lisa = ctx.spatialAnalysis?.lisaByKode?.[kelObj.kode_kel] || null;
  const nj = kelObj.resmi?.nj || null;
  const bj = kelObj.resmi ? totalBanjir(kelObj.resmi) : null;
  const el = kelObj.ling?.el ?? null;
  const hj = kelObj.ling?.hj ?? null;

  const kpis = [
    { label: 'NJOP median 2026', value: nj ? fmtRpM2(nj[2]) : '—', tone: 'lamp' },
    { label: 'Skor transit', value: tr?.s !== undefined && tr?.s !== null ? `${fmtInt(tr.s)}/100` : '—', tone: 'neutral' },
    { label: 'Skor fasilitas', value: am?.s !== undefined && am?.s !== null ? `${fmtInt(am.s)}/100` : '—', tone: 'neutral' },
    { label: 'Banjir (12 bln)', value: bj === null ? '—' : bj === 0 ? '0 kejadian' : `${fmtInt(bj)} kejadian`, tone: bj ? 'cyan' : 'neutral' },
  ];

  const paragraphs = [
    `**${kelObj.nama_kel}** (Kec. ${kelObj.nama_kec}, ${kelObj.nama_kota}). ${nj ? `Rentang NJOP bumi 2026: ${fmtRpM2(nj[1])} – ${fmtRpM2(nj[3])} (median ${fmtRpM2(nj[2])}, ${fmtInt(nj[0])} baris zona).` : 'Data NJOP belum tersedia.'}`,
  ];
  if (kelObj.median_harga_m2_idr) {
    paragraphs.push(`Dari sampel harga yang dimuat: median **${fmtRpM2(kelObj.median_harga_m2_idr)}**${kelObj.gross_yield_pct != null ? `, gross yield ${fmtPct(kelObj.gross_yield_pct, 2)}` : ''}.`);
  }

  const bullets = [];
  if (aliasNote) bullets.push(aliasNote);
  if (sw?.jarak_scbd_km !== undefined && sw?.jarak_scbd_km !== null) {
    bullets.push(`Jarak ke pusat bisnis SCBD: **${fmtNum(sw.jarak_scbd_km, 1)} km**.`);
  }
  if (tr?.st) {
    bullets.push(`Stasiun terdekat: **${tr.st}** (${fmtNum(tr.d, 1)} km)${tr.d_mrt != null ? ` · MRT ${fmtNum(tr.d_mrt, 1)} km` : ''}.`);
  }
  if (el !== null || hj !== null) {
    bullets.push(`Elevasi sekitar **${el !== null ? `${fmtInt(el)} mdpl` : '—'}** · ruang hijau **${hj !== null ? fmtPct(hj, 1) : '—'}**.`);
  }
  if (lisa?.klaster) {
    bullets.push(`Pola spasial (LISA): **${LISA_NAMA[lisa.klaster] || lisa.klaster}**.`);
  }
  if (kelObj.resmi?.k !== null && kelObj.resmi?.k !== undefined && ctx.official?.klaster?.label) {
    bullets.push(`Klaster wilayah: **${ctx.official.klaster.label[kelObj.resmi.k]}**.`);
  }

  const actions = [
    { type: 'select_kel', label: 'Lihat di Peta', payload: { kode: kelObj.kode_kel } },
    { type: 'open_calc_kel', label: `Hitung ROI di ${kelObj.nama_kel}`, payload: { kode: kelObj.kode_kel } },
    { type: 'open_banding_one', label: 'Bandingkan', payload: { a: kelObj.kode_kel } },
  ];

  return {
    intent: 'profil_kelurahan',
    title: kelObj.nama_kel,
    kpis,
    paragraphs,
    bullets,
    source: 'Bapenda DKI 2026, Satu Data Jakarta, OSM & Copernicus DEM',
    disclaimer: kelObj.median_harga_m2_idr ? undefined : DISCLAIMER_NJOP,
    actions,
    followUps: [
      `Hitung ROI rumah 2M di ${kelObj.nama_kel} DP 20% 10 tahun`,
      `Bandingkan ${kelObj.nama_kel} vs ${kelObj.nama_kel === 'Menteng' ? 'Tebet Barat' : 'Menteng'}`,
    ],
    nextMemory: { ...memory, lastKelKode: kelObj.kode_kel },
  };
}

function handleProfilStation(ctx, station, memory) {
  const kelList = (ctx.kelurahan || []).filter((k) => k.wilayah_id !== 'kep_seribu');
  const radiusKm = 1.5;
  const near = kelList
    .map((k) => ({ item: k, dist: haversineKm(station.lat, station.lng, Number(k.lat), Number(k.lng)) }))
    .filter((x) => x.dist <= radiusKm)
    .sort((a, b) => a.dist - b.dist);

  const njVals = near.map((x) => x.item.resmi?.nj?.[2]).filter((v) => v > 0);
  const medNj = median(njVals);
  const rows = near.slice(0, 5).map((x) => [
    x.item.nama_kel,
    `${fmtNum(x.dist, 2)} km`,
    x.item.resmi?.nj?.[2] ? fmtRpM2(x.item.resmi.nj[2]) : '—',
  ]);

  return {
    intent: 'profil_stasiun',
    title: `Stasiun ${station.m} ${station.n}`,
    kpis: [
      { label: 'Radius', value: '1,5 km', tone: 'neutral' },
      { label: 'Kelurahan', value: `${near.length}`, tone: 'lamp' },
      { label: 'NJOP tengah', value: medNj ? fmtRpM2(medNj) : '—', tone: 'lamp' },
    ],
    paragraphs: [
      near.length
        ? `Ada **${near.length} titik tengah kelurahan** dalam radius 1,5 km dari **${station.m} ${station.n}**.`
        : `Tidak ada titik tengah kelurahan dalam radius 1,5 km dari **${station.m} ${station.n}**.`,
    ],
    table: rows.length ? { headers: ['Kelurahan', 'Jarak', 'NJOP'], rows } : undefined,
    source: 'Data jaringan rel MRT/LRT/KRL & sentroid batas kelurahan DKI',
    disclaimer: DISCLAIMER_NJOP,
    actions: [
      { type: 'focus_station', label: 'Sorot Radius 1,5 km', payload: { station } },
      ...(near[0] ? [{ type: 'select_kel', label: `Peta ${near[0].item.nama_kel}`, payload: { kode: near[0].item.kode_kel } }] : []),
    ],
    followUps: near[0] ? [`Profil ${near[0].item.nama_kel}`, 'Kelurahan dekat MRT minim banjir'] : ['Kelurahan dekat MRT minim banjir'],
    nextMemory: memory,
  };
}

function handleCariFilter(ctx, qRaw, memory) {
  const q = norm(qRaw);
  const trMap = ctx.transitAccess?.kelurahan || {};
  const amMap = ctx.amenities?.kelurahan || {};
  const swMap = ctx.spatialWeights?.kelurahan || {};
  const daratan = (ctx.kelurahan || []).filter((k) => k.wilayah_id !== 'kep_seribu');

  const filters = {};
  const labels = [];

  const kota = matchKota(q);
  if (kota && kota !== 'kep_seribu') {
    filters.kota = kota;
    labels.push(kotaLabel(kota));
  }

  if (/\bmrt\b/.test(q)) { filters.rail = 'mrt_1'; labels.push('MRT ≤ 1 km'); }
  else if (/\bkrl\b/.test(q)) { filters.rail = 'krl_1'; labels.push('KRL ≤ 1 km'); }
  else if (/\blrt\b/.test(q)) { filters.rail = 'lrt_1'; labels.push('LRT ≤ 1 km'); }
  else if (/\b(stasiun|transit|kereta|rel)\b/.test(q)) { filters.rail = 'tr_70'; labels.push('Skor transit ≥ 70'); }

  if (/\bscbd\b/.test(q)) { filters.scbd = '5'; labels.push('SCBD ≤ 5 km'); }
  if (/\b(rs|rumah sakit|hospital)\b/.test(q)) { filters.amenity = 'rs_15'; labels.push('RS ≤ 1,5 km'); }
  else if (/\b(mal|mall)\b/.test(q)) { filters.amenity = 'ml_15'; labels.push('Mal ≤ 1,5 km'); }

  const njopMaxMatch = q.match(/(?:njop|tanah)\s*(?:di\s*bawah|under|kurang dari|maks(?:imal)?|<|<=)\s*(?:rp\.?\s*)?(\d+(?:[.,]\d+)?)\s*(?:jt|juta)?/i);
  if (njopMaxMatch) {
    const v = parseLocaleFloat(njopMaxMatch[1]);
    if (Number.isFinite(v) && v > 0) {
      filters.maxNjopJt = String(v);
      labels.push(`NJOP ≤ Rp ${fmtNum(v, 0)} jt/m²`);
    }
  }

  if (/\b(bebas banjir|tanpa banjir|nol banjir|0 banjir)\b/.test(q)) {
    filters.banjir = '0';
    labels.push('0 catatan banjir');
  } else if (/\b(minim banjir|jarang banjir|aman banjir|rendah banjir)\b/.test(q)) {
    filters.banjir = '1';
    labels.push('Banjir ≤ 1 kejadian');
  }

  let list = daratan.filter((k) => {
    const tr = trMap[k.kode_kel];
    const am = amMap[k.kode_kel];
    const sw = swMap[k.kode_kel];
    if (filters.kota && k.wilayah_id !== filters.kota) return false;
    if (filters.rail === 'mrt_1' && !(tr?.d_mrt != null && tr.d_mrt <= 1.0)) return false;
    if (filters.rail === 'krl_1' && !(tr?.d_krl != null && tr.d_krl <= 1.0)) return false;
    if (filters.rail === 'lrt_1' && !(tr?.d_lrt != null && tr.d_lrt <= 1.0)) return false;
    if (filters.rail === 'tr_70' && !(tr?.s != null && tr.s >= 70)) return false;
    if (filters.scbd && !(sw?.jarak_scbd_km <= Number(filters.scbd))) return false;
    if (filters.amenity === 'rs_15' && !(am?.d_rs != null && am.d_rs <= 1.5)) return false;
    if (filters.amenity === 'ml_15' && !(am?.d_ml != null && am.d_ml <= 1.5)) return false;
    if (filters.maxNjopJt && !(k.resmi?.nj?.[2] && k.resmi.nj[2] <= Number(filters.maxNjopJt) * 1e6)) return false;
    if (filters.banjir !== undefined && !(k.resmi && totalBanjir(k.resmi) <= Number(filters.banjir))) return false;
    return true;
  });

  // Sortir sesuai pertanyaan
  let sortDesc = 'NJOP tertinggi';
  let metricTarget = 'njop';
  if (/\b(termurah|terendah|murah|paling rendah|lowest|cheapest)\b/.test(q)) {
    list.sort((a, b) => (a.resmi?.nj?.[2] || Infinity) - (b.resmi?.nj?.[2] || Infinity));
    sortDesc = 'NJOP terendah';
  } else if (/\bbanjir\b/.test(q) && /\b(sering|parah|tertinggi|terbanyak|worst|most)\b/.test(q)) {
    list.sort((a, b) => totalBanjir(b.resmi) - totalBanjir(a.resmi));
    sortDesc = 'catatan banjir terbanyak';
    metricTarget = 'banjir';
  } else if (/\b(transit|stasiun|akses|terbaik|terdekat)\b/.test(q) && !/\b(termahal|tertinggi)\b/.test(q) && !/\bnjop\b/.test(q)) {
    list.sort((a, b) => (trMap[b.kode_kel]?.s || 0) - (trMap[a.kode_kel]?.s || 0));
    sortDesc = 'skor transit tertinggi';
    metricTarget = 'transit';
  } else if (/\b(fasilitas|mall|mal|rs)\b/.test(q)) {
    list.sort((a, b) => (amMap[b.kode_kel]?.s || 0) - (amMap[a.kode_kel]?.s || 0));
    sortDesc = 'skor fasilitas tertinggi';
    metricTarget = 'amenities';
  } else if (/\bhijau\b/.test(q)) {
    list.sort((a, b) => (b.ling?.hj || 0) - (a.ling?.hj || 0));
    sortDesc = 'ruang hijau terluas';
    metricTarget = 'hijau';
  } else if (/\b(padat|penduduk)\b/.test(q)) {
    list.sort((a, b) => (b.resmi?.pd || 0) - (a.resmi?.pd || 0));
    sortDesc = 'kepadatan tertinggi';
    metricTarget = 'padat';
  } else {
    list.sort((a, b) => (b.resmi?.nj?.[2] || 0) - (a.resmi?.nj?.[2] || 0));
  }

  const top = list.slice(0, 5);
  const shortKota = (nama) => ({
    'Jakarta Pusat': 'Jakpus',
    'Jakarta Utara': 'Jakut',
    'Jakarta Barat': 'Jakbar',
    'Jakarta Selatan': 'Jaksel',
    'Jakarta Timur': 'Jaktim',
  }[nama] || nama);
  const rows = top.map((k) => {
    const tr = trMap[k.kode_kel];
    const bj = k.resmi ? totalBanjir(k.resmi) : null;
    return [
      `${k.nama_kel} (${shortKota(k.nama_kota)})`,
      k.resmi?.nj?.[2] ? fmtRpM2(k.resmi.nj[2]) : '—',
      tr?.s != null ? `${fmtInt(tr.s)}` : '—',
      bj === null ? '—' : `${fmtInt(bj)}`,
    ];
  });

  const filterNote = labels.length ? `Filter: ${labels.join(' · ')}. ` : '';
  const actions = [];
  if (Object.keys(filters).length) {
    actions.push({ type: 'apply_screener', label: 'Terapkan Filter di Peta', payload: filters });
  } else {
    actions.push({ type: 'set_metric', label: `Buka Lapisan ${sortDesc.split(' ')[0]}`, payload: { metric: metricTarget } });
  }
  top.slice(0, 2).forEach((k) => {
    actions.push({ type: 'select_kel', label: k.nama_kel, payload: { kode: k.kode_kel } });
  });

  return {
    intent: 'cari_filter',
    title: labels.length ? `Hasil Pencarian (${list.length} kelurahan)` : `Top 5 · ${sortDesc}`,
    paragraphs: [
      list.length
        ? `${filterNote}Ditemukan **${list.length} kelurahan** dari 261 kelurahan daratan (diurutkan berdasarkan ${sortDesc}).`
        : `${filterNote}Tidak ada kelurahan yang memenuhi semua syarat sekaligus. Coba longgarkan batas NJOP atau jarak stasiun.`,
    ],
    table: rows.length ? { headers: ['Kelurahan', 'NJOP', 'Transit', 'Banjir'], rows } : undefined,
    source: 'Bapenda DKI 2026, Satu Data Jakarta (banjir), GTFS & OSM',
    disclaimer: DISCLAIMER_NJOP,
    actions,
    followUps: top.length >= 2
      ? [`Bandingkan ${top[0].nama_kel} vs ${top[1].nama_kel}`, `Hitung ROI rumah 1,5M di ${top[0].nama_kel}`]
      : ['Kelurahan dekat KRL NJOP di bawah 8 jt', 'NJOP tertinggi di Jakarta Selatan'],
    nextMemory: top[0] ? { ...memory, lastKelKode: top[0].kode_kel } : memory,
  };
}

function handlePasarPembanding(ctx, qRaw, memory) {
  const q = norm(qRaw);
  const re = ctx.market?.ringkasan_eksekutif || {};
  const hist = ctx.market?.statistik_historis?.jabodebek_banten_2022_2026 || {};
  const ac = ctx.benchmarks?.acuan_suku_bunga || {};
  const sp = ctx.benchmarks?.seri_pasar || {};
  const tax = ctx.taxCfg || {};

  if (/\b(bphtb|pbb|pph|ppat|notaris|pajak|komisi|biaya beli|biaya jual|tax)\b/.test(q)) {
    const bp = tax.bphtb || {};
    const pb = tax.pbb_p2 || {};
    const pp = tax.pph_penjual || {};
    const km = tax.komisi_agen_jual || {};
    return {
      intent: 'pasar_pembanding',
      title: 'Tarif Pajak & Biaya Transaksi DKI',
      paragraphs: [
        `Acuan konfigurasi pajak dashboard per **${tax.tanggal_pembaruan || 'terbaru'}**. Selalu verifikasi dengan aturan terbaru sebelum transaksi.`,
      ],
      table: {
        headers: ['Komponen', 'Tarif', 'Dasar / catatan'],
        rows: [
          ['BPHTB (pembeli)', fmtPct((bp.tarif || 0) * 100, 1), `NPOPTKP pertama ${fmtRpShort(bp.npoptkp_pertama_idr)} (Perda 1/2024)`],
          ['PBB-P2 (tahunan)', `${fmtPct((pb.tarif || 0) * 100, 2)} × 40%`, `NJOPTKP ${fmtRpShort(pb.njoptkp_idr)} hunian`],
          ['PPh penjual', fmtPct((pp.tarif || 0) * 100, 1), 'PP 34/2016 (dari nilai bruto)'],
          ['PPAT / AJB', '0,25%–1,0%', 'Progresif Permen ATR/BPN 33/2021'],
          ['Komisi agen', fmtPct((km.tarif || 0) * 100, 1), 'Asumsi default (bisa diubah)'],
        ],
      },
      source: `config/tax.json (${tax.tanggal_pembaruan || ''})`,
      disclaimer: 'Verifikasi aturan pajak terbaru di Bapenda DKI Jakarta, DJP, & PPAT setempat.',
      actions: [{ type: 'open_tab', label: 'Buka Sumber di Data', payload: { tab: 'data' } }],
      followUps: ['Bagaimana kondisi pasar properti Jakarta?', 'Hitung ROI rumah 2M di Menteng DP 20% 10 tahun'],
      nextMemory: memory,
    };
  }

  if (/\b(moran|autokorelasi|spasial|durbin|klaster)\b/.test(q) && ctx.spatialAnalysis?.status === 'aktif') {
    const sa = ctx.spatialAnalysis;
    const mi = sa.globalMoran || sa.moranI || {};
    const moranVal = typeof sa.moranI === 'number' ? sa.moranI : (mi.I ?? sa.I ?? null);
    const pVal = mi.pValue ?? sa.pValue ?? null;
    const counts = sa.ringkasanKlaster || sa.clusterCounts || {};
    return {
      intent: 'pasar_pembanding',
      title: 'Autokorelasi Spasial (Moran’s I)',
      kpis: [
        { label: "Moran's I", value: moranVal !== null ? fmtNum(moranVal, 3) : '—', tone: 'lamp' },
        { label: 'p-value', value: pVal !== null ? fmtNum(pVal, 3) : '—', tone: 'neutral' },
        { label: 'HH Hotspot', value: counts.HH !== undefined ? `${counts.HH}` : '—', tone: 'lamp' },
        { label: 'LL Coldspot', value: counts.LL !== undefined ? `${counts.LL}` : '—', tone: 'cyan' },
      ],
      paragraphs: [
        `Pola spasial **${sa.basis || 'NJOP 2026'}** menunjukkan nilai tanah di Jakarta sangat mengelompok: kelurahan bernilai tinggi cenderung berbatasan dengan kelurahan bernilai tinggi juga.`,
        'Karena NJOP ditetapkan per zona, sebagian kemiripan antartetangga bisa berasal dari batas zonasi pajak.',
      ],
      source: 'Analisis spasial Queen contiguity, 261 kelurahan daratan DKI',
      actions: [
        { type: 'set_metric', label: 'Buka Peta LISA', payload: { metric: 'lisa' } },
        { type: 'open_tab', label: 'Buka Tab Temuan', payload: { tab: 'temuan' } },
      ],
      followUps: ['Apa itu LISA?', 'NJOP tertinggi di Jakarta Pusat'],
      nextMemory: memory,
    };
  }

  return {
    intent: 'pasar_pembanding',
    title: `Pasar & Pembanding (${ctx.market?.label_periode_terbaru || 'Terbaru'})`,
    kpis: [
      { label: 'IHPR YoY', value: fmtPct(re.ihpr_jabodebek_yoy_pct, 2, true), tone: 'lamp' },
      { label: 'CAGR 2022–26', value: fmtPct(hist.cagr_total_pct, 2, true), tone: 'neutral' },
      { label: 'Bunga KPR BI', value: fmtPct(ac.suku_bunga_kpr_bi?.nilai_pct, 2), tone: 'neutral' },
      { label: 'Deposito net', value: fmtPct(ac.deposito_lps?.nilai_bersih_pct, 2), tone: 'cyan' },
    ],
    paragraphs: [
      `Menurut **BI SHPR ${ctx.market?.label_periode_terbaru || ''}**, indeks harga rumah baru **Jabodebek-Banten** tumbuh **${fmtPct(re.ihpr_jabodebek_yoy_pct, 2, true)} YoY** (CAGR historis **${fmtPct(hist.cagr_total_pct, 2, true)}/thn**), sementara penjualan primer berubah **${fmtPct(re.penjualan_primer_yoy_pct, 2, true)} YoY**.`,
    ],
    table: {
      headers: ['Aset / Acuan', 'Nilai nominal', 'Catatan'],
      rows: [
        ['Deposito LPS', fmtPct(ac.deposito_lps?.nilai_pct, 2), `Bersih ${fmtPct(ac.deposito_lps?.nilai_bersih_pct, 2)} setelah PPh 20%`],
        ['SBN 10Y', fmtPct(ac.sbn_10y?.nilai_pct, 2), `Bersih ${fmtPct(ac.sbn_10y?.nilai_bersih_pct, 2)} setelah PPh 10%`],
        ['Emas IDR (5 thn)', fmtPct(sp.emas_idr?.cagr_tahunan_pct, 2, true), 'CAGR historis tanpa spread ritel'],
        ['IHSG (5 thn)', fmtPct(sp.ihsg?.cagr_tahunan_pct, 2, true), 'CAGR historis tanpa dividen'],
        ['Inflasi acuan BI', fmtPct(ac.inflasi_acuan?.nilai_pct, 1), 'Titik tengah sasaran BI 2026'],
      ],
    },
    source: `BI SHPR ${ctx.market?.periode_terbaru || ''}, LPS, Yahoo Finance (benchmarks.json)`,
    disclaimer: 'IHPR adalah harga pasar primer Jabodebek-Banten, bukan transaksi sekunder per kelurahan.',
    actions: [{ type: 'open_tab', label: 'Buka Temuan', payload: { tab: 'temuan' } }],
    followUps: ['Berapa tarif BPHTB dan PPh penjual?', 'Hitung ROI rumah 2M di Menteng DP 20% 10 tahun'],
    nextMemory: memory,
  };
}

const GLOSSARY = [
  { keys: ['roi riil', 'real roi', 'fisher'], title: 'ROI Riil', text: 'Imbal hasil investasi setelah dikurangi inflasi memakai persamaan Fisher: (1 + nominal) / (1 + inflasi) − 1. Angka ini menunjukkan kenaikan daya beli sebenarnya, bukan sekadar angka rupiah di masa depan.' },
  { keys: ['irr', 'internal rate'], title: 'IRR (Internal Rate of Return)', text: 'Tingkat pengembalian tahunan efektif yang menyamakan nilai sekarang dari seluruh arus kas keluar (DP, pajak beli, cicilan, defisit) dan arus kas masuk (sewa bersih dan hasil jual akhir). Cocok untuk membandingkan properti KPR dengan deposito.' },
  { keys: ['yield', 'rental yield', 'gross yield', 'net yield'], title: 'Rental Yield (Kotor & Bersih)', text: 'Gross yield adalah sewa setahun dibagi harga beli. Net yield sudah memperhitungkan kekosongan sewa (vacancy), IPL, dan PBB-P2 tahunan sehingga lebih dekat ke pendapatan nyata.' },
  { keys: ['cash on cash', 'cash-on-cash', 'coc'], title: 'Cash-on-Cash Return', text: 'Arus kas bersih tahun pertama (sewa efektif dikurangi IPL, PBB, dan cicilan KPR) dibagi modal tunai awal yang benar-benar keluar (DP ditambah biaya perolehan).' },
  { keys: ['vacancy', 'kekosongan'], title: 'Vacancy (Tingkat Kekosongan)', text: 'Persentase waktu properti tidak terisi penyewa dalam setahun. Vacancy 10% berarti efektif menghasilkan sewa sekitar 10,8 bulan per tahun.' },
  { keys: ['monte carlo', 'p10', 'p50', 'p90'], title: 'Monte Carlo (P10 / P50 / P90)', text: 'Dashboard menjalankan simulasi acak deterministik (seed 2026) atas pertumbuhan harga, inflasi, dan vacancy untuk memberi rentang kemungkinan, bukan satu angka tunggal. P50 adalah median, sementara 80% hasil berada di antara P10 dan P90.' },
  { keys: ['njop'], title: 'NJOP (Nilai Jual Objek Pajak)', text: 'Nilai tanah per m² yang ditetapkan pemerintah untuk menghitung pajak bumi dan bangunan (PBB-P2). Di dashboard ini dipakai data NJOP 2026 dari 244.686 baris jalan/blok sebagai pembanding spasial, **bukan harga transaksi pasar**.' },
  { keys: ['bphtb'], title: 'BPHTB', text: 'Bea Perolehan Hak atas Tanah dan Bangunan yang dibayar pembeli. Di DKI Jakarta (Perda 1/2024), tarif 5% dari (harga − NPOPTKP), dengan NPOPTKP pertama Rp 250 jt, kedua Rp 0, dan waris Rp 1 miliar.' },
  { keys: ['moran', 'autokorelasi'], title: "Global Moran's I", text: 'Ukuran apakah nilai tanah suatu wilayah mirip dengan kelurahan di sebelahnya. Nilai dekat +1 berarti mengelompok kuat (tinggi bertemu tinggi, rendah bertemu rendah); dekat 0 berarti acak.' },
  { keys: ['lisa'], title: 'LISA (Local Moran’s I)', text: 'Peta pola spasial lokal yang menandai kelurahan tinggi di antara tinggi (HH), rendah di antara rendah (LL), serta pencilan (HL atau LH) yang berbeda dari tetangganya.' },
  { keys: ['mgwr', 'efek tetangga', 'durbin'], title: 'Spatial Durbin & MGWR', text: 'Model Spatial Durbin mengukur seberapa kuat NJOP suatu kelurahan berkaitan dengan nilai dan ciri tetangganya. MGWR mengizinkan pengaruh tiap faktor (mis. jarak SCBD atau kepadatan) berbeda-beda di tiap bagian Jakarta.' },
  { keys: ['cap rate', 'dsr', 'price to rent', 'price-to-rent'], title: 'Cap Rate, Price-to-Rent & DSR', text: 'Cap rate adalah pendapatan sewa bersih (NOI) dibagi harga beli. Price-to-Rent membandingkan harga beli terhadap sewa setahun. DSR mengukur porsi cicilan terhadap pendapatan.' },
];

function handleGlosarium(qRaw, memory) {
  const q = norm(qRaw);
  const hit = GLOSSARY.find((g) => g.keys.some((k) => q.includes(norm(k))));
  if (!hit) return null;
  return {
    intent: 'glosarium',
    title: hit.title,
    paragraphs: [hit.text],
    followUps: [
      'Hitung ROI rumah 2M di Menteng DP 20% 10 tahun',
      'Bagaimana kondisi pasar properti Jakarta?',
      'Jelaskan hasil kalkulator',
    ],
    nextMemory: memory,
  };
}

export function getStarterPrompts(ctx = {}) {
  const activeKel = ctx.selectedKodeKel ? ctx.allKelMap?.get(ctx.selectedKodeKel) : null;
  if (activeKel) {
    return [
      `Hitung ROI rumah 2M di ${activeKel.nama_kel} DP 20% 10 tahun`,
      `Bandingkan ${activeKel.nama_kel} vs ${activeKel.nama_kel === 'Menteng' ? 'Tebet Barat' : 'Menteng'}`,
      'Kelurahan dekat MRT NJOP di bawah 10 jt minim banjir',
      ctx.lastCalc ? 'Jelaskan hasil kalkulator' : 'Bagaimana kondisi pasar properti Jakarta?',
    ];
  }
  return [
    'Hitung ROI rumah 2M di Menteng DP 20% 10 tahun',
    'Bandingkan Melawai vs Tebet Barat',
    'Kelurahan dekat MRT NJOP di bawah 10 jt minim banjir',
    'Bagaimana kondisi pasar properti Jakarta?',
  ];
}

// ---------- Router Utama (Stateless + Memory) ----------
export function answerQuestion(queryRaw, ctx = {}, memory = {}) {
  const raw = String(queryRaw || '').trim();
  const q = norm(raw);
  const kelList = ctx.kelurahan || [];

  if (!raw || /^(?:halo|hai|hi|hello|help|bantuan|mulai|menu|bisa apa)(?:\b|\s|$)/.test(q) && q.split(' ').length <= 3) {
    return {
      intent: 'bantuan',
      title: 'Asisten ROI Lokal',
      paragraphs: [
        'Tanyakan profil kelurahan, perbandingan dua wilayah, filter lokasi (MRT/NJOP/banjir), data pasar BI SHPR & pajak DKI, atau simulasi ROI instan langsung dari data nyata dashboard.',
      ],
      bullets: [
        'Semua angka berasal dari file data lokal & mesin kalkulator dashboard (tanpa tebakan).',
        'Setiap hasil bisa langsung diteruskan ke Peta, Dialog Banding, atau Kalkulator ROI.',
      ],
      followUps: getStarterPrompts(ctx),
      nextMemory: memory,
    };
  }

  const kelMentions = extractKelurahanMentions(raw, kelList);
  const parsedParams = extractRoiParams(raw);
  const station = matchStation(raw, ctx.transitAccess?.stations || []);

  // 1. Penjelasan hasil kalkulator aktif
  if (/\b(jelaskan|kenapa|mengapa|analisis|faktor|penggerak|kepekaan|sensitivitas|cara mengalahkan|explain)\b/.test(q)
      && /\b(hasil|kalkulator|roi|negatif|rugi|deposito|calculator|result|sensitivity)\b/.test(q)
      && !parsedParams.hargaBeli) {
    return handleExplainCalc(ctx, memory);
  }

  // 2. Simulasi ROI baru atau lanjutan ("kalau DP 30%?", "kalau sewa 7 jt/bln?")
  const hasCalcKeyword = /\b(hitung|simulasi|kalkulasi|kpr|cicilan|calculate|simulate)\b/.test(q) || /\broi\b/.test(q);
  const isFollowUpTweak = Boolean(
    memory.lastCalcInputs &&
    /^(kalau|jika|ganti|ubah|coba|bagaimana kalau|gimana kalau|what if)\b/.test(q) &&
    Object.keys(parsedParams).length > 0
  );
  if ((parsedParams.hargaBeli && !/\bnjop\b/.test(q)) || (hasCalcKeyword && !/\bapa itu\b/.test(q)) || isFollowUpTweak) {
    return handleSimulasiRoi(ctx, parsedParams, kelMentions, memory);
  }

  // 3. Bandingkan 2 kelurahan
  const wantsCompare = /\b(vs|versus|banding|bandingkan|dibanding|compare|mana lebih baik|pilih mana)\b/.test(q);
  if (wantsCompare && kelMentions.length >= 2) {
    return handleBanding(
      ctx,
      kelMentions[0].item,
      kelMentions[1].item,
      [kelMentions[0].aliasNote, kelMentions[1].aliasNote],
      memory
    );
  }
  if (wantsCompare && kelMentions.length === 1) {
    const refKode = memory.lastKelKode || ctx.selectedKodeKel;
    const refKel = refKode ? ctx.allKelMap?.get(refKode) : null;
    if (refKel && refKel.kode_kel !== kelMentions[0].item.kode_kel) {
      return handleBanding(ctx, refKel, kelMentions[0].item, [kelMentions[0].aliasNote], memory);
    }
  }

  // 4. Glosarium istilah ("apa itu ...")
  if (/\b(apa itu|maksud|arti|definisi|what is|explain)\b/.test(q)) {
    const g = handleGlosarium(raw, memory);
    if (g) return g;
  }

  // 5. Filter / peringkat kelurahan (dijalankan sebelum profil kelurahan bila user menanyakan daftar/ranking)
  const wantsFilter = /\b(tertinggi|terendah|termurah|termahal|terbaik|terbanyak|rekomendasi|cari|daftar|list|top|ranking|peringkat|dekat|di bawah|kurang dari|bebas banjir|minim banjir|jarang banjir|aman banjir)\b/.test(q);
  if (wantsFilter && kelMentions.length === 0) {
    return handleCariFilter(ctx, raw, memory);
  }

  // 6. Profil stasiun rel
  if (station && (/\b(stasiun|station|radius)\b/.test(q) || kelMentions.length === 0)) {
    return handleProfilStation(ctx, station, memory);
  }

  // 7. Data pasar, suku bunga, pajak, & Moran's I
  if (/\b(ihpr|shpr|bank indonesia|bi rate|bi-rate|deposito|sbn|emas|ihsg|inflasi|bunga kpr|pasar properti|bphtb|pbb|pph|ppat|notaris|pajak|komisi|tax|moran|autokorelasi|durbin)\b/.test(q)) {
    return handlePasarPembanding(ctx, raw, memory);
  }

  // 8. Profil satu kelurahan
  if (kelMentions.length >= 1) {
    return handleProfilKelurahan(ctx, kelMentions[0].item, kelMentions[0].aliasNote, memory);
  }
  if (/\b(kelurahan ini|wilayah ini|daerah ini|sini|this area)\b/.test(q) && ctx.selectedKodeKel) {
    const active = ctx.allKelMap?.get(ctx.selectedKodeKel);
    if (active) return handleProfilKelurahan(ctx, active, null, memory);
  }

  // 9. Glosarium langsung tanpa kata "apa itu"
  const directGlossary = handleGlosarium(raw, memory);
  if (directGlossary) return directGlossary;

  // 10. Fallback jujur tanpa mengarang
  return {
    intent: 'tidak_dikenal',
    title: 'Belum menemukan data untuk pertanyaan itu',
    paragraphs: [
      'Aku hanya menjawab berdasarkan data lokal 267 kelurahan DKI Jakarta, data BI SHPR, tarif pajak DKI, dan mesin kalkulator ROI agar tidak ada angka karangan.',
      'Coba sebutkan nama kelurahan, bandingkan dua kelurahan, filter fasilitas/NJOP/banjir, atau masukkan harga properti untuk simulasi ROI.',
    ],
    followUps: getStarterPrompts(ctx),
    nextMemory: memory,
  };
}

export function createAsistenSession() {
  let memory = {};
  return {
    ask(query, ctx) {
      const res = answerQuestion(query, ctx, memory);
      if (res.nextMemory) memory = res.nextMemory;
      return res;
    },
    reset() {
      memory = {};
    },
    getStarterPrompts(ctx) {
      return getStarterPrompts(ctx);
    },
  };
}
