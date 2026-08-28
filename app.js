import { toLocal, fromLocal, bearing, meanFix, length, area, parseGGA, parseTraverse, traverse } from './geo.js';
const $ = id => document.getElementById(id);
const C = $('c'), X = C.getContext('2d');

// ---------- state ----------
let S, saveFailed = false;
try { S = JSON.parse(localStorage.paddock || 'null'); } catch { localStorage["paddock.bad"] = localStorage.paddock; saveFailed = 'CORRUPT DATA — kept as paddock.bad'; }
S ||= { origin: null, layers: [{ name: 'Layer 1', color: '#000', visible: true, features: [] }], cur: 0 };
const save = () => { areaCache = new Map(); try { localStorage.paddock = JSON.stringify(S); saveFailed = false; } catch { saveFailed = 'SAVE FAILED — export now'; } }; // ponytail: localStorage (~80k vertices); IDB if photos ever land
let view = { x: 0, y: 0, scale: 2 }; // px per metre, centre in local metres
let me = null, geoErr = null; // latest raw fix
let acq = null;         // acquisition in progress: {fixes:[]}
let draft = null;       // feature being drawn: {type:'line'|'poly'|'point', coords:[{lat,lon,acc}]}
let pendingAxis = false;
let remark = null;      // {f, k}: next Place replaces vertex k of feature f
let drag = null;        // {f, k} vertex being dragged (long-press)
let dimFrom = null;
let calibrating = false; // next tapped control point sets the session offset     // vertex coord: next tapped vertex completes a dimension
S.style ||= { color: '#000', alpha: 1, size: 2 }; // active style, MS-Paint style
let wake;

// ---------- geolocation: warm while visible, paused when hidden ----------
const recent = []; // rolling window of fixes, always on while visible — Mark uses what you already have
let ext = 0, fixType = ''; // last external (RTK bridge) fix time; while fresh, phone GPS is ignored
const onFix = p => { if (me && p.timestamp === me.t) return; if (!p.ext && Date.now() - ext < 3000) return; me = cal({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, alt: p.coords.altitude ?? undefined, t: p.timestamp }); recent.push(me); while (recent.length && me.t - recent[0].t > 15000) recent.shift(); if (acq) acq.fixes.push(me); draw(); };
// fixes from the window that are consistent with standing where you are now
const settled = () => { if (!me) return []; const k = Math.PI / 180 * 6371008.8, c = Math.cos(me.lat * Math.PI / 180); return recent.filter(f => Math.hypot((f.lat - me.lat) * k, (f.lon - me.lon) * k * c) <= Math.max(me.acc, 3)); };
// watchPosition goes quiet when you stand still, so poll for fresh fixes while acquiring
let poll; const pollOn = () => poll ??= setInterval(() => navigator.geolocation?.getCurrentPosition(onFix, () => {}, { enableHighAccuracy: true, maximumAge: 0, timeout: 900 }), 1000);
const pollOff = () => { clearInterval(poll); poll = null; };
if (location.search.includes('sim')) { // desktop testing: arrow keys walk, noise added
  const sim = { lat: 45, lon: 10 }; addEventListener('keydown', e => { const d = 2e-5; if (e.key === 'ArrowUp') sim.lat += d; if (e.key === 'ArrowDown') sim.lat -= d; if (e.key === 'ArrowLeft') sim.lon -= d; if (e.key === 'ArrowRight') sim.lon += d; });
  setInterval(() => onFix({ coords: { latitude: sim.lat + (Math.random() - .5) * 4e-5, longitude: sim.lon + (Math.random() - .5) * 4e-5, accuracy: 3 + Math.random() * 3 }, timestamp: Date.now() }), 1000);
} else {
  let w = null;
  const start = () => w ??= navigator.geolocation?.watchPosition(onFix, e => { geoErr = e.message; draw(); }, { enableHighAccuracy: true, maximumAge: 2000 });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { navigator.geolocation?.clearWatch(w); w = null; wake?.release(); pollOff(); } else { start(); pollOn(); if (acq) wakeOn(); } });
  if (!navigator.geolocation) geoErr = 'no GPS in this browser'; start(); pollOn();
}

