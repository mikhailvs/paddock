// Pure geometry. WGS84 in, local metres out. Property-scale (<10 km) so a
// tangent-plane equirectangular projection is far below GPS error.
const R = 6371008.8;
export function toLocal(lat, lon, origin) {
  const k = Math.PI / 180;
  const e = (lon - origin.lon) * k * R * Math.cos(origin.lat * k);
  const n = (lat - origin.lat) * k * R;
  const a = ((origin.bearing ?? 90) - 90) * k; // +x points along bearing (default east)
  return { x: e * Math.cos(a) - n * Math.sin(a), y: e * Math.sin(a) + n * Math.cos(a) };
}
export function fromLocal(x, y, origin) { // inverse of toLocal
  const k = Math.PI / 180, a = -((origin.bearing ?? 90) - 90) * k;
  const e = x * Math.cos(a) - y * Math.sin(a), n = x * Math.sin(a) + y * Math.cos(a);
  return { lat: origin.lat + n / (k * R), lon: origin.lon + e / (k * R * Math.cos(origin.lat * k)) };
}
export function bearing(from, to) { // degrees clockwise from north, from→to
  const k = Math.PI / 180;
  const e = (to.lon - from.lon) * Math.cos(from.lat * k), n = to.lat - from.lat;
  return ((Math.atan2(e, n) / k) + 360) % 360;
}
// Inverse-variance weighted mean of fixes {lat,lon,acc}. Reported acc is the
// HONEST floor: max(best device-reported acc, observed scatter). Averaging
// autocorrelated phone GPS buys little, so we don't claim it does.
export function meanFix(fixes) {
  let w = 0, lat = 0, lon = 0;
  for (const f of fixes) { const wi = 1 / Math.max(f.acc, 1) ** 2; w += wi; lat += wi * f.lat; lon += wi * f.lon; }
  lat /= w; lon /= w;
  const k = Math.PI / 180 * 6371008.8, c = Math.cos(lat * Math.PI / 180);
  const scatter = Math.sqrt(fixes.reduce((s, f) => s + ((f.lat - lat) * k) ** 2 + ((f.lon - lon) * k * c) ** 2, 0) / fixes.length);
  const alts = fixes.filter(f => f.alt != null); const alt = alts.length ? alts.reduce((s, f) => s + f.alt, 0) / alts.length : undefined;
  return { lat, lon, alt, acc: Math.max(Math.min(...fixes.map(f => f.acc)), scatter), scatter, n: fixes.length };
}
export function length(pts, closed) {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  if (closed && pts.length > 2) s += Math.hypot(pts[0].x - pts.at(-1).x, pts[0].y - pts.at(-1).y);
  return s;
}
export function area(pts) { // shoelace, planar in local frame
  let s = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; s += a.x * b.y - b.x * a.y; }
  return Math.abs(s) / 2;
}
// NMEA $..GGA → {lat, lon, alt, acc, q, sats}. acc from fix quality (RTK fixed 2 cm,
// float 30 cm, DGPS 1 m, autonomous ~2.5 m × HDOP). Returns null for anything else.
export function parseGGA(line) {
  const f = line.trim().split('*')[0].split(',');
  if (!/^\$G.GGA$/.test(f[0]) || !f[2] || !f[4]) return null;
  const dm = (s, neg) => (Math.floor(+s / 100) + (+s % 100) / 60) * (neg ? -1 : 1);
  const q = +f[6], hdop = +f[8] || 1;
  return { lat: dm(f[2], f[3] === 'S'), lon: dm(f[4], f[5] === 'W'), alt: +f[9], q, sats: +f[7],
    acc: q === 4 ? 0.02 : q === 5 ? 0.3 : q === 2 ? 1 : q >= 1 ? 2.5 * hdop : Infinity };
}
