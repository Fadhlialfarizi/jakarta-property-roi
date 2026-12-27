#!/usr/bin/env python3
"""Model spasial NJOP: seberapa besar nilai tanah satu kelurahan ikut tetangganya.

Masukan : docs/data/{official_context,lingkungan,transit_accessibility,amenities,spatial_weights}_jakarta.json
Keluaran: docs/data/spatial_models_jakarta.json

y adalah log NJOP median 2026 di 261 kelurahan daratan. Model yang dibandingkan:
  OLS  y = Xb + e
  SAR  y = pWy + Xb + e              (nilai tetangga ikut menentukan)
  SEM  y = Xb + u, u = lWu + e       (pola tersisa di residual)
  SDM  y = pWy + Xb + WXt + e        (nilai dan ciri tetangga ikut menentukan)
Semua model spasial ditaksir dengan maximum likelihood. Butuh numpy dan scipy.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from scipy import stats
from scipy.optimize import minimize_scalar

DATA = Path(__file__).resolve().parent.parent / "docs" / "data"
SEED = 2026
N_SIMULASI = 5000
N_BLOK = 10

# kunci dan nama di dashboard; semua distandarkan, jadi pengaruhnya per satu simpangan baku
PENJELAS = [
    ("scbd", "Jauh dari SCBD"),
    ("stasiun", "Jauh dari stasiun"),
    ("mal", "Jauh dari mal"),
    ("rs", "Jauh dari rumah sakit"),
    ("belanja", "Banyak toko dan tempat makan"),
    ("padat", "Padat penduduk"),
    ("banjir", "Sering tercatat banjir"),
    ("tinggi", "Dataran lebih tinggi"),
    ("hijau", "Banyak ruang hijau"),
]


def baca(nama: str) -> dict:
    return json.loads((DATA / nama).read_text(encoding="utf-8"))


def muat() -> tuple[list[str], np.ndarray, np.ndarray, np.ndarray, dict]:
    resmi = baca("official_context_jakarta.json")["kelurahan"]
    ling = baca("lingkungan_jakarta.json")["kelurahan"]
    transit = baca("transit_accessibility.json")["kelurahan"]
    fasilitas = baca("amenities_jakarta.json")["kelurahan"]
    bobot = baca("spatial_weights_jakarta.json")["kelurahan"]
    kode = sorted(k for k in resmi if not k.startswith("31.01"))
    y = np.log([resmi[k]["nj"][2] for k in kode])
    x = np.array([[
        np.log(bobot[k]["jarak_scbd_km"] + 0.1),
        np.log(transit[k]["d"] + 0.1),
        np.log(fasilitas[k]["d_ml"] + 0.1),
        np.log(fasilitas[k]["d_rs"] + 0.1),
        np.log1p(ling[k]["bl"] + ling[k]["mk"]),
        np.log(resmi[k]["pd"]),
        np.log1p(sum(resmi[k]["bj"])),
        ling[k]["el"],
        np.log1p(ling[k]["hj"]),
    ] for k in kode], float)
    x = (x - x.mean(0)) / x.std(0)
    lat = np.array([bobot[k]["lat"] for k in kode])
    lng = np.array([bobot[k]["lng"] for k in kode])
    xy = np.column_stack([lng * 111.32 * np.cos(np.radians(-6.2)), lat * 110.57])
    return kode, y, x, xy, bobot


# ---------------------------------------------------------------- Matriks bobot

def baris(w: np.ndarray) -> np.ndarray:
    return w / np.maximum(w.sum(1, keepdims=True), 1e-12)


def w_queen(kode: list[str], bobot: dict) -> np.ndarray:
    idx = {k: i for i, k in enumerate(kode)}
    w = np.zeros((len(kode), len(kode)))
    for k, i in idx.items():
        for t, _, _ in bobot[k]["tetangga"]:
            if t in idx:
                w[i, idx[t]] = 1
    if not np.array_equal(w, w.T) or (w.sum(1) == 0).any():
        raise SystemExit("Matriks tetangga tidak simetris atau ada kelurahan tanpa tetangga")
    return baris(w)


def w_knn(d: np.ndarray, k: int) -> np.ndarray:
    w = np.zeros_like(d)
    for i in range(len(d)):
        w[i, np.argsort(d[i])[1:k + 1]] = 1
    return baris(w)


def w_jarak(d: np.ndarray, batas: float) -> np.ndarray:
    """Kebalikan jarak sampai `batas` km. Batas dipilih agar semua punya tetangga."""
    w = np.where((d > 0) & (d <= batas), 1 / np.maximum(d, 0.1), 0)
    return baris(w)


# ---------------------------------------------------------------- Taksiran

def kuadrat_terkecil(y: np.ndarray, z: np.ndarray) -> np.ndarray:
    return np.linalg.lstsq(z, y, rcond=None)[0]


def ols(y, x):
    z = np.column_stack([np.ones(len(y)), x])
    b = kuadrat_terkecil(y, z)
    e = y - z @ b
    n, k = z.shape
    s2 = e @ e / n
    ll = -n / 2 * (np.log(2 * np.pi * s2) + 1)
    v = np.linalg.inv(z.T @ z) * (e @ e / (n - k))
    return {"b": b, "e": e, "s2": s2, "ll": ll, "k": k + 1, "v": v, "z": z}


def ml_spasial(y, x, w, jenis: str):
    """SAR, SDM, atau SEM lewat log likelihood terkonsentrasi."""
    n = len(y)
    z = np.column_stack([np.ones(n), x] + ([w @ x] if jenis == "SDM" else []))
    eig = np.linalg.eigvals(w)
    wy, wz = w @ y, w @ z

    def bagian(r):
        if jenis == "SEM":
            ys, zs = y - r * wy, z - r * wz
        else:
            ys, zs = y - r * wy, z
        b = kuadrat_terkecil(ys, zs)
        e = ys - zs @ b
        return b, e

    def negll(r):
        _, e = bagian(r)
        s2 = e @ e / n
        return n / 2 * (np.log(2 * np.pi * s2) + 1) - np.log(np.abs(1 - r * eig)).sum()

    bawah = 1 / eig.real.min() + 1e-6
    r = minimize_scalar(negll, bounds=(bawah, 1 - 1e-6), method="bounded", options={"xatol": 1e-10}).x
    b, e = bagian(r)
    s2 = e @ e / n
    # Matriks informasi (Anselin 1988): urutan b, r, s2
    a = np.eye(n) - r * w
    g = w @ np.linalg.inv(a)
    kz = z.shape[1]
    info = np.zeros((kz + 2, kz + 2))
    if jenis == "SEM":
        zs = z - r * wz
        info[:kz, :kz] = zs.T @ zs / s2
        info[kz, kz] = np.trace(g @ g) + np.trace(g.T @ g)
    else:
        gzb = g @ z @ b
        info[:kz, :kz] = z.T @ z / s2
        info[:kz, kz] = info[kz, :kz] = z.T @ gzb / s2
        info[kz, kz] = np.trace(g @ g) + np.trace(g.T @ g) + gzb @ gzb / s2
    info[kz, kz + 1] = info[kz + 1, kz] = np.trace(g) / s2
    info[kz + 1, kz + 1] = n / (2 * s2 * s2)
    v = np.linalg.inv(info)
    return {"b": b, "r": r, "e": e, "s2": s2, "ll": -negll(r), "k": kz + 2, "v": v, "z": z}


def ringkas(m) -> tuple[float, float]:
    n = len(m["e"])
    return 2 * m["k"] - 2 * m["ll"], m["k"] * np.log(n) - 2 * m["ll"]


def moran(e, w, rng=None, n_perm=999):
    e = e - e.mean()
    i = float(e @ (w @ e) / (e @ e))
    if rng is None:
        return i, None
    sim = np.empty(n_perm)
    for s in range(n_perm):
        p = rng.permutation(e)
        sim[s] = p @ (w @ p) / (e @ e)
    ei = -1 / (len(e) - 1)
    return i, float((np.sum(np.abs(sim - ei) >= abs(i - ei)) + 1) / (n_perm + 1))


def uji_lm(y, x, w):
    """Lagrange Multiplier dan versi robust (Anselin dkk. 1996)."""
    m = ols(y, x)
    n, z, e = len(y), m["z"], m["e"]
    s2 = m["s2"]
    t = np.trace(w.T @ w + w @ w)
    wzb = w @ z @ m["b"]
    mx = wzb - z @ kuadrat_terkecil(wzb, z)
    j = (mx @ mx + t * s2) / (n * s2)
    de, dl = e @ (w @ e) / s2, e @ (w @ y) / s2
    h = {
        "lm_galat": de ** 2 / t,
        "lm_lag": dl ** 2 / (n * j),
        "lm_galat_robust": (de - t / (n * j) * dl) ** 2 / (t * (1 - t / (n * j))),
        "lm_lag_robust": (dl - de) ** 2 / (n * j - t),
    }
    return {k: {"nilai": round(float(v), 2), "p": float(stats.chi2.sf(v, 1))} for k, v in h.items()}


def dampak(m, w, jenis: str, p: int, rng):
    """Dampak langsung, limpahan ke tetangga, dan total (LeSage dan Pace 2009), dengan simulasi koefisien."""
    n = len(w)
    eig, vec = np.linalg.eig(w)
    inv = np.linalg.inv(vec)
    # diag(V f(L) V^-1) dirata-ratakan, jadi satu simulasi cukup dihitung dari nilai eigen
    bobot_i = (vec * inv.T).sum(0) / n

    def hitung(b, r):
        f = 1 / (1 - r * eig)
        d0, d1 = (bobot_i @ f).real, (bobot_i @ (f * eig)).real
        t = b[1:p + 1]
        th = b[p + 1:2 * p + 1] if jenis == "SDM" else np.zeros(p)
        langsung = d0 * t + d1 * th
        total = (t + th) / (1 - r)
        return langsung, total - langsung, total

    kz = len(m["b"])
    pusat = hitung(m["b"], m["r"])
    teta = rng.multivariate_normal(np.append(m["b"], m["r"]), m["v"][:kz + 1, :kz + 1], N_SIMULASI)
    teta = teta[np.abs(teta[:, -1]) < 0.999]
    sim = np.array([hitung(t[:-1], t[-1]) for t in teta])
    lo, hi = np.percentile(sim, [2.5, 97.5], axis=0)
    return pusat, lo, hi


# ---------------------------------------------------------------- Validasi silang

def kriging_residual(e, d_latih, d_uji):
    """Ordinary kriging dengan variogram eksponensial yang ditaksir dari residual latih."""
    iu = np.triu_indices(len(e), 1)
    h, g = d_latih[iu], 0.5 * (e[iu[0]] - e[iu[1]]) ** 2
    tepi = np.linspace(0, 10, 13)
    tengah, semi, cacah = [], [], []
    for a, b in zip(tepi[:-1], tepi[1:]):
        m = (h > a) & (h <= b)
        if m.sum() > 20:
            tengah.append(h[m].mean()); semi.append(g[m].mean()); cacah.append(m.sum())
    tengah, semi, cacah = map(np.array, (tengah, semi, cacah))
    terbaik = None
    for jangkau in np.linspace(0.5, 8, 31):
        a = np.column_stack([np.ones_like(tengah), 1 - np.exp(-tengah / jangkau)])
        akar = np.sqrt(cacah)
        c = kuadrat_terkecil(semi * akar, a * akar[:, None])
        if c[0] < 0:
            c = np.array([0, kuadrat_terkecil(semi * akar, a[:, 1:] * akar[:, None])[0]])
        if c[1] <= 0:
            continue
        sse = (cacah * (semi - a @ c) ** 2).sum()
        if terbaik is None or sse < terbaik[0]:
            terbaik = (sse, c, jangkau)
    if terbaik is None:
        return np.zeros(len(d_uji))
    _, (nugget, sill), jangkau = terbaik
    gam = lambda q: np.where(q > 0, nugget + sill * (1 - np.exp(-q / jangkau)), 0)
    n = len(e)
    a = np.ones((n + 1, n + 1)); a[:n, :n] = gam(d_latih); a[n, n] = 0
    b = np.ones((n + 1, len(d_uji))); b[:n] = gam(d_uji).T
    return np.linalg.solve(a, b)[:n].T @ e


def prediksi_spasial(jenis, y, x, w, latih, uji):
    """Prediksi luar sampel: tetangga di data latih dipakai, tetangga di data uji ditebak bersama."""
    wl = w[np.ix_(latih, latih)]
    skala = np.maximum(wl.sum(1, keepdims=True), 1e-12)
    m = ml_spasial(y[latih], x[latih], wl / skala, jenis)
    z = np.column_stack([np.ones(len(y)), x] + ([w @ x] if jenis == "SDM" else []))
    mu, r = z @ m["b"], m["r"]
    a = np.eye(len(y)) - r * w
    tren = mu if jenis == "SEM" else np.linalg.solve(a, mu)
    # Prediktor terbaik: harapan bersyarat pada nilai latih yang diketahui
    q = a.T @ a
    return tren[uji] - np.linalg.solve(q[np.ix_(uji, uji)], q[np.ix_(uji, latih)] @ (y[latih] - tren[latih]))


def blok_wilayah(xy, rng):
    """K-means pada koordinat menghasilkan blok kelurahan yang berdekatan."""
    terbaik = None
    for _ in range(20):
        c = xy[rng.choice(len(xy), N_BLOK, replace=False)]
        for _ in range(100):
            lab = ((xy[:, None] - c) ** 2).sum(2).argmin(1)
            baru = np.array([xy[lab == j].mean(0) if (lab == j).any() else c[j] for j in range(N_BLOK)])
            if np.allclose(baru, c):
                break
            c = baru
        sse = ((xy - c[lab]) ** 2).sum()
        if terbaik is None or sse < terbaik[0]:
            terbaik = (sse, lab)
    return terbaik[1]


def validasi(y, x, w, d, lipatan):
    duga = {k: np.empty(len(y)) for k in ("OLS", "SAR", "SEM", "SDM", "KRIGING")}
    for f in np.unique(lipatan):
        uji, latih = np.where(lipatan == f)[0], np.where(lipatan != f)[0]
        m = ols(y[latih], x[latih])
        tren = np.column_stack([np.ones(len(uji)), x[uji]]) @ m["b"]
        duga["OLS"][uji] = tren
        duga["KRIGING"][uji] = tren + kriging_residual(m["e"], d[np.ix_(latih, latih)], d[np.ix_(uji, latih)])
        for j in ("SAR", "SEM", "SDM"):
            duga[j][uji] = prediksi_spasial(j, y, x, w, latih, uji)
    sst = ((y - y.mean()) ** 2).sum()
    return {k: 1 - ((y - v) ** 2).sum() / sst for k, v in duga.items()}


def bulat(v, n=4) -> float:
    return round(float(v), n)


def main() -> None:
    rng = np.random.default_rng(SEED)
    kode, y, x, xy, bobot = muat()
    n, p = x.shape
    d = np.sqrt(((xy[:, None] - xy[None]) ** 2).sum(2))
    w = w_queen(kode, bobot)
    model = {"OLS": ols(y, x), **{j: ml_spasial(y, x, w, j) for j in ("SAR", "SEM", "SDM")}}
    sdm = model["SDM"]

    acak = [validasi(y, x, w, d, rng.permutation(np.arange(n) % 10)) for _ in range(10)]
    blok = [validasi(y, x, w, d, blok_wilayah(xy, rng)) for _ in range(10)]
    nama = {
        "OLS": "Regresi biasa",
        "KRIGING": "Regresi + kriging residual",
        "SEM": "Spatial error (SEM)",
        "SAR": "Spatial lag (SAR)",
        "SDM": "Spatial Durbin (SDM)",
    }
    banding = []
    for k, nm in nama.items():
        baris_model = {"kunci": k, "nama": nm, "aic": None, "bic": None, "moran": None, "moran_p": None}
        if k in model:
            aic, bic = ringkas(model[k])
            i, pv = moran(model[k]["e"], w, rng)
            baris_model |= {"aic": bulat(aic, 1), "bic": bulat(bic, 1), "moran": bulat(i, 3), "moran_p": bulat(pv, 3)}
        baris_model["r2_acak"] = bulat(np.mean([a[k] for a in acak]), 3)
        baris_model["r2_blok"] = bulat(np.mean([a[k] for a in blok]), 3)
        baris_model["r2_blok_sd"] = bulat(np.std([a[k] for a in blok], ddof=1), 3)
        banding.append(baris_model)

    # SDM dipakai kalau kedua penyederhanaannya ditolak (LeSage dan Pace 2009, Elhorst 2010)
    lr = {}
    for k in ("SAR", "SEM"):
        nilai = 2 * (sdm["ll"] - model[k]["ll"])
        lr[f"sdm_lawan_{k.lower()}"] = {"lr": bulat(nilai, 2), "df": p, "p": float(f"{stats.chi2.sf(nilai, p):.3g}")}
        if stats.chi2.sf(nilai, p) >= 0.05:
            raise SystemExit(f"SDM tidak lebih baik dari {k}. Tinjau ulang model yang dipakai dashboard.")

    pusat, lo, hi = dampak(sdm, w, "SDM", p, rng)
    daftar_dampak = [{
        "kunci": kunci, "nama": nm,
        **{bagian: [bulat(v[t][q]) for v in (pusat, lo, hi)] for t, bagian in enumerate(("langsung", "sekitar", "total"))},
    } for q, (kunci, nm) in enumerate(PENJELAS)]

    matriks = {
        "Berbatasan langsung (Queen)": w,
        "4 terdekat": w_knn(d, 4),
        "6 terdekat": w_knn(d, 6),
        "8 terdekat": w_knn(d, 8),
        "Dalam 3 km, makin dekat makin kuat": w_jarak(d, 3),
    }
    kepekaan = []
    for nm, ww in matriks.items():
        if (ww.sum(1) == 0).any():
            raise SystemExit(f"Ada kelurahan tanpa tetangga pada matriks {nm}")
        s = ml_spasial(y, x, ww, "SDM")
        kepekaan.append({
            "nama": nm, "moran_njop": bulat(moran(y, ww)[0], 3), "moran_regresi": bulat(moran(model["OLS"]["e"], ww)[0], 3),
            "rho": bulat(s["r"], 3), "aic": bulat(ringkas(s)[0], 1), "moran_sdm": bulat(moran(s["e"], ww)[0], 3),
        })

    # Urai log NJOP tiap kelurahan: rata-rata Jakarta + ciri sendiri + tetangga + sisa
    b, t = sdm["b"][1:p + 1], sdm["b"][p + 1:]
    sendiri = x @ b
    sekitar = sdm["r"] * (w @ y) + (w @ x) @ t
    sekitar -= sekitar.mean()
    sisa = sdm["e"]
    assert np.allclose(sendiri + sekitar + sisa, y - y.mean())
    persen = lambda v: bulat((np.exp(v) - 1) * 100, 1)
    kel = {k: {"ci": persen(sendiri[i]), "tg": persen(sekitar[i]), "ss": persen(sisa[i])} for i, k in enumerate(kode)}

    hasil = {
        "metadata": {
            "sumber": "Dihitung dari NJOP 2026, banjir, kepadatan, ketinggian, transit, fasilitas, dan toko yang sudah ada di repo",
            "tanggal_hitung": "2026-12-27",
            "cakupan_wilayah": "261 kelurahan daratan DKI Jakarta",
            "metode": "Spatial Durbin Model, maximum likelihood, tetangga Queen dinormalisasi per baris",
            "keterbatasan": "NJOP ditetapkan per zona oleh pemerintah, jadi sebagian kemiripan antartetangga bisa berasal dari cara penetapannya. Model menunjukkan pola, bukan sebab akibat, dan tidak menilai harga pasar.",
            "satuan": {"ci": "persen dari rata-rata Jakarta karena ciri kelurahan sendiri", "tg": "persen dari rata-rata Jakarta karena nilai dan ciri tetangga", "ss": "persen NJOP di atas atau di bawah perkiraan model"},
        },
        "n": n,
        "rho": bulat(sdm["r"]),
        "rho_se": bulat(np.sqrt(sdm["v"][len(sdm["b"]), len(sdm["b"])])),
        "rata_njop": round(float(np.exp(y.mean()))),
        "r2_sdm": bulat(1 - (sisa @ sisa) / ((y - y.mean()) ** 2).sum(), 3),
        "moran_njop": bulat(moran(y, w)[0], 3),
        "banding": banding,
        "uji": {**lr, **uji_lm(y, x, w)},
        "dampak": daftar_dampak,
        "bobot": kepekaan,
        "kelurahan": kel,
    }
    out = DATA / "spatial_models_jakarta.json"
    out.write_text(json.dumps(hasil, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"BERHASIL: {out} | rho {hasil['rho']}")
    for r in banding:
        print(r)


if __name__ == "__main__":
    main()
