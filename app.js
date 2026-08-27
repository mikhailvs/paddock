import { toLocal, bearing, meanFix, length, area } from './geo.js';
const $ = id => document.getElementById(id);
const C = $('c'), X = C.getContext('2d');

// ---------- state ----------
let S, saveFailed = false;
try { S = JSON.parse(localStorage.paddock || 'null'); } catch { localStorage["paddock.bad"] = localStorage.paddock; saveFailed = 'CORRUPT DATA — kept as paddock.bad'; }
S ||= { origin: null, layers: [{ name: 'Layer 1', color: '#000', visible: true, features: [] }], cur: 0 };
const save = () => { try { localStorage.paddock = JSON.stringify(S); saveFailed = false; } catch { saveFailed = 'SAVE FAILED — export now'; } }; // ponytail: localStorage (~80k vertices); IDB if photos ever land
let view = { x: 0, y: 0, scale: 2 }; // px per metre, centre in local metres
let me = null;          // latest raw fix
let acq = null;         // acquisition in progress: {fixes:[]}
let draft = null;       // feature being drawn: {type:'line'|'poly'|'point', coords:[{lat,lon,acc}]}
let pendingAxis = false;
let remark = null;      // {f, k}: next Place replaces vertex k of feature f
let wake;

// ---------- geolocation: warm while visible, paused when hidden ----------
const onFix = p => { if (me && p.timestamp === me.t) return; me = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, t: p.timestamp }; if (acq) acq.fixes.push(me); draw(); };
// watchPosition goes quiet when you stand still, so poll for fresh fixes while acquiring
let poll; const pollOn = () => poll ??= setInterval(() => navigator.geolocation?.getCurrentPosition(onFix, () => {}, { enableHighAccuracy: true, maximumAge: 0, timeout: 900 }), 1000);
const pollOff = () => { clearInterval(poll); poll = null; };
if (location.search.includes('sim')) { // desktop testing: arrow keys walk, noise added
  const sim = { lat: 45, lon: 10 }; addEventListener('keydown', e => { const d = 2e-5; if (e.key === 'ArrowUp') sim.lat += d; if (e.key === 'ArrowDown') sim.lat -= d; if (e.key === 'ArrowLeft') sim.lon -= d; if (e.key === 'ArrowRight') sim.lon += d; });
  setInterval(() => onFix({ coords: { latitude: sim.lat + (Math.random() - .5) * 4e-5, longitude: sim.lon + (Math.random() - .5) * 4e-5, accuracy: 3 + Math.random() * 3 }, timestamp: Date.now() }), 1000);
} else {
  let w = null;
  const start = () => w ??= navigator.geolocation.watchPosition(onFix, e => $('pos').textContent = e.message, { enableHighAccuracy: true, maximumAge: 2000 });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { navigator.geolocation.clearWatch(w); w = null; wake?.release(); } else { start(); if (acq) wakeOn(); } });
  start();
}

// ---------- helpers ----------
const frame = () => S.origin || (me && { lat: me.lat, lon: me.lon, bearing: 90 });
const L = f => frame() ? toLocal(f.lat, f.lon, frame()) : { x: 0, y: 0 };
let follow = true; // view tracks me until the user pans; double-tap re-enables
const fmt = m => m < 1000 ? `${m.toFixed(m < 100 ? 1 : 0)} m` : `${(m / 1000).toFixed(2)} km`;
const fmtA = a => a < 10000 ? `${a.toFixed(0)} m²` : `${(a / 10000).toFixed(2)} ha`;
const layer = () => S.layers[S.cur];
const toast = m => { $('readout').textContent = m; setTimeout(draw, 1500); };

