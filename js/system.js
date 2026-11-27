/* Procedural star system generator.
 * One seed -> one immutable system description. Visuals and music both read
 * from it, so a seed is a complete "station" you can tune back into.
 * Exposes: CosmosSystem.generate(seed), CosmosSystem.randomSeed().
 */
(function (G) {
  'use strict';

  const { clamp, TAU } = G.CosmosUtil;

  // Weights are relative; M dwarfs dominate the galaxy, O stars are rare.
  const STAR_TYPES = [
    { cls: 'M',  sub: 'RED DWARF',       color: '#ff8a5c', temp: 3300,  weight: 26, size: 1.0 },
    { cls: 'K',  sub: 'ORANGE DWARF',    color: '#ffc46b', temp: 4800,  weight: 19, size: 1.1 },
    { cls: 'G',  sub: 'YELLOW DWARF',    color: '#fff1b8', temp: 5800,  weight: 13, size: 1.2 },
    { cls: 'F',  sub: 'WHITE STAR',      color: '#f4f6ff', temp: 6900,  weight: 9,  size: 1.2 },
    { cls: 'A',  sub: 'BLUE-WHITE STAR', color: '#cfe0ff', temp: 9200,  weight: 6,  size: 1.3 },
    { cls: 'B',  sub: 'BLUE GIANT',      color: '#a8c4ff', temp: 20000, weight: 3,  size: 1.5 },
    { cls: 'O',  sub: 'BLUE SUPERGIANT', color: '#9aa8ff', temp: 33000, weight: 1,  size: 1.7 },
    { cls: 'RG', sub: 'RED GIANT',       color: '#ff7f6b', temp: 3500,  weight: 4,  size: 1.8 },
    { cls: 'WD', sub: 'WHITE DWARF',     color: '#dbe7ff', temp: 14000, weight: 4,  size: 0.7 },
    { cls: 'NS', sub: 'NEUTRON STAR',    color: '#bfe9ff', temp: 600000, weight: 2, size: 0.55 }
  ];

  const PLANET_TYPES = [
    { id: 'rocky',  label: 'ROCKY',   color: '#c9a97f' },
    { id: 'ocean',  label: 'OCEAN',   color: '#5cbede' },
    { id: 'desert', label: 'DESERT',  color: '#e8b56f' },
    { id: 'ice',    label: 'ICE',     color: '#b6ecff' },
    { id: 'gas',    label: 'GAS',     color: '#f0d99b' },
    { id: 'lava',   label: 'LAVA',    color: '#ff7a4f' },
    { id: 'toxic',  label: 'TOXIC',   color: '#b0ea66' }
  ];

  // Musical modes. "mood" is only used to pick chords at generation time.
  const SCALES = [
    { name: 'AEOLIAN',      steps: [0, 2, 3, 5, 7, 8, 10], w: 16 },
    { name: 'DORIAN',       steps: [0, 2, 3, 5, 7, 9, 10], w: 16 },
    { name: 'LYDIAN',       steps: [0, 2, 4, 6, 7, 9, 11], w: 10 },
    { name: 'MIXOLYDIAN',   steps: [0, 2, 4, 5, 7, 9, 10], w: 10 },
    { name: 'PHRYGIAN',     steps: [0, 1, 3, 5, 7, 8, 10], w: 8 },
    { name: 'HARMONIC MIN', steps: [0, 2, 3, 5, 7, 8, 11], w: 6 },
    { name: 'PENTA MINOR',  steps: [0, 3, 5, 7, 10],       w: 12 },
    { name: 'PENTA MAJOR',  steps: [0, 2, 4, 7, 9],        w: 10 },
    { name: 'WHOLE TONE',   steps: [0, 2, 4, 6, 8, 10],    w: 3 },
    { name: 'HIRAJOSHI',    steps: [0, 2, 3, 7, 8],        w: 4 }
  ];

  const ADJ = ['PALE', 'HOLLOW', 'SLOW', 'BRIGHT', 'QUIET', 'VAST', 'DISTANT',
    'GOLDEN', 'FROZEN', 'TIDAL', 'LOW', 'SILENT', 'BURNING', 'DRIFTING', 'FAINT'];
  const NOUN = ['ORBIT', 'DRIFT', 'CHOIR', 'HALO', 'TIDE', 'SIGNAL', 'HORIZON',
    'LIGHT', 'WAKE', 'SPHERE', 'ASH', 'BLOOM', 'PULSE', 'SHORE', 'VEIL'];

  const NAME_A = ['KA', 'VE', 'LY', 'OR', 'TH', 'AX', 'NY', 'ZE', 'UR', 'MI',
    'SOL', 'AE', 'RI', 'ON', 'HAL', 'VEX', 'TAL', 'CY', 'NOV', 'ETH'];
  const NAME_B = ['RA', 'ON', 'IS', 'EK', 'AR', 'UL', 'IX', 'OS', 'EL', 'AN',
    'OR', 'UM', 'AI', 'EN', 'YR'];

  function weighted(rng, items) {
    let total = 0;
    for (const it of items) total += it.w;
    let r = rng.float(0, total);
    for (const it of items) {
      r -= it.w;
      if (r <= 0) return it;
    }
    return items[items.length - 1];
  }

  function callsign(rng) {
    return rng.pick(NAME_A) + rng.pick(NAME_B) + '-' + rng.int(100, 999);
  }

  function title(rng) {
    return rng.pick(ADJ) + ' ' + rng.pick(NOUN);
  }

  function generate(seed) {
    const rng = new G.CosmosRNG(seed);
    const starType = weighted(rng, STAR_TYPES.map(t => Object.assign({}, t, { w: t.weight })));
    const name = callsign(rng);

    const star = {
      name,
      cls: starType.cls,
      sub: starType.sub,
      color: starType.color,
      temp: starType.temp,
      size: starType.size,
      pulsar: starType.cls === 'NS',
      compact: starType.cls === 'WD' || starType.cls === 'NS',
      giant: starType.cls === 'RG' || starType.cls === 'B' || starType.cls === 'O'
    };

    // --- Worlds ---------------------------------------------------------
    let count = rng.int(2, 7);
    if (star.pulsar) count = Math.min(count, 4); // hostile neighborhood
    const planets = [];
    const letters = 'bcdefgh';
    const inner = 0.26, outer = 0.99;
    const step = (outer - inner) / Math.max(1, count);
    for (let i = 0; i < count; i++) {
      const type = rng.pick(PLANET_TYPES);
      const r = clamp(inner + step * (i + 0.18 + 0.6 * rng.next()), inner, outer);
      const size = rng.int(1, 3);
      const periodSec = 135 * Math.pow(r, 1.5) * rng.float(0.88, 1.12);
      const life = rng.chance(0.055);
      planets.push({
        id: letters[i],
        label: name + ' ' + letters[i],
        type: type.id,
        typeLabel: type.label,
        color: life ? '#7dffa8' : type.color,
        r,
        size,
        char: life ? '@' : type.id === 'gas' ? 'O' : 'o',
        periodSec,
        phase: rng.float(0, TAU),
        dir: rng.chance(0.5) ? 1 : -1,
        tilt: rng.float(-0.35, 0.35), // orbit inclination, in rows-per-col
        ring: (type.id === 'gas' || type.id === 'ice') && rng.chance(0.45),
        moons: rng.int(0, 3),
        moonPhase: rng.float(0, TAU),
        life
      });
    }

    // --- Debris belt ----------------------------------------------------
    let belt = null;
    if (planets.length >= 3 && rng.chance(0.55)) {
      const idx = rng.int(0, planets.length - 2);
      const a = planets[idx].r, b = planets[idx + 1].r;
      const mid = (a + b) / 2;
      const pad = rng.float(0.01, 0.035);
      belt = {
        inner: mid - pad,
        outer: mid + pad,
        count: rng.int(120, 220),
        color: '#b0a58c',
        speed: rng.float(0.02, 0.05) * (rng.chance(0.5) ? 1 : -1),
        seed: rng.int(1, 1e9)
      };
    }

    // --- Comet ----------------------------------------------------------
    const comet = rng.chance(0.75) ? {
      r: rng.float(0.8, 1.12),
      phase: rng.float(0, TAU),
      periodSec: rng.float(60, 140),
      eccentricity: rng.float(0.15, 0.4),
      color: '#a8f0d8',
      tilt: rng.float(-0.3, 0.3)
    } : null;

    // --- Music derived from the sky ------------------------------------
    const scale = weighted(rng, SCALES.map(s => Object.assign({}, s, { w: s.w })));
    const innerPeriod = planets.length ? planets[0].periodSec : 20;
    const bpm = Math.round(clamp(88 - innerPeriod * 1.05, 54, 88));
    const rootMidi = Math.round(clamp(34 + Math.log2(star.temp / 3000) * 6, 33, 57));
    const chordDegrees = [];
    const first = rng.pick([0, 3, 4]);
    chordDegrees.push(first, (first + 3) % 7, (first + 5) % 7, (first + 6) % 7);
    const density = clamp(0.28 + planets.length * 0.055 +
      (belt ? 0.06 : 0) + (star.compact ? 0.05 : 0), 0.25, 0.8);
    const brightness = clamp(star.temp / 22000, 0.22, 1);
    const music = {
      rootMidi,
      scale: scale.name,
      steps: scale.steps,
      bpm,
      density,
      brightness,
      pulse: star.pulsar,
      pulseHz: clamp(1.4 - star.size * 0.4, 0.6, 1.4),
      chordDegrees,
      title: title(G.CosmosRNG.derive(seed, 'title')),
      arpOctave: rng.int(2, 4),
      swing: rng.float(0, 0.18)
    };

    // --- Broadcast flavor ----------------------------------------------
    const freq = 88 + Math.round(rng.float(0, 20) * 10) / 10;
    const biosignatures = planets.filter(p => p.life);
    const log = [
      'SURVEY COMPLETE: ' + planets.length + ' WORLDS, ' +
        planets.reduce((s, p) => s + p.moons, 0) + ' MOONS' +
        (belt ? ', 1 DEBRIS BELT' : ''),
      'CARRIER LOCKED  ' + freq.toFixed(1) + ' MHZ  /  ' + star.cls + '-CLASS',
      biosignatures.length
        ? 'BIOSIGNATURE: ' + biosignatures[0].label.toUpperCase() + '  [CHANNEL 2]'
        : 'NO BIOSIGNATURES. ONLY WEATHER.',
      'ORBITAL PERIOD ' + Math.round(innerPeriod) + 'S  /  INNER WORLD',
      'FREQUENCY ' + freq.toFixed(1) + ' MHZ  /  DO NOT ADJUST',
      'NIGHT SIDE TEMPERATURE NOMINAL'
    ];

    return {
      seed: String(seed),
      star,
      planets,
      belt,
      comet,
      music,
      freq,
      log,
      generatedAt: Date.now()
    };
  }

  function randomSeed() {
    return Math.random().toString(36).slice(2, 8).toUpperCase();
  }

  G.CosmosSystem = { generate, randomSeed, STAR_TYPES, SCALES, PLANET_TYPES };
})(typeof window !== 'undefined' ? window : globalThis);