// ---------- external receiver (bridge): $GGA over WebSocket, only reachable when served over http ----------
if (location.protocol === 'http:' && !location.search.includes('sim')) (function connect() {
  const s = new WebSocket(`ws://${location.host}/nmea`);
  s.onmessage = e => { const g = parseGGA(e.data); if (!g || g.acc === Infinity) return; ext = Date.now(); fixType = ['', 'GPS', 'DGPS', '', 'RTK', 'FLOAT'][g.q] || 'GPS'; onFix({ ext: true, timestamp: ext, coords: { latitude: g.lat, longitude: g.lon, accuracy: g.acc, altitude: g.alt } }); };
  s.onclose = () => setTimeout(connect, 2000);
})();
if (location.search.includes('sim')) window.__gga = line => { const g = parseGGA(line); if (g) { ext = Date.now(); fixType = ['', 'GPS', 'DGPS', '', 'RTK', 'FLOAT'][g.q]; onFix({ ext: true, timestamp: ext, coords: { latitude: g.lat, longitude: g.lon, accuracy: g.acc, altitude: g.alt } }); } };
// session calibration: constant offset (local metres) measured by standing on a control point
const cal = f => { const c = S.cal; if (!c || !S.origin) return f; const p = toLocal(f.lat, f.lon, S.origin); return { ...f, ...fromLocal(p.x + c.dx, p.y + c.dy, S.origin), alt: f.alt != null ? f.alt + (c.dz || 0) : f.alt }; };
const uncal = f => { const c = S.cal; if (!c || !S.origin) return f; const p = toLocal(f.lat, f.lon, S.origin); return { ...f, ...fromLocal(p.x - c.dx, p.y - c.dy, S.origin) }; };
// ---------- helpers ----------
const frame = () => S.origin || (me && { lat: me.lat, lon: me.lon, bearing: 90 });
const L = f => frame() ? toLocal(f.lat, f.lon, frame()) : { x: 0, y: 0 };
let follow = true; // view tracks me until the user pans; double-tap re-enables
const U = () => S.units === 'ft' ? 3.28084 : 1; // display unit per metre
const fmt = m => S.units !== 'ft' && m < 1 ? `${(m * 100).toFixed(0)} cm` : S.units === 'ft' ? (m *= U(), m < 1000 ? `${m.toFixed(m < 100 ? 1 : 0)} ft` : `${(m / 5280).toFixed(2)} mi`) : m < 1000 ? `${m.toFixed(m < 100 ? 1 : 0)} m` : `${(m / 1000).toFixed(2)} km`;
const fmtA = a => S.units === 'ft' ? (a < 2000 ? `${(a * 10.7639).toFixed(0)} ft²` : `${(a / 4046.86).toFixed(2)} ac`) : a < 10000 ? `${a.toFixed(0)} m²` : `${(a / 10000).toFixed(2)} ha`;
const layer = () => S.layers[S.cur];
const inPoly = (p, pts) => { let inside = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) if ((pts[i].y > p.y) !== (pts[j].y > p.y) && p.x < (pts[j].x - pts[i].x) * (p.y - pts[i].y) / (pts[j].y - pts[i].y) + pts[i].x) inside = !inside; return inside; };
const allHoles = () => S.layers.flatMap(l => l.features).filter(h => h.hole && h.type === 'poly');
const holesIn = f => allHoles().filter(h => h !== f && h.coords.every(c => inPoly(L(c), f.coords.map(L)))); // fully inside → GeoJSON inner ring
// Boolean area by rasterising: union of solids minus holes, counted in pixels. ponytail: ~15 cm/px at 150 m,
// error ≪ GPS error; a real clipper (martinez) only if someone needs exact geometry out.
const rasterArea = (solids, holes) => {
  const pts = solids.flatMap(f => f.coords.map(L)); if (!pts.length) return 0;
  const x0 = Math.min(...pts.map(p => p.x)), x1 = Math.max(...pts.map(p => p.x)), y0 = Math.min(...pts.map(p => p.y)), y1 = Math.max(...pts.map(p => p.y));
  const N = 1000, s = N / Math.max(x1 - x0, y1 - y0, 1), W = Math.ceil((x1 - x0) * s) + 2, H = Math.ceil((y1 - y0) * s) + 2;
  const c = new OffscreenCanvas(W, H), g = c.getContext('2d', { willReadFrequently: true });
  const trace = f => { g.beginPath(); f.coords.map(L).forEach((p, i) => g[i ? 'lineTo' : 'moveTo']((p.x - x0) * s + 1, (p.y - y0) * s + 1)); g.closePath(); g.fill(); };
  solids.forEach(trace); g.globalCompositeOperation = 'destination-out'; holes.forEach(trace);
  const d = g.getImageData(0, 0, W, H).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++;
  return n / (s * s);
};
let areaCache = new Map();
const netArea = f => { if (!areaCache.has(f)) areaCache.set(f, rasterArea([f], allHoles().filter(h => h !== f))); return areaCache.get(f); };
const layerArea = l => rasterArea(l.features.filter(f => f.type === 'poly' && !f.hole), allHoles());
const toast = m => { $('readout').textContent = m; setTimeout(draw, 1500); };