// ---------- acquisition (the core interaction) ----------
$('mark').onclick = async () => {
  if (acq) return place();
  if (!me) return toast('No GPS fix yet');
  acq = { fixes: [me], t0: Date.now(), view: { ...view } }; if (!location.search.includes('sim')) pollOn(); view.scale = Math.max(view.scale, 20); follow = true;
  $('mark').textContent = 'Place'; $('mark').classList.add('on'); $('cancel').hidden = false;
  wakeOn(); draw();
};
async function wakeOn() { try { wake = await navigator.wakeLock?.request('screen'); } catch {} }
function endAcq() { pollOff(); view.scale = acq.view.scale; acq = null; wake?.release(); wake = null; $('mark').textContent = 'Mark'; $('mark').classList.remove('on'); $('cancel').hidden = true; draw(); }
$('cancel').onclick = endAcq;
function place() {
  if (acq.fixes.length < 3 && Date.now() - acq.t0 < 4000) return toast('Hold still a few seconds');
  const f = meanFix(acq.fixes); endAcq();
  navigator.vibrate?.(60);
  if (!S.origin) { S.origin = { lat: f.lat, lon: f.lon, bearing: 90 }; save(); return draw(); }
  if (pendingAxis) { S.origin.bearing = bearing(S.origin, f); pendingAxis = false; save(); return draw(); }
  if (remark) { remark.f.coords[remark.k] = { lat: f.lat, lon: f.lon, acc: f.acc }; remark = null; save(); return draw(); }
  if (!draft) draft = { type: 'line', coords: [] };
  draft.coords.push({ lat: f.lat, lon: f.lon, acc: f.acc });
  draw();
}
$('close').onclick = () => { draft.type = 'poly'; finish(); };
$('done').onclick = finish;
function finish() {
  if (draft.coords.length === 1) draft.type = 'point';
  draft.name = { point: 'Point', line: 'Line', poly: 'Area' }[draft.type] + ' ' + (layer().features.length + 1);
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
  ...S.layers.map((l, i) => [`${i === S.cur ? '● ' : ''}${l.visible ? '' : '(hidden) '}${l.name}`, () => S.cur = i, 'wide']),
  ['+ New layer', () => { S.layers.push({ name: `Layer ${S.layers.length + 1}`, color: colors[S.layers.length % 5], visible: true, features: [] }); S.cur = S.layers.length - 1; }],
  ['Hide/show layer', () => layer().visible = !layer().visible],
  ['Undo last', () => draft ? draft.coords.pop() : layer().features.pop()],
  ['Set X axis', () => { pendingAxis = true; toast('Walk along the axis, then Mark'); }],
  ['Export GeoJSON', exportGeo], ['Import GeoJSON', importGeo],
  ['Reset origin', () => confirmSheet('Really reset origin? Features keep real positions.', () => S.origin = null), 'danger'],
  ['Wipe all', () => confirmSheet('Really delete everything?', () => { localStorage.removeItem("paddock"); location.reload(); }), 'danger'],
]);
function exportGeo() {
  const features = S.layers.flatMap(l => l.features.map(f => ({ type: 'Feature', properties: { name: f.name, layer: l.name, color: l.color, acc: f.coords.map(c => +c.acc.toFixed(1)) },
    geometry: f.type === 'point' ? { type: 'Point', coordinates: [f.coords[0].lon, f.coords[0].lat] }
      : f.type === 'line' ? { type: 'LineString', coordinates: f.coords.map(c => [c.lon, c.lat]) }
      : { type: 'Polygon', coordinates: [[...f.coords, f.coords[0]].map(c => [c.lon, c.lat])] } })));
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
        if (!l) layers.push(l = { name, color: f.properties?.color || '#06c', visible: true, features: [] });
        l.features.push({ type: t === 'Point' ? 'point' : t === 'LineString' ? 'line' : 'poly', name: f.properties?.name || '', coords: cs.map(([lon, lat], k) => ({ lat, lon, acc: f.properties?.acc?.[k] ?? 0 })) });
      }
    } catch { return toast('Not a GeoJSON file'); }
    S.layers = layers; S.origin = origin; save(); draw();
  }; i.click();
}

