import test from 'node:test';
import assert from 'node:assert/strict';
import { angkaEn, terjemahkan } from '../docs/js/bahasa.js';
import { KAMUS } from '../docs/js/kamus-en.js';

const en = (s) => terjemahkan(s, KAMUS);

test('angka Indonesia berubah ke format Inggris, termasuk satuan rupiah', () => {
  assert.equal(angkaEn('Rp 7,5 jt/m²'), 'Rp 7.5M/m²');
  assert.equal(angkaEn('Rp 1,50 M'), 'Rp 1.50B');
  assert.equal(angkaEn('Rp 12.571.884'), 'Rp 12,571,884');
  assert.equal(angkaEn('1.234,56 dan 0,65'), '1,234.56 dan 0.65');
  assert.equal(angkaEn('CC BY 4.0, 2026-12-26'), 'CC BY 4.0, 2026-12-26');
});

test('satu entri kamus berlaku untuk semua angka, dan spasi di ujung bertahan', () => {
  assert.equal(en('99,9 kali nilai tengah Jakarta.'), '99.9 times the Jakarta median.');
  assert.equal(en(' per tahun '), ' per year ');
  assert.equal(en('2.000 sim.'), '2,000 runs');
});

test('pola bertingkat tidak mengubah angka dua kali', () => {
  assert.equal(en('Tengah: 19.264 jiwa/km²'), 'Median: 19,264 people/km²');
  assert.equal(en('Tengah: Rp 35,2 jt/m²'), 'Median: Rp 35.2M/m²');
  assert.equal(en('Sebaran belanja & makan'), 'Distribution of shops & food');
  assert.equal(en('NJOP Menteng 5,8 kali Penjaringan. Menteng lebih dekat ke SCBD, dan ruang hijaunya lebih luas.'), 'NJOP in Menteng is 5.8 times that of Penjaringan. Menteng is closer to SCBD, and has more green space.');
});

test('teks yang tidak dikenal dibiarkan apa adanya', () => {
  assert.equal(en('Kebayoran Baru'), 'Kebayoran Baru');
});

test('setiap # di terjemahan punya pasangan angka pada teks aslinya', () => {
  for (const [id, terjemahan] of Object.entries(KAMUS.tetap)) {
    const ada = (id.match(/#/g) || []).length;
    const urut = (terjemahan.match(/#(?!\d)/g) || []).length;
    assert.ok(urut <= ada, id);
    assert.ok(!terjemahan.includes('—'), id);
  }
});