// ---------- acquisition (the core interaction) ----------
$('mark').onclick = async () => {
  if (acq) return place();
  if (!me) return toast('No GPS fix yet');
  const s = settled(); if (s.length >= 3) { acq = { fixes: s, view: { ...view } }; return place(); } // already settled here: one tap
  acq = { fixes: [me], t0: Date.now(), view: { ...view } }; view.scale = Math.max(view.scale, 20); follow = true;
  $('mark').textContent = 'Place'; $('mark').classList.add('on'); $('cancel').hidden = false;
  wakeOn(); draw();
};
async function wakeOn() { try { wake = await navigator.wakeLock?.request('screen'); } catch {} }
function endAcq() { view.scale = acq.view.scale; acq = null; wake?.release(); wake = null; $('mark').textContent = 'Mark'; $('mark').classList.remove('on'); $('cancel').hidden = true; draw(); }
$('cancel').onclick = endAcq;
function place() {
  if (acq.fixes.length < 3 && acq.t0 && Date.now() - acq.t0 < 4000) return toast('Hold still a few seconds');
  const f = meanFix(acq.fixes); endAcq();
  navigator.vibrate?.(60);
  if (!S.origin) { S.origin = { lat: f.lat, lon: f.lon, alt: f.alt, bearing: 90 }; save(); return draw(); }
  if (pendingAxis) { S.origin.bearing = bearing(S.origin, f); pendingAxis = false; save(); return draw(); }
  const v = { lat: f.lat, lon: f.lon, acc: f.acc, alt: f.alt };
  if (remark) { remark.f.coords[remark.k] = v; remark = null; save(); return draw(); }
  if (!draft) draft = { type: 'line', coords: [] };
  draft.coords.push(v);
  draw();
}
$('close').onclick = () => { draft.type = 'poly'; finish(); };
$('done').onclick = finish;
function finish() {
  if (draft.coords.length === 1) draft.type = 'point';
  draft.name = { point: 'Point', line: 'Line', poly: 'Area' }[draft.type] + ' ' + (layer().features.length + 1); draft.style = { ...S.style };
  layer().features.push(draft); draft = null; save(); draw();
}

