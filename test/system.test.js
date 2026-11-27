/* Node checks for the deterministic core (no browser required).
 * Run: node test/system.test.js
 */
'use strict';

const assert = require('node:assert');
require('../js/rng.js');
require('../js/system.js');

const { CosmosSystem, CosmosRNG, CosmosUtil } = globalThis;

function strip(sys) {
  const copy = JSON.parse(JSON.stringify(sys));
  delete copy.generatedAt;
  return copy;
}

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log('ok - ' + name);
}

check('same seed produces an identical system', () => {
  const a = CosmosSystem.generate('KAVEX-914');
  const b = CosmosSystem.generate('KAVEX-914');
  assert.deepStrictEqual(strip(a), strip(b));
});

check('different seeds diverge', () => {
  const a = CosmosSystem.generate('ALPHA');
  const b = CosmosSystem.generate('BETA');
  assert.notStrictEqual(a.star.name, b.star.name);
  assert.notStrictEqual(JSON.stringify(a.music), JSON.stringify(b.music));
});

check('planets are ordered, in range, and sane', () => {
  for (let i = 0; i < 200; i++) {
    const sys = CosmosSystem.generate('SEED-' + i);
    assert.ok(sys.planets.length >= 2 && sys.planets.length <= 7);
    let prev = 0;
    for (const p of sys.planets) {
      assert.ok(p.r > prev, 'orbits must increase');
      assert.ok(p.r >= 0.26 && p.r <= 0.99, 'orbit radius in range');
      assert.ok(p.periodSec > 0, 'period positive');
      assert.ok(p.size >= 1 && p.size <= 3);
      assert.ok(p.moons >= 0 && p.moons <= 3);
      assert.ok(['o', 'O', '@'].includes(p.char));
      assert.ok(p.id >= 'b' && p.id <= 'h');
      prev = p.r;
    }
  }
});

check('music stays inside playable bounds', () => {
  const names = CosmosSystem.SCALES.map(s => s.name);
  for (let i = 0; i < 200; i++) {
    const sys = CosmosSystem.generate('TRACK-' + i);
    const m = sys.music;
    assert.ok(names.includes(m.scale));
    assert.ok(m.bpm >= 54 && m.bpm <= 88);
    assert.ok(m.rootMidi >= 33 && m.rootMidi <= 57);
    assert.ok(m.density >= 0.25 && m.density <= 0.8);
    assert.ok(m.chordDegrees.length === 4);
    for (const d of m.chordDegrees) assert.ok(d >= 0 && d <= 6);
    assert.ok(m.steps.length >= 5);
    assert.ok(m.title.split(' ').length === 2);
  }
});

check('belt, when present, sits between two orbits', () => {
  for (let i = 0; i < 200; i++) {
    const sys = CosmosSystem.generate('BELT-' + i);
    if (sys.belt) {
      assert.ok(sys.belt.outer > sys.belt.inner);
      assert.ok(sys.belt.count > 0);
      const radii = sys.planets.map(p => p.r);
      assert.ok(sys.belt.inner >= radii[0] && sys.belt.outer <= radii[radii.length - 1] + 0.01);
    }
  }
});

check('rng is deterministic and covers [0,1)', () => {
  const a = new CosmosRNG('x'), b = new CosmosRNG('x');
  let min = 1, max = 0;
  for (let i = 0; i < 5000; i++) {
    const v = a.next();
    assert.strictEqual(v, b.next());
    assert.ok(v >= 0 && v < 1);
    if (v < min) min = v;
    if (v > max) max = v;
  }
  assert.ok(min < 0.01 && max > 0.99);
  assert.strictEqual(CosmosRNG.derive('x', 'a').seed, 'x::a');
});

check('shade clamps to valid rgb strings', () => {
  assert.strictEqual(CosmosUtil.shade('#ff0000', 0.5), 'rgb(128,0,0)');
  assert.strictEqual(CosmosUtil.shade('#ffffff', 2), 'rgb(255,255,255)');
  assert.strictEqual(CosmosUtil.shade('#ffffff', -1), 'rgb(0,0,0)');
});

check('random seeds are 6 chars and change', () => {
  const seen = new Set();
  for (let i = 0; i < 50; i++) {
    const s = CosmosSystem.randomSeed();
    assert.match(s, /^[A-Z0-9]{6}$/);
    seen.add(s);
  }
  assert.ok(seen.size > 45);
});

console.log('\n' + passed + ' checks passed.');
