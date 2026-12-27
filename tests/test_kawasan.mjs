import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { warnaKoefisien } from '../docs/js/kawasan.js';
import { FAKTOR_NAMA } from '../docs/js/layers.js';

const baca = (f) => JSON.parse(fs.readFileSync(new URL(`../docs/data/${f}.json`, import.meta.url)));
const data = baca('local_models_jakarta');
const bobot = baca('spatial_weights_jakarta').kelurahan;
const kode = Object.keys(data.kelurahan);
const kw = (k) => data.kelurahan[k]?.kw;

test('setiap kawasan adalah satu hamparan utuh dan jumlahnya pas', () => {
  assert.equal(kode.length, 261);
  data.kawasan.daftar.forEach((d, i) => {
    const anggota = kode.filter((k) => kw(k) === i);
    assert.equal(anggota.length, d.n);
    const lihat = new Set([anggota[0]]);
    const antre = [anggota[0]];
    while (antre.length) for (const [t] of bobot[antre.pop()].tetangga) if (kw(t) === i && !lihat.has(t)) { lihat.add(t); antre.push(t); }
    assert.equal(lihat.size, d.n, d.nama);
  });
});

test('kawasan bersebelahan tidak pernah berwarna sama, dan urut dari NJOP tertinggi', () => {
  const w = (i) => data.kawasan.daftar[i].warna;
  for (const k of kode) for (const [t] of bobot[k].tetangga) if (kw(t) !== undefined && kw(t) !== kw(k)) assert.notEqual(w(kw(k)), w(kw(t)));
  data.kawasan.daftar.forEach((d, i, a) => assert.ok(i === 0 || d.njop <= a[i - 1].njop));
});

test('faktor terkuat selalu faktor yang jelas dan paling besar', () => {
  for (const k of kode) {
    const { fk, b } = data.kelurahan[k];
    assert.ok(FAKTOR_NAMA[fk], fk);
    const besar = Math.max(...b.map((v) => Math.abs(v ?? 0)));
    if (fk === 'tidak') assert.equal(besar, 0);
    else assert.equal(Math.abs(b[data.faktor.findIndex((f) => f.kunci === fk)]), besar);
  }
});

test('warna koefisien membedakan arah dan mengosongkan yang tidak jelas', () => {
  assert.equal(warnaKoefisien(null, 1), null);
  assert.notEqual(warnaKoefisien(-0.9, 1), warnaKoefisien(0.9, 1));
  assert.notEqual(warnaKoefisien(-0.9, 1), warnaKoefisien(-0.1, 1));
});
