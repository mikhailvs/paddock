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
import { parseGGA } from './geo.js';
const g = parseGGA('$GNGGA,123519.00,4807.038,N,01131.000,E,4,12,0.9,545.4,M,46.9,M,,*47');
eq(g.lat, 48.1173, 1e-6, 'gga lat'); eq(g.lon, 11.5166667, 1e-6, 'gga lon'); eq(g.alt, 545.4, 1e-9, 'gga alt'); eq(g.acc, 0.02, 1e-9, 'rtk fixed acc'); eq(g.sats, 12, 0, 'sats');
eq(parseGGA('$GPGGA,1,3000.0,S,05000.0,W,1,5,2.0,10,M,,M,,*00').lat, -30, 1e-9, 'south'); eq(parseGGA('$GPGGA,1,3000.0,S,05000.0,W,1,5,2.0,10,M,,M,,*00').acc, 5, 1e-9, 'gps acc = 2.5*hdop');
if (parseGGA('$GNRMC,1,A,4807.038,N,01131.000,E,0,0,1,,,*00') !== null) throw new Error('rmc should be null');
if (parseGGA('$GNGGA,1,,,,,0,0,,,M,,M,,*00') !== null) throw new Error('no fix should be null');
console.log('ok gga');
import { parseTraverse, traverse } from './geo.js';
const legs = parseTraverse(`N 0 0 0 E 100\nS 90 0 0 E 50\nS 0 0 0 W 100\nN 90 W 50`);
eq(legs[1].az, 90, 1e-9, 'S90E = 90'); eq(legs[2].az, 180, 1e-9, 'S0W = 180'); eq(legs[3].az, 270, 1e-9, 'N90W = 270');
const t = traverse(legs); eq(t.pts.length, 4, 0, '4 corners'); eq(t.closure, 0, 1e-9, 'closes'); eq(t.pts[2].x, 50, 1e-9, 'corner x'); eq(t.pts[2].y, 100, 1e-9, 'corner y');
eq(parseTraverse('N42°15\'30" E 312.40')[0].az, 42.258333, 1e-6, 'dms'); eq(parseTraverse('123.5 312.4')[0].az, 123.5, 1e-9, 'azimuth form');
eq(traverse(parseTraverse('N 0 E 100\nS 0 W 90')).closure, 10, 1e-9, 'closure error');
console.log('ok traverse');