// ---------- sheet menu (no native dialogs: gloves) ----------
const sheet = $('sheet'), box = sheet.firstElementChild;
sheet.onclick = e => { if (e.target === sheet) sheet.classList.remove('open'); };
function open(items) { // [label, fn, cls]
  box.innerHTML = '';
  for (const it of items) { if (it instanceof Node) { box.append(it); continue; } const [l, fn, cls] = it; const b = document.createElement('button'); b.textContent = l; b.className = cls || ''; b.onclick = () => { sheet.classList.remove('open'); fn?.(); save(); draw(); }; box.append(b); }
  sheet.classList.add('open');
}
const confirmSheet = (q, fn) => open([[q, fn, 'danger wide'], ['Keep', null, 'wide']]);
const colors = ['#000', '#d00', '#06c', '#080', '#a0a'];
$('menu').onclick = () => open([
  ...S.layers.map((l, i) => [`${i === S.cur ? '● ' : ''}${l.visible ? '' : '(hidden) '}${l.name}${l.features.some(f => f.type === 'poly' && !f.hole) ? ' · ' + fmtA(layerArea(l)) : ''}`, () => S.cur = i, 'wide']),
  ['+ New layer', () => { S.layers.push({ name: `Layer ${S.layers.length + 1}`, color: colors[S.layers.length % 5], visible: true, features: [] }); S.cur = S.layers.length - 1; }],
  ['Hide/show layer', () => layer().visible = !layer().visible],
  ['Undo last', () => draft ? draft.coords.pop() : layer().features.pop()],
  [S.units === 'ft' ? 'Units: feet' : 'Units: metres', () => S.units = S.units === 'ft' ? 'm' : 'ft'],
  [S.cal ? `Calibrated ${fmt(Math.hypot(S.cal.dx, S.cal.dy))} · redo` : 'Calibrate on a control point', () => { calibrating = true; toast('Stand on a ▲ point, then tap it'); }],
  ...(S.cal ? [['Clear calibration', () => { S.cal = null; recent.length = 0; }]] : []),
  ['Boundary from plat', () => setTimeout(platSheet)],
  ['Set X axis', () => { pendingAxis = true; toast('Walk along the axis, then Mark'); }],
  ['Export GeoJSON', exportGeo], ['Import GeoJSON', importGeo],
  ['Reset origin', () => confirmSheet('Really reset origin? Features keep real positions.', () => S.origin = null), 'danger'],
  ['Wipe all', () => confirmSheet('Really delete everything?', () => { Object.assign(S, { origin: null, layers: [{ name: 'Layer 1', color: '#000', visible: true, features: [] }], cur: 0 }); draft = null; }), 'danger'],
]);
function platSheet() {
  if (!S.origin) return toast('Set the origin on a corner pin first');
  const ta = Object.assign(document.createElement('textarea'), { placeholder: 'One side per line, from the origin pin, clockwise:\nN 42 15 30 E 312.40\nS 47 44 30 E 660.00\n… or "azimuth distance"', className: 'wide', rows: 6 });
  ta.style.cssText = 'grid-column:1/-1;font:16px monospace;min-height:160px;border:2px solid #000;border-radius:8px;padding:8px'; ta.value = S.plat || '';
  open([ta, [`Draw boundary (distances in ${S.units === 'ft' ? 'feet' : 'metres'})`, () => {
    try {
      const { pts, closure } = traverse(parseTraverse(ta.value)); S.plat = ta.value; const u = 1 / U();
      const coords = pts.map(p => ({ ...fromLocal(p.x * u, p.y * u, { ...S.origin, bearing: 90 }), acc: 0, plat: true }));
      const old = layer().features.findIndex(f => f.plat); const feat = { type: 'poly', name: 'Boundary', plat: true, dim: true, style: { color: '#000', alpha: 1, size: 3 }, coords };
      old >= 0 ? layer().features.splice(old, 1, feat) : layer().features.push(feat);
      toast(`Boundary drawn · closure ${fmt(closure * u)}`);
    } catch (e) { toast(e.message); }
  }, 'wide']]);
}
function exportGeo() {
  const features = S.layers.flatMap(l => l.features.map(f => ({ type: 'Feature', properties: { name: f.name, layer: l.name, layerColor: l.color, kind: f.type, hole: f.hole, adj: f.coords.map(c => !!c.adj), ctrl: f.coords.map(c => !!c.ctrl), plat: f.plat, alt: f.coords.map(c => c.alt ?? null), style: f.style, dim: f.dim, acc: f.coords.map(c => +(c.acc ?? 0).toFixed(1)) },
    geometry: f.type === 'point' ? { type: 'Point', coordinates: [f.coords[0].lon, f.coords[0].lat, ...(f.coords[0].alt != null ? [f.coords[0].alt] : [])] }
      : f.type !== 'poly' ? { type: 'LineString', coordinates: f.coords.map(c => [c.lon, c.lat]) }
      : { type: 'Polygon', coordinates: [f, ...(f.hole ? [] : holesIn(f))].map(p => [...p.coords, p.coords[0]].map(c => [c.lon, c.lat])) } })));
  const blob = new Blob([JSON.stringify({ type: 'FeatureCollection', origin: S.origin, features }, null, 1)], { type: 'application/geo+json' });
  Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'paddock.geojson' }).click();
}
function importGeo() {
  const i = Object.assign(document.createElement('input'), { type: 'file', accept: '.geojson,.json' });
  i.onchange = async () => {
    if (!i.files[0]) return;
    const layers = structuredClone(S.layers); let origin = S.origin; // build, then commit atomically
    try {
      const g = JSON.parse(await i.files[0].text()); if (g.origin && !origin) origin = g.origin;
      for (const f of g.features) {
        const t = f.geometry.type, cs = t === 'Point' ? [f.geometry.coordinates] : t === 'LineString' ? f.geometry.coordinates : t === 'Polygon' ? f.geometry.coordinates[0].slice(0, -1) : null;
        if (!cs?.length || !cs.every(c => Number.isFinite(c?.[0]) && Number.isFinite(c?.[1]))) continue;
        const name = f.properties?.layer || 'Imported'; let l = layers.find(l => l.name === name);
        if (!l) layers.push(l = { name, color: f.properties?.layerColor || '#06c', visible: true, features: [] });
        if (t === 'Polygon' && !f.properties?.kind) for (const ring of f.geometry.coordinates.slice(1)) l.features.push({ type: 'poly', name: '', hole: true, coords: ring.slice(0, -1).map(([lon, lat]) => ({ lat, lon, acc: 0 })) });
        l.features.push({ type: f.properties?.kind === 'dim' ? 'dim' : t === 'Point' ? 'point' : t === 'LineString' ? 'line' : 'poly', name: f.properties?.name || '', style: f.properties?.style && { color: '#000', alpha: 1, size: 2, ...f.properties.style }, dim: !!f.properties?.dim, hole: !!f.properties?.hole, plat: !!f.properties?.plat, coords: cs.map(([lon, lat, z], k) => ({ lat, lon, acc: f.properties?.acc?.[k] ?? 0, adj: !!f.properties?.adj?.[k], ctrl: !!f.properties?.ctrl?.[k], alt: f.properties?.alt?.[k] ?? z })) });
      }
    } catch { return toast('Not a GeoJSON file'); }
    S.layers = layers; S.origin = origin; save(); draw();
  }; i.click();
}

