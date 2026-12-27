#!/usr/bin/env python3
"""Kawasan yang menyambung dan pengaruh yang berbeda di tiap wilayah.

1. Kawasan: Ward dengan syarat bertetangga pada lima ukuran yang sama dengan klaster K-Means.
   Hasilnya selalu satu hamparan utuh, tidak terpencar seperti K-Means.
2. MGWR: tiap faktor punya jangkauan (bandwidth) sendiri. Jangkauan kecil berarti pengaruhnya
   berubah dari satu wilayah ke wilayah lain, jangkauan besar berarti hampir sama di seluruh Jakarta.

Butuh numpy, scipy, scikit-learn, dan mgwr. MGWR memakan waktu sekitar 3 menit.
"""

from __future__ import annotations

import json
from collections import Counter
from itertools import product
from pathlib import Path

import numpy as np
from mgwr.gwr import GWR, MGWR
from mgwr.sel_bw import Sel_BW
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import connected_components
from sklearn.cluster import AgglomerativeClustering

DATA = Path(__file__).resolve().parent.parent / "docs" / "data"
N_KAWASAN = 8
MIN_ANGGOTA = 8

FAKTOR = [
    ("scbd", "Jarak ke SCBD"),
    ("stasiun", "Jarak ke stasiun"),
    ("mal", "Jarak ke mal"),
    ("rs", "Jarak ke rumah sakit"),
    ("belanja", "Toko dan tempat makan"),
    ("padat", "Kepadatan penduduk"),
    ("banjir", "Banjir tercatat"),
    ("tinggi", "Ketinggian"),
    ("hijau", "Ruang hijau"),
]


def baca(nama: str) -> dict:
    return json.loads((DATA / nama).read_text(encoding="utf-8"))


def baku(x: np.ndarray) -> np.ndarray:
    return (x - x.mean(0)) / x.std(0)


def ragam_dalam(z: np.ndarray) -> float:
    return float(((z - z.mean(0)) ** 2).sum())


def terjelaskan(z: np.ndarray, label: np.ndarray) -> float:
    return 1 - sum(ragam_dalam(z[label == j]) for j in np.unique(label)) / ragam_dalam(z)


def potongan(a: np.ndarray, label: np.ndarray) -> int:
    return sum(connected_components(csr_matrix(a[np.ix_(label == j, label == j)]))[0] for j in np.unique(label))


def kawasan(z: np.ndarray, a: np.ndarray, k: int) -> np.ndarray | None:
    """Ward bertetangga. Kawasan yang terlalu kecil digabung ke tetangga yang paling mirip."""
    for awal in range(k, k + 12):
        lab = AgglomerativeClustering(awal, connectivity=csr_matrix(a.astype(float))).fit_predict(z)
        while True:
            isi = np.bincount(lab)
            kecil = [j for j in range(len(isi)) if 0 < isi[j] < MIN_ANGGOTA]
            if not kecil:
                break
            j = min(kecil, key=lambda q: isi[q])
            anggota = np.where(lab == j)[0]
            sekitar = {lab[v] for q in anggota for v in np.where(a[q])[0]} - {j}
            lab[anggota] = min(sekitar, key=lambda q: ragam_dalam(z[(lab == q) | (lab == j)]) - ragam_dalam(z[lab == q]))
        lab = np.unique(lab, return_inverse=True)[1]
        if lab.max() + 1 == k:
            return lab
    return None


def warnai(lab: np.ndarray, a: np.ndarray, letak: np.ndarray, n_warna: int = 4) -> list[int]:
    """Empat warna untuk semua kawasan. Yang bersebelahan harus beda, yang sewarna dibuat sejauh mungkin."""
    k = lab.max() + 1
    jarak = np.sqrt(((letak[:, None] - letak[None]) ** 2).sum(2))
    antar = np.array([[0 if a[np.ix_(lab == i, lab == j)].any() else jarak[np.ix_(lab == i, lab == j)].min() for j in range(k)] for i in range(k)])
    terbaik = max(
        ((0, *c) for c in product(range(n_warna), repeat=k - 1)),
        key=lambda c: (min((antar[i, j] for i in range(k) for j in range(i) if c[i] == c[j]), default=99), [-v for v in c]),
    )
    if min((antar[i, j] for i in range(k) for j in range(i) if terbaik[i] == terbaik[j]), default=99) == 0:
        raise SystemExit("Empat warna tidak cukup untuk kawasan bersebelahan")
    return list(terbaik)


