import { toLocal, fromLocal, bearing, meanFix, length, area } from './geo.js';
const eq = (a, b, tol, m) => { if (Math.abs(a - b) > tol) throw new Error(`${m}: ${a} vs ${b}`); };
const o = { lat: 45, lon: 10 };
// 0.001° lat ≈ 111.2 m north
eq(toLocal(45.001, 10, o).y, 111.2, 0.2, 'north');
eq(toLocal(45.001, 10, o).x, 0, 1e-6, 'north x');
// 0.001° lon at 45° ≈ 78.6 m east
eq(toLocal(45, 10.001, o).x, 78.6, 0.2, 'east');
// bearing 0 ⇒ north is +x, so east becomes -y
const p = toLocal(45, 10.001, { ...o, bearing: 0 });
eq(p.x, 0, 1e-6, "rotated x"); eq(p.y, -78.6, 0.2, "rotated y");
eq(bearing({ lat: 45, lon: 10 }, { lat: 45, lon: 10.001 }), 90, 0.01, 'bearing east');
eq(bearing({ lat: 45, lon: 10 }, { lat: 45.001, lon: 10 }), 0, 0.01, 'bearing north');
const m = meanFix([{ lat: 45, lon: 10, acc: 4 }, { lat: 45.00001, lon: 10, acc: 4 }, { lat: 45.00002, lon: 10, acc: 4 }, { lat: 45.00003, lon: 10, acc: 4 }]);
eq(m.lat, 45.000015, 1e-9, 'mean lat'); eq(m.acc, 4, 0.01, 'acc never below best fix');
const s = meanFix([{ lat: 45, lon: 10, acc: 3 }, { lat: 45.0002, lon: 10, acc: 3 }]);
eq(s.scatter, 11.1, 0.1, 'scatter'); eq(s.acc, 11.1, 0.1, 'scatter dominates');
const sq = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
eq(area(sq), 100, 1e-9, 'area'); eq(length(sq, true), 40, 1e-9, 'perimeter'); eq(length(sq, false), 30, 1e-9, 'length');
const ob = { lat: 45, lon: 10, bearing: 30 }, q = toLocal(45.0007, 10.0011, ob), back = fromLocal(q.x, q.y, ob);
eq(back.lat, 45.0007, 1e-9, 'inverse lat'); eq(back.lon, 10.0011, 1e-9, 'inverse lon');
console.log('ok');