// ---------- pan / zoom ----------
const ptrs = new Map(); let lastD = 0;
let down, multi = false, press;
C.onpointerdown = e => {
  ptrs.set(e.pointerId, e); C.setPointerCapture(e.pointerId); down = [e.clientX, e.clientY]; if (ptrs.size > 1) multi = true;
  clearTimeout(press); press = setTimeout(() => { if (ptrs.size === 1 && down) { const v = nearestVertex(e.clientX, e.clientY); if (v) { drag = v; navigator.vibrate?.(30); draw(); } } }, 400);
};
C.onpointerup = C.onpointercancel = e => {
  clearTimeout(press); ptrs.delete(e.pointerId); lastD = 0;
  if (drag) { moveTo(drag, e.clientX, e.clientY); drag = null; snapped = null; save(); draw(); down = null; return; }
  if (!ptrs.size) { if (!multi && down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 8) hit(e.clientX, e.clientY); multi = false; } down = null;
};
let snapped = null; // px of current snap target, for the ring
function snap(d, x, y) { // gentle: other vertices within 20px, else nearest point on any other segment within 12px
  let best = null, bd = 20;
  const feats = S.layers.filter(l => l.visible).flatMap(l => l.features);
  for (const f of feats) f.coords.forEach((c, k) => { if (f === d.f && k === d.k) return; const [px, py] = Ppx(L(c)); const dd = Math.hypot(px - x, py - y); if (dd < bd) { bd = dd; best = [px, py]; } });
  if (best) return best;
  bd = 12;
  for (const f of feats) if (f.type !== 'point') { const P = f.coords.map(c => Ppx(L(c))), n = P.length; for (let i = 0; i < (f.type === 'poly' ? n : n - 1); i++) { const j = (i + 1) % n; if (f === d.f && (i === d.k || j === d.k)) continue; const [ax, ay] = P[i], [bx, by] = P[j]; const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1))); const qx = ax + t * (bx - ax), qy = ay + t * (by - ay), dd = Math.hypot(qx - x, qy - y); if (dd < bd) { bd = dd; best = [qx, qy]; } } }
  return best;
}
const moveTo = (d, x, y) => { snapped = snap(d, x, y); if (snapped) [x, y] = snapped; d.f.coords[d.k] = { ...fromLocal(view.x + (x - innerWidth / 2) / view.scale, view.y - (y - innerHeight / 2) / view.scale, S.origin), acc: 0, adj: true }; areaCache = new Map(); };
function nearestVertex(x, y) {
  let best = null, bd = 28;
  for (const l of S.layers) if (l.visible) for (const f of l.features) f.coords.forEach((c, k) => { const [px, py] = Ppx(L(c)); const d = Math.hypot(px - x, py - y); if (d < bd) { bd = d; best = { l, f, k }; } });
  return best;
}
function hit(x, y) { // vertex (28px) > segment (16px) > inside area → edit sheet
  const best = nearestVertex(x, y), vis = S.layers.filter(l => l.visible);
  if (calibrating) { calibrating = false; if (!best?.f.coords[best.k]?.ctrl) return toast('Tap a control point (▲)');
    const s = settled().filter(f => Date.now() - f.t < 6000); if (s.length < 3) return toast('Stand still a few seconds first');
    const m = uncal(meanFix(s)), raw = L(m), want = L(best.f.coords[best.k]);
    S.cal = { dx: want.x - raw.x, dy: want.y - raw.y, dz: m.alt != null && best.f.coords[best.k].alt != null ? best.f.coords[best.k].alt - m.alt : 0, t: Date.now() };
    recent.length = 0; save(); return toast(`Calibrated: ${fmt(Math.hypot(S.cal.dx, S.cal.dy))} offset`); }
  if (dimFrom) { const c = best?.f.coords[best.k]; if (c && c !== dimFrom) { layer().features.push({ type: 'dim', name: '', coords: [{ ...dimFrom }, { ...c }], style: { ...S.style } }); save(); } dimFrom = null; return draw(); }
  if (best) return editSheet(best);
  const segD = (p, a, b) => { const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1))); return Math.hypot(p[0] - a[0] - t * (b[0] - a[0]), p[1] - a[1] - t * (b[1] - a[1])); };
  for (const l of vis) for (const f of l.features) {
    const P = f.coords.map(c => Ppx(L(c))), n = P.length, closed = f.type === 'poly';
    for (let i = 0; i < (closed ? n : n - 1); i++) if (segD([x, y], P[i], P[(i + 1) % n]) < 16) return editSheet({ l, f, k: i });
    if (closed) { let inside = false; for (let i = 0, j = n - 1; i < n; j = i++) if ((P[i][1] > y) !== (P[j][1] > y) && x < (P[j][0] - P[i][0]) * (y - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) inside = !inside; if (inside) return editSheet({ l, f, k: null }); }
  }
}
const COLORS = ['#000', '#d00', '#e80', '#cc0', '#080', '#06c', '#a0a', '#888'];
function styleSheet(target) { // target = feature or S (active)
  const st = target.style; const sw = (label, key, vals, fmt) => vals.map(v => [fmt(v), () => st[key] = v, (st[key] === v ? 'on' : '') + ' ' + (key === 'color' ? 'swatch' : '')]);
  const items = [...sw('c', 'color', COLORS, c => ''), ...sw('s', 'size', [1, 2, 3], v => ['Small', 'Medium', 'Large'][v - 1]), ...sw('a', 'alpha', [.25, .5, 1], v => `${v * 100}% opaque`)];
  open(items); [...box.children].slice(0, COLORS.length).forEach((b, i) => { b.style.background = COLORS[i]; b.style.borderColor = st.color === COLORS[i] ? '#06f' : '#fff'; });
}
$('style').onclick = () => styleSheet(S);
function editSheet({ l, f, k }) {
  const name = Object.assign(document.createElement('input'), { value: f.name, className: 'wide' });
  name.onchange = () => { f.name = name.value; save(); draw(); };
  f.style ||= { color: l.color, alpha: 1, size: 2 };
  const pos = k === null ? [] : ['x', 'y'].map(ax => { const p = L(f.coords[k]); const i = Object.assign(document.createElement('input'), { type: 'number', step: 'any', value: (p[ax] * U()).toFixed(1), placeholder: ax === 'x' ? 'E' : 'N', className: 'half' });
    i.onchange = () => { const q = L(f.coords[k]); q[ax] = +i.value / U(); f.coords[k] = { ...fromLocal(q.x, q.y, S.origin), acc: 0, adj: true }; save(); draw(); }; return i; });
  open([
    name, ...pos,
    ['Style…', () => setTimeout(() => styleSheet(f)), f.type === 'point' ? '' : 'wide'],
    ...(f.type === 'line' || f.type === 'poly' ? [[f.dim ? 'Hide lengths' : 'Show lengths', () => f.dim = !f.dim]] : []),
    ...(f.type === 'poly' ? [[f.hole ? 'Make solid' : 'Make hole (subtract)', () => f.hole = !f.hole]] : []),
    ...(k === null ? [] : [[f.coords[k].ctrl ? 'Unset control point' : 'Set as control point ▲', () => f.coords[k].ctrl = !f.coords[k].ctrl]]),
    ...(f.type === 'dim' || k === null ? [] : [['Measure from this point', () => { dimFrom = f.coords[k]; toast('Now tap another point'); }, 'wide']]),
    ...(k === null ? [] : [[`Re-mark${f.type === 'point' ? '' : ' point ' + (k + 1)}: stand there, tap Mark`, () => remark = { f, k }, 'wide']]),
    ...(f.type === 'point' || f.type === 'dim' || k === null ? [] : [[`Delete point ${k + 1}`, () => { f.coords.splice(k, 1); if (f.type === 'poly' && f.coords.length < 3) f.type = 'line'; if (f.coords.length < 2) f.type = 'point'; }, 'danger']]),
    [`Delete ${f.name}`, () => l.features.splice(l.features.indexOf(f), 1), f.type === 'point' ? 'danger wide' : 'danger'],
    ...S.layers.filter(o => o !== l).map(o => [`Move to ${o.name}`, () => { l.features.splice(l.features.indexOf(f), 1); o.features.push(f); }]),
  ]);
}
C.onpointermove = e => {
  if (!ptrs.has(e.pointerId)) return; const prev = ptrs.get(e.pointerId); ptrs.set(e.pointerId, e);
  if (drag) { moveTo(drag, e.clientX, e.clientY); return draw(); }
  if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 8) clearTimeout(press);
  follow = false;
  if (ptrs.size === 1) { view.x -= (e.clientX - prev.clientX) / view.scale; view.y += (e.clientY - prev.clientY) / view.scale; }
  else { const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); if (lastD) view.scale *= d / lastD; lastD = d; }
  draw();
};
C.onwheel = e => { view.scale *= e.deltaY < 0 ? 1.15 : 1 / 1.15; draw(); };
C.ondblclick = () => { follow = true; draw(); };