def moran(e: np.ndarray, w: np.ndarray) -> float:
    e = e - e.mean()
    return float(e @ (w @ e) / (e @ e))


def main() -> None:
    resmi = baca("official_context_jakarta.json")["kelurahan"]
    ling = baca("lingkungan_jakarta.json")["kelurahan"]
    transit = baca("transit_accessibility.json")["kelurahan"]
    fasilitas = baca("amenities_jakarta.json")["kelurahan"]
    bobot = baca("spatial_weights_jakarta.json")["kelurahan"]
    prop = {f["properties"]["kode_kel"]: f["properties"] for f in baca("kelurahan_jakarta.geojson")["features"]}
    kode = sorted(k for k in resmi if not k.startswith("31.01"))
    idx = {k: i for i, k in enumerate(kode)}
    n = len(kode)
    a = np.zeros((n, n), bool)
    for k, i in idx.items():
        for t, _, _ in bobot[k]["tetangga"]:
            if t in idx:
                a[i, idx[t]] = True
    w = a / a.sum(1, keepdims=True)

    # ---------------------------------------------------------------- Kawasan
    ukuran = np.array([[
        np.log(resmi[k]["nj"][2]), np.log(resmi[k]["nj"][3] / resmi[k]["nj"][1]), np.log(resmi[k]["pd"]),
        np.log1p(sum(resmi[k]["bj"])), transit[k]["d"],
    ] for k in kode], float)
    z = baku(ukuran)
    uji = []
    for k in range(4, 13):
        lab = kawasan(z, a, k)
        if lab is not None:
            uji.append({"k": k, "terjelaskan": round(terjelaskan(z, lab), 3), "terkecil": int(np.bincount(lab).min())})
    lab = kawasan(z, a, N_KAWASAN)
    assert potongan(a, lab) == N_KAWASAN
    kmeans = np.array([resmi[k]["k"] for k in kode])

    # Nomor 1 untuk kawasan dengan NJOP tengah tertinggi
    urut = sorted(range(N_KAWASAN), key=lambda j: -np.median(ukuran[lab == j, 0]))
    lab = np.array([urut.index(j) for j in lab])
    xy = np.array([[bobot[k]["lng"] * 111.32 * np.cos(np.radians(-6.2)), bobot[k]["lat"] * 110.57] for k in kode])
    warna = warnai(lab, a, xy)

    daftar = []
    for j in range(N_KAWASAN):
        i = np.where(lab == j)[0]
        kec = [nm for nm, _ in Counter(prop[kode[q]]["nama_kec"] for q in i).most_common(3)]
        letak = np.array([[bobot[kode[q]]["lng"], bobot[kode[q]]["lat"]] for q in i])
        # Label ditaruh pada anggota yang paling dekat ke titik tengah, jadi pasti jatuh di dalam kawasan
        pusat = letak[((letak - letak.mean(0)) ** 2).sum(1).argmin()]
        daftar.append({
            "nama": f"{kec[0]} dan {kec[1]}" if len(kec) > 1 else kec[0],
            "kecamatan": kec, "warna": warna[j], "n": len(i), "label": [round(float(v), 5) for v in pusat],
            "njop": int(np.median([resmi[kode[q]]["nj"][2] for q in i])),
            "padat": int(np.median([resmi[kode[q]]["pd"] for q in i])),
            "banjir": round(float(np.mean([sum(resmi[kode[q]]["bj"]) for q in i])), 1),
            "stasiun": round(float(np.median([transit[kode[q]]["d"] for q in i])), 1),
        })

    # ---------------------------------------------------------------- Pengaruh lokal
    y = baku(np.log([resmi[k]["nj"][2] for k in kode]))[:, None]
    x = baku(np.array([[
        np.log(bobot[k]["jarak_scbd_km"] + 0.1), np.log(transit[k]["d"] + 0.1), np.log(fasilitas[k]["d_ml"] + 0.1),
        np.log(fasilitas[k]["d_rs"] + 0.1), np.log1p(ling[k]["bl"] + ling[k]["mk"]), np.log(resmi[k]["pd"]),
        np.log1p(sum(resmi[k]["bj"])), ling[k]["el"], np.log1p(ling[k]["hj"]),
    ] for k in kode], float))

    zz = np.column_stack([np.ones(n), x])
    e = (y - zz @ np.linalg.lstsq(zz, y, rcond=None)[0]).ravel()
    p = zz.shape[1] + 1
    aicc = n * (np.log(2 * np.pi * (e @ e) / n) + 1) + 2 * p + 2 * p * (p + 1) / (n - p - 1)
    banding = [{"nama": "Regresi biasa", "aicc": round(float(aicc), 1), "r2": round(float(1 - e @ e / n), 3), "moran": round(moran(e, w), 3)}]
    gwr = GWR(xy, y, x, Sel_BW(xy, y, x).search()).fit()
    banding.append({"nama": "GWR, satu jangkauan", "aicc": round(float(gwr.aicc), 1), "r2": round(float(gwr.R2), 3), "moran": round(moran(gwr.resid_response.ravel(), w), 3)})
    pilih = Sel_BW(xy, y, x, multi=True)
    pilih.search()
    m = MGWR(xy, y, x, pilih).fit()
    banding.append({"nama": "MGWR, jangkauan per faktor", "aicc": round(float(m.aicc), 1), "r2": round(float(m.R2), 3), "moran": round(moran(m.resid_response.ravel(), w), 3)})
    if not m.aicc < gwr.aicc:
        raise SystemExit("MGWR tidak lebih baik dari GWR. Tinjau ulang analisisnya.")

    koef = m.params[:, 1:]
    jelas = m.filter_tvals()[:, 1:] != 0  # sudah dikoreksi untuk uji berulang (da Silva dan Fotheringham 2016)
    faktor = [{
        "kunci": kunci, "nama": nm, "jangkauan": int(pilih.bw[0][j + 1]), "n_jelas": int(jelas[:, j].sum()),
        "min": round(float(koef[:, j].min()), 2), "maks": round(float(koef[:, j].max()), 2),
    } for j, (kunci, nm) in enumerate(FAKTOR)]
    kuat = np.where(jelas, np.abs(koef), 0)
    kel = {k: {
        "kw": int(lab[i]),
        "fk": FAKTOR[int(kuat[i].argmax())][0] if kuat[i].max() > 0 else "tidak",
        "b": [round(float(v), 2) if jelas[i, j] else None for j, v in enumerate(koef[i])],
    } for i, k in enumerate(kode)}

    hasil = {
        "metadata": {
            "sumber": "Dihitung dari NJOP 2026, banjir, kepadatan, ketinggian, transit, fasilitas, dan toko yang sudah ada di repo",
            "tanggal_hitung": "2026-12-27",
            "cakupan_wilayah": "261 kelurahan daratan DKI Jakarta",
            "keterbatasan": "Batas kawasan bergantung pada metode dan ukuran yang dipakai. Pengaruh lokal adalah pola pada nilai pajak, bukan sebab akibat.",
            "satuan": {"b": "perubahan log NJOP dalam simpangan baku per satu simpangan baku faktor, urutan mengikuti faktor; null berarti tidak jelas"},
        },
        "kawasan": {
            "k": N_KAWASAN, "terjelaskan": round(terjelaskan(z, lab), 3), "uji_k": uji, "daftar": daftar,
            "kmeans": {"k": int(kmeans.max() + 1), "terjelaskan": round(terjelaskan(z, kmeans), 3), "potongan": int(potongan(a, kmeans))},
        },
        "banding": banding, "faktor": faktor, "kelurahan": kel,
    }
    out = DATA / "local_models_jakarta.json"
    out.write_text(json.dumps(hasil, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print("BERHASIL:", out)
    print(hasil["kawasan"]["uji_k"], hasil["kawasan"]["kmeans"], hasil["kawasan"]["terjelaskan"])
    for r in daftar + banding + faktor:
        print(r)
    print(Counter(v["fk"] for v in kel.values()))


if __name__ == "__main__":
    main()
