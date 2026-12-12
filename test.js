const assert = require('assert');
const B = require('./engine.js');
const demoRoad = require('./demo.js');
const at = (x, y) => [30 + y / 111195, 78 + x / (111195 * Math.cos(30 * Math.PI / 180))];
let n = 0;
const test = (name, fn) => { fn(); n++; console.log('ok', name); };

function circle(R) {
  const pts = [];
  for (let x = -300; x < 0; x += 10) pts.push(at(x, 0));
  for (let a = 0; a <= 90; a += 5) pts.push(at(R * Math.sin(a * Math.PI / 180), R * (1 - Math.cos(a * Math.PI / 180))));
  for (let y = R + 10; y < R + 300; y += 10) pts.push(at(R, y));
  return pts;
}

test('straight road has no bends', () => {
  const pts = []; for (let x = 0; x <= 1000; x += 50) pts.push(at(x, 0));
  assert.strictEqual(B.analyse(pts).bends.length, 0);
});
for (const R of [25, 40, 60]) test(`recovers a ${R} m radius within 15%`, () => {
  const bend = B.analyse(circle(R)).bends.find(b => b.travel === 'A to B');
  assert(bend, 'bend not found');
  assert(Math.abs(bend.radius - R) / R < 0.15, `got ${bend.radius}`);
  assert.strictEqual(bend.dir, 'left');
});
test('same bend turns the other way on the return trip', () => {
  assert.strictEqual(B.analyse(circle(40)).bends.find(b => b.travel === 'B to A').dir, 'right');
});
test('speed formula matches V = sqrt(127 R (e + f))', () => {
  assert(Math.abs(B.safeSpeed(100, { e: 0.07, f: 0.15 }) - 52.86) < 0.01);
});
test('warning distance is reaction plus braking', () => {
  const d = B.warningDistance(60, 30, B.DEFAULTS);
  assert(Math.abs(d - (60 / 3.6 * 2.5 + ((60 / 3.6) ** 2 - (30 / 3.6) ** 2) / (2 * 9.81 * 0.35))) < 1e-9);
});
test('a bend straight after a hairpin is not a surprise', () => {
  const r = B.analyse(demoRoad()).bends.filter(b => b.travel === 'A to B');
  assert(r.every(b => b.arrive <= 60));
  assert(r.some(b => b.arrive < 55), 'recovery speed never applied');
});
test('stitches ways that share a node', () => {
  const g = a => a.map(p => ({ lat: p, lon: 0 }));
  const roads = B.stitch([
    { type: 'way', id: 1, nodes: [1, 2], geometry: g([1, 2]), tags: { ref: 'NH7' } },
    { type: 'way', id: 2, nodes: [3, 2], geometry: g([3, 2]), tags: { ref: 'NH7' } }
  ]);
  assert.strictEqual(roads.length, 1);
  assert.strictEqual(roads[0].pts.length, 3);
});
test('reads GPX track points', () => {
  assert.deepStrictEqual(B.parseGPX('<trkpt lat="30.1" lon="78.2"></trkpt>'), [[30.1, 78.2]]);
});
test('tolerates empty and duplicate input', () => {
  assert.strictEqual(B.analyse([]).bends.length, 0);
  assert.strictEqual(B.analyse([[30, 78], [30, 78]]).bends.length, 0);
});
const one = () => B.analyse(circle(40)).bends.find(b => b.travel === 'A to B');
test('downhill lengthens the warning distance, uphill never shortens it', () => {
  const b = one();
  assert(B.refine(b, { grade: -0.08 }).warn > b.warn);
  assert.strictEqual(B.refine(b, { grade: 0.08 }).warn, b.warn);
});
test('wet road lowers the bend speed', () => {
  assert(B.analyse(circle(40), B.WET).bends[0].safe < one().safe);
});
test('wrong-way banking lowers the bend speed', () => {
  assert(B.refine(one(), { bankPct: -4 }).safe < B.refine(one(), { bankPct: 7 }).safe);
});
test('two phone readings recover banking despite sensor bias', () => {
  const t = Math.atan(0.07), g = 9.81, bias = 0.3;
  const a = { x: g * Math.sin(t) + bias, y: 0, z: g * Math.cos(t) };
  const b = { x: -g * Math.sin(t) + bias, y: 0, z: g * Math.cos(t) };
  assert(Math.abs(B.bankFromReadings(a, b) - 7) < 0.1);
});
test('road gradient along the phone is not counted as banking', () => {
  assert(B.bankFromReadings({ x: 0, y: 0.8, z: 9.77 }, { x: 0, y: -0.8, z: 9.77 }) < 0.01);
});
console.log(`${n} tests passed`);
