/* Deterministic random numbers for the cosmos.
 * Classic script (no modules) so the page also works from file://.
 * Exposes: CosmosRNG (class), CosmosUtil (helpers).
 */
(function (G) {
  'use strict';

  // FNV-1a: turns a human seed ("KAVEX-914") into a 32-bit state.
  function hashString(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }

  // mulberry32 - tiny, fast, good enough for visuals/music.
  function mulberry32(a) {
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  class RNG {
    constructor(seed) {
      this.seed = String(seed);
      // 0 would produce a degenerate stream, so substitute a constant.
      this._next = mulberry32(hashString(this.seed) || 0x9e3779b9);
    }
    next() { return this._next(); }
    float(min, max) {
      const a = min === undefined ? 0 : min;
      const b = max === undefined ? 1 : max;
      return a + (b - a) * this._next();
    }
    int(min, max) { // inclusive
      return min + Math.floor(this._next() * (max - min + 1));
    }
    pick(arr) { return arr[Math.floor(this._next() * arr.length)]; }
    chance(p) { return this._next() < p; }
    normal() { // Box-Muller, unit variance
      let u = 0, v = 0;
      while (u === 0) u = this._next();
      while (v === 0) v = this._next();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    }
  }

  // Independent stream so music does not shift the system (and vice versa).
  RNG.derive = function (seed, salt) {
    return new RNG(String(seed) + '::' + salt);
  };

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const TAU = Math.PI * 2;

  const rgbCache = Object.create(null);
  function rgbOf(hex) {
    let c = rgbCache[hex];
    if (!c) {
      const n = parseInt(hex.slice(1), 16);
      c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
      rgbCache[hex] = c;
    }
    return c;
  }
  // Multiply brightness, keep it cheap: one string per call, memoized by
  // (color, 0.05 steps) because stars do this thousands of times per second.
  const shadeCache = Object.create(null);
  function shade(hex, k) {
    const step = Math.max(0, Math.min(1, Math.round(k * 20) / 20));
    const key = hex + '|' + step;
    let s = shadeCache[key];
    if (s === undefined) {
      const c = rgbOf(hex);
      s = 'rgb(' + Math.round(c[0] * step) + ',' +
        Math.round(c[1] * step) + ',' + Math.round(c[2] * step) + ')';
      shadeCache[key] = s;
    }
    return s;
  }

  function hsl(h, s, l) { return 'hsl(' + h + ' ' + s + '% ' + l + '%)'; }

  // 32-bit hash of arbitrary string, used for seed-derived colors.
  function hueFrom(str, offset) {
    const h = hashString(str);
    return (h % 360 + (offset || 0)) % 360;
  }

  G.CosmosRNG = RNG;
  G.CosmosUtil = { clamp, lerp, shade, hsl, TAU, hashString, hueFrom };
})(typeof window !== 'undefined' ? window : globalThis);
