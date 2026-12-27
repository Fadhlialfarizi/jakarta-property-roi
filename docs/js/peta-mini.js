/**
 * Peta kecil tanpa interaksi untuk halaman di luar peta utama.
 * @param {HTMLCanvasElement} kanvas
 * @param {object} geojson batas kelurahan
 * @param {(kode: string) => string|null} warna
 * @param {object} [opsi] label: [{ teks, lng, lat }] ditulis di atas peta
 */
export function gambarPetaMini(kanvas, geojson, warna, { tepi = 12, garis = 0.7, label = [] } = {}) {
  const kotak = kanvas.getBoundingClientRect();
  if (!kotak.width || !kotak.height) return;
  const rasio = Math.min(window.devicePixelRatio || 1, 2);
  kanvas.width = Math.round(kotak.width * rasio);
  kanvas.height = Math.round(kotak.height * rasio);
  const g = kanvas.getContext('2d');
  g.scale(rasio, rasio);
  const fitur = geojson.features.filter((f) => f.properties.wilayah_id !== 'kep_seribu');
  const poligon = (f) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates);
  const nyata = Math.cos((6.2 * Math.PI) / 180);
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const f of fitur) for (const p of poligon(f)) for (const [x, y] of p[0]) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const skala = Math.min((kotak.width - tepi * 2) / ((x1 - x0) * nyata), (kotak.height - tepi * 2) / (y1 - y0));
  const gx = (kotak.width - (x1 - x0) * nyata * skala) / 2;
  const gy = (kotak.height - (y1 - y0) * skala) / 2;
  const gaya = getComputedStyle(kanvas);
  const [kosong, batas] = [gaya.getPropertyValue('--bg-3'), gaya.getPropertyValue('--bg-1')];
  for (const f of fitur) {
    g.beginPath();
    for (const p of poligon(f)) for (const cincin of p) {
      cincin.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](gx + (x - x0) * nyata * skala, gy + (y1 - y) * skala));
      g.closePath();
    }
    g.fillStyle = warna(f.properties.kode_kel) || kosong;
    g.fill('evenodd');
    g.strokeStyle = batas;
    g.lineWidth = garis;
    g.stroke();
  }
  g.font = `600 12px ${gaya.getPropertyValue('--font-sans')}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const l of label) {
    const [px, py] = [gx + (l.lng - x0) * nyata * skala, gy + (y1 - l.lat) * skala];
    g.beginPath();
    g.arc(px, py, 10, 0, Math.PI * 2);
    g.fillStyle = batas;
    g.fill();
    g.fillStyle = gaya.getPropertyValue('--text-1');
    g.fillText(l.teks, px, py + 0.5);
  }
}