// ---------- render ----------
const Ppx = p => [innerWidth / 2 + (p.x - view.x) * view.scale, innerHeight / 2 - (p.y - view.y) * view.scale];
function draw() {
  const dpr = devicePixelRatio || 1;
  if (C.width !== innerWidth * dpr) { C.width = innerWidth * dpr; C.height = innerHeight * dpr; }
  X.setTransform(dpr, 0, 0, dpr, 0, 0); const W = innerWidth, H = innerHeight;
  const P = Ppx;
  if (follow && me) { const p = L(me); view.x = p.x; view.y = p.y; }
  X.clearRect(0, 0, W, H);
  // grid
  const stepD = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].find(s => s / U() * view.scale > 60) || 5000, step = stepD / U();
  X.lineWidth = 1; X.font = '12px system-ui'; X.fillStyle = '#888';
  for (let gx = Math.floor((view.x - W / 2 / view.scale) / step) * step; gx < view.x + W / 2 / view.scale; gx += step) { const [x] = P({ x: gx, y: 0 }); X.strokeStyle = gx ? '#ddd' : '#000'; X.beginPath(); X.moveTo(x, 0); X.lineTo(x, H); X.stroke(); X.fillText(Math.round(gx * U()), x + 2, H - 90); }
  for (let gy = Math.floor((view.y - H / 2 / view.scale) / step) * step; gy < view.y + H / 2 / view.scale; gy += step) { const [, y] = P({ x: 0, y: gy }); X.strokeStyle = gy ? '#ddd' : '#000'; X.beginPath(); X.moveTo(0, y); X.lineTo(W, y); X.stroke(); X.fillText(Math.round(gy * U()), 2, y - 2); }
  // features
  const label = (t, x, y, color) => { X.font = 'bold 14px system-ui'; const w = X.measureText(t).width; X.fillStyle = 'rgba(255,255,255,.8)'; X.fillRect(x - 3, y - 13, w + 6, 17); X.fillStyle = color; X.fillText(t, x, y); };
  const path = (coords, closed, st, dim, hole) => {
    const { color, alpha, size } = st, w = size * 2, r = size * 2 + 1;
    X.globalAlpha = closed ? 1 : alpha; X.strokeStyle = color; X.lineWidth = w;
    if (dim || hole) X.setLineDash([6, 4]);
    X.beginPath(); coords.forEach((c, i) => X[i ? 'lineTo' : 'moveTo'](...P(L(c)))); if (closed) { X.closePath(); X.globalAlpha = hole ? .85 : alpha * .3; X.fillStyle = hole ? '#fff' : color; X.fill(); X.globalAlpha = 1; } X.stroke(); X.setLineDash([]);
    coords.forEach(c => { const [x, y] = P(L(c)); X.fillStyle = c.adj ? '#fff' : color; X.beginPath(); if (c.ctrl) { X.moveTo(x, y - r - 4); X.lineTo(x + r + 3, y + r); X.lineTo(x - r - 3, y + r); X.closePath(); } else if (c.plat) X.rect(x - r, y - r, 2 * r, 2 * r); else X.arc(x, y, dim ? 3 : r, 0, 7); X.fill(); if (c.adj || c.ctrl) { X.lineWidth = 2; X.stroke(); } });
    X.globalAlpha = 1;
  };
  const feats = S.layers.filter(l => l.visible).flatMap(l => l.features.map(f => [l, f])).sort((a, b) => !!a[1].hole - !!b[1].hole); // holes on top
  for (const [l, f] of feats) path(f.coords, f.type === 'poly', f.style || { color: l.color, alpha: 1, size: 2 }, f.type === 'dim', f.hole);
  for (const [l, f] of feats) { // labels after all shapes so fills never cover them
    const st = f.style || { color: l.color, alpha: 1, size: 2 };
    const pts = f.coords.map(L);
    if (f.type === 'dim' || f.dim) { const n = pts.length; for (let i = 0; i < (f.type === 'poly' ? n : n - 1); i++) { const a = pts[i], b = pts[(i + 1) % n]; const [x, y] = P({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }); if (Math.hypot(a.x - b.x, a.y - b.y) * view.scale > 50) label(fmt(Math.hypot(a.x - b.x, a.y - b.y)), x + 4, y - 4, st.color); } }
    if (f.dim && f.type === 'poly') { const c = pts.reduce((s, p) => ({ x: s.x + p.x / pts.length, y: s.y + p.y / pts.length }), { x: 0, y: 0 }); const [x, y] = P(c); label((f.hole ? '−' : '') + fmtA(f.hole ? area(pts) : netArea(f)), x - 20, y + 5, st.color); }
    if (f.name) { const [x, y] = P(pts[0]); label(f.name, x + 8, y - 8, st.color); }
  }
  if (draft && !draft.coords.length) draft = null;
  if (draft) path(draft.coords, false, S.style, false);
  if (drag && snapped) { X.strokeStyle = '#06f'; X.lineWidth = 2; X.beginPath(); X.arc(snapped[0], snapped[1], 14, 0, 7); X.stroke(); }
  if (dimFrom) { const [x, y] = P(L(dimFrom)); X.strokeStyle = '#06f'; X.lineWidth = 2; X.beginPath(); X.arc(x, y, 12, 0, 7); X.stroke(); }
  $('close').disabled = !draft || draft.coords.length < 3; $('done').disabled = !draft;
  $('style').style.background = S.style.color; $('style').style.opacity = S.style.alpha;
  if (S.origin) { const [x, y] = P({ x: 0, y: 0 }); X.strokeStyle = '#000'; X.lineWidth = 2; X.beginPath(); X.moveTo(x - 10, y); X.lineTo(x + 10, y); X.moveTo(x, y - 10); X.lineTo(x, y + 10); X.stroke(); }
  // me + accuracy
  if (me) {
    const [x, y] = P(L(me)); X.fillStyle = 'rgba(0,100,255,.15)'; X.beginPath(); X.arc(x, y, me.acc * view.scale, 0, 7); X.fill();
    X.fillStyle = '#06f'; X.beginPath(); X.arc(x, y, 6, 0, 7); X.fill();
  }
  // acquisition scatter + ring
  const rdy = settled(); let hud = layer().name + (me && !acq ? ` · ${rdy.length >= 3 ? 'ready' : 'settling'} ±${fmt(rdy.length ? meanFix(rdy).acc : me.acc)}` : '');
  if (acq) {
    const m = meanFix(acq.fixes), [mx, my] = P(L(m));
    {
      X.fillStyle = 'rgba(255,0,0,.5)'; for (const f of acq.fixes) { const [x, y] = P(L(f)); X.beginPath(); X.arc(x, y, 2.5, 0, 7); X.fill(); }
      X.strokeStyle = '#d00'; X.lineWidth = 2; X.beginPath(); X.arc(mx, my, Math.max(m.acc * view.scale, 6), 0, 7); X.stroke();
      X.beginPath(); X.arc(mx, my, 5, 0, 7); X.fill();
    }
    hud = `±${fmt(m.acc)} · ${m.n} fix${m.n === 1 ? '' : 'es'}`;
  } else if (draft) {
    const pts = draft.coords.map(L);
    hud = `${fmt(length(pts))}${pts.length > 2 ? ' · ' + fmtA(area(pts)) + ' if closed' : ''}`;
    if (me && pts.length) { const a = L(me), b = pts.at(-1); hud += ` · ${fmt(Math.hypot(a.x - b.x, a.y - b.y))} from last`; }
  } else if (!S.origin) hud = `Stand at origin, tap Mark${me ? ` · ${rdy.length >= 3 ? 'ready' : 'settling'}` : ''}`;
  else if (pendingAxis) hud = 'Walk along X axis, tap Mark';
  else if (remark) hud = `Stand at point ${remark.k + 1}, tap Mark`;
  else if (dimFrom) hud = 'Tap another point to measure';
  else if (calibrating) hud = 'Stand on a ▲ control point, tap it';
  if (drag) { const p = L(drag.f.coords[drag.k]); hud = `moving · ${(p.x * U()).toFixed(1)} E ${(p.y * U()).toFixed(1)} N`; }
  $('readout').textContent = saveFailed || hud; $('readout').style.color = saveFailed ? '#d00' : '';
  const z0 = S.origin?.alt; $('pos').textContent = me ? (S.origin ? (p => `${(p.x * U()).toFixed(0)} E  ${(p.y * U()).toFixed(0)} N${me.alt != null && z0 != null ? `  ${((me.alt - z0) * U()).toFixed(1)} Z` : ''}`)(L(me)) : 'fix ok') + ` ±${fmt(me.acc)}` + (Date.now() - ext < 3000 ? ` ${fixType}` : '') : (geoErr || 'no fix');
}
if (location.search.includes('sim')) window.__paddock = { S, view: () => view, px: c => Ppx(L(c)), net: netArea, layerArea };
addEventListener('resize', draw); draw();
navigator.serviceWorker?.register('sw.js').catch(() => {}); // no SW over plain http (bridge) — fine, the bridge is the cache