// ---------- pan / zoom ----------
const ptrs = new Map(); let lastD = 0;
let down;
C.onpointerdown = e => { ptrs.set(e.pointerId, e); C.setPointerCapture(e.pointerId); down = [e.clientX, e.clientY]; };
C.onpointerup = C.onpointercancel = e => { ptrs.delete(e.pointerId); lastD = 0; if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 8) hit(e.clientX, e.clientY); down = null; };
function hit(x, y) { // nearest vertex within 28px → edit sheet
  let best = null, bd = 28;
  for (const l of S.layers) if (l.visible) for (const f of l.features) f.coords.forEach((c, k) => { const [px, py] = Ppx(L(c)); const d = Math.hypot(px - x, py - y); if (d < bd) { bd = d; best = { l, f, k }; } });
  if (best) editSheet(best);
}
function editSheet({ l, f, k }) {
  const name = Object.assign(document.createElement('input'), { value: f.name, className: 'wide' });
  name.onchange = () => { f.name = name.value; save(); draw(); };
  open([
    name,
    [`Re-mark${f.type === 'point' ? '' : ' point ' + (k + 1)}: stand there, tap Mark`, () => remark = { f, k }, 'wide'],
    ...(f.type === 'point' ? [] : [[`Delete point ${k + 1}`, () => f.coords.splice(k, 1), 'danger']]),
    [`Delete ${f.name}`, () => l.features.splice(l.features.indexOf(f), 1), f.type === 'point' ? 'danger wide' : 'danger'],
    ...S.layers.filter(o => o !== l).map(o => [`Move to ${o.name}`, () => { l.features.splice(l.features.indexOf(f), 1); o.features.push(f); }]),
  ]);
}
C.onpointermove = e => {
  if (!ptrs.has(e.pointerId)) return; const prev = ptrs.get(e.pointerId); ptrs.set(e.pointerId, e);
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
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find(s => s * view.scale > 60) || 1000;
  X.lineWidth = 1; X.font = '12px system-ui'; X.fillStyle = '#888';
  for (let gx = Math.floor((view.x - W / 2 / view.scale) / step) * step; gx < view.x + W / 2 / view.scale; gx += step) { const [x] = P({ x: gx, y: 0 }); X.strokeStyle = gx ? '#ddd' : '#000'; X.beginPath(); X.moveTo(x, 0); X.lineTo(x, H); X.stroke(); X.fillText(gx, x + 2, H - 90); }
  for (let gy = Math.floor((view.y - H / 2 / view.scale) / step) * step; gy < view.y + H / 2 / view.scale; gy += step) { const [, y] = P({ x: 0, y: gy }); X.strokeStyle = gy ? '#ddd' : '#000'; X.beginPath(); X.moveTo(0, y); X.lineTo(W, y); X.stroke(); X.fillText(gy, 2, y - 2); }
  // features
  const path = (coords, closed, color, w) => { X.strokeStyle = color; X.lineWidth = w; X.beginPath(); coords.forEach((c, i) => X[i ? 'lineTo' : 'moveTo'](...P(L(c)))); if (closed) { X.closePath(); X.fillStyle = color + '22'; X.fill(); } X.stroke(); coords.forEach(c => { const [x, y] = P(L(c)); X.fillStyle = color; X.beginPath(); X.arc(x, y, 4, 0, 7); X.fill(); }); };
  for (const l of S.layers) if (l.visible) for (const f of l.features) {
    path(f.coords, f.type === 'poly', l.color, 3);
    if (f.name) { const [x, y] = P(L(f.coords[0])); X.fillStyle = l.color; X.font = 'bold 14px system-ui'; X.fillText(f.name, x + 8, y - 8); }
  }
  if (draft && !draft.coords.length) draft = null;
  if (draft) path(draft.coords, false, layer().color, 3);
  $('close').disabled = !draft || draft.coords.length < 3; $('done').disabled = !draft;
  if (S.origin) { const [x, y] = P({ x: 0, y: 0 }); X.strokeStyle = '#000'; X.lineWidth = 2; X.beginPath(); X.moveTo(x - 10, y); X.lineTo(x + 10, y); X.moveTo(x, y - 10); X.lineTo(x, y + 10); X.stroke(); }
  // me + accuracy
  if (me) {
    const [x, y] = P(L(me)); X.fillStyle = 'rgba(0,100,255,.15)'; X.beginPath(); X.arc(x, y, me.acc * view.scale, 0, 7); X.fill();
    X.fillStyle = '#06f'; X.beginPath(); X.arc(x, y, 6, 0, 7); X.fill();
  }
  // acquisition scatter + ring
  let hud = layer().name;
  if (acq) {
    const m = meanFix(acq.fixes), [mx, my] = P(L(m));
    {
      X.fillStyle = 'rgba(255,0,0,.5)'; for (const f of acq.fixes) { const [x, y] = P(L(f)); X.beginPath(); X.arc(x, y, 2.5, 0, 7); X.fill(); }
      X.strokeStyle = '#d00'; X.lineWidth = 2; X.beginPath(); X.arc(mx, my, Math.max(m.acc * view.scale, 6), 0, 7); X.stroke();
      X.beginPath(); X.arc(mx, my, 5, 0, 7); X.fill();
    }
    hud = `±${m.acc.toFixed(1)} m · ${m.n} fix${m.n === 1 ? '' : 'es'}`;
  } else if (draft) {
    const pts = draft.coords.map(L);
    hud = `${fmt(length(pts))}${pts.length > 2 ? ' · ' + fmtA(area(pts)) + ' if closed' : ''}`;
    if (me && pts.length) { const a = L(me), b = pts.at(-1); hud += ` · ${fmt(Math.hypot(a.x - b.x, a.y - b.y))} from last`; }
  } else if (!S.origin) hud = 'Stand at origin, tap Mark';
  else if (pendingAxis) hud = 'Walk along X axis, tap Mark';
  else if (remark) hud = `Stand at point ${remark.k + 1}, tap Mark`;
  $('readout').textContent = saveFailed || hud; $('readout').style.color = saveFailed ? '#d00' : '';
  $('pos').textContent = me ? (S.origin ? (p => `${p.x.toFixed(0)} E  ${p.y.toFixed(0)} N`)(L(me)) : 'fix ok') + ` ±${me.acc.toFixed(0)}` : 'no fix';
}
addEventListener('resize', draw); draw();
navigator.serviceWorker?.register('sw.js');
