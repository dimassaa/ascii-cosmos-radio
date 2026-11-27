/* ASCII canvas: a fixed character grid painted with one fillText per
 * same-colour run, so ~10k cells stay cheap at 60fps.
 * Exposes: CosmosScreen, CosmosView.
 */
(function (G) {
  'use strict';

  const { clamp, shade, TAU } = G.CosmosUtil;
  const FONT = '"DejaVu Sans Mono", "SFMono-Regular", Consolas, "Liberation Mono", monospace';

  class CosmosScreen {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.cols = 0;
      this.rows = 0;
      this.resize();
    }

    resize() {
      const W = window.innerWidth;
      const H = window.innerHeight;
      // ~130 columns on desktop, narrower glyphs on phones.
      const fs = clamp(Math.round(W / 82), 9, 18);
      this.fontPx = fs;
      this.ctx.font = fs + 'px ' + FONT;
      // Measure a long string: the advance width is exact, unlike 'M' alone.
      this.cellW = Math.max(4, this.ctx.measureText('M'.repeat(64)).width / 64);
      this.cellH = Math.round(fs * 1.18);

      this.cols = Math.max(24, Math.floor(W / this.cellW));
      this.rows = Math.max(12, Math.floor(H / this.cellH));

      this.canvas.width = Math.round(this.cols * this.cellW * this.dpr);
      this.canvas.height = Math.round(this.rows * this.cellH * this.dpr);
      this.canvas.style.width = Math.round(this.cols * this.cellW) + 'px';
      this.canvas.style.height = Math.round(this.rows * this.cellH) + 'px';
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.ctx.font = fs + 'px ' + FONT;
      this.ctx.textBaseline = 'middle';
      this.ctx.textAlign = 'left';

      this.chars = new Array(this.cols * this.rows).fill(' ');
      this.colors = new Array(this.cols * this.rows).fill('#000000');
    }

    clear() {
      this.chars.fill(' ');
      this.colors.fill('#000000');
    }

    inside(x, y) {
      return x >= 0 && y >= 0 && x < this.cols && y < this.rows;
    }

    put(x, y, ch, color) {
      if (!this.inside(x, y)) return;
      const i = y * this.cols + x;
      this.chars[i] = ch;
      this.colors[i] = color;
    }

    putIfEmpty(x, y, ch, color) {
      if (!this.inside(x, y)) return;
      const i = y * this.cols + x;
      if (this.chars[i] !== ' ') return;
      this.chars[i] = ch;
      this.colors[i] = color;
    }

    text(x, y, str, color) {
      for (let i = 0; i < str.length; i++) this.put(x + i, y, str[i], color);
    }

    render() {
      const ctx = this.ctx;
      ctx.clearRect(0, 0, this.cols * this.cellW, this.rows * this.cellH);
      const ch = this.chars, co = this.colors, n = this.cols;
      for (let y = 0; y < this.rows; y++) {
        const row = y * n;
        const py = y * this.cellH + this.cellH / 2;
        let x = 0;
        while (x < n) {
          const i = row + x;
          const c = ch[i];
          if (c === ' ') { x++; continue; }
          const color = co[i];
          let run = c;
          let j = x + 1;
          while (j < n) {
            const k = row + j;
            if (ch[k] === ' ' || co[k] !== color) break;
            run += ch[k];
            j++;
          }
          ctx.fillStyle = color;
          ctx.fillText(run, x * this.cellW, py);
          x = j;
        }
      }
    }

    // Direct drawing helpers used by the HUD (drawn over the grid).
    drawText(x, y, str, color) {
      this.ctx.fillStyle = color;
      this.ctx.fillText(str, x * this.cellW, y * this.cellH + this.cellH / 2);
    }

    fillCells(x, y, w, h, color) {
      this.ctx.fillStyle = color;
      this.ctx.fillRect(x * this.cellW, y * this.cellH,
        w * this.cellW, h * this.cellH);
    }
  }

  class CosmosView {
    constructor(screen) {
      this.screen = screen;
      this.system = null;
      this.time = 0;
      this.stars = [];
      this.beltParts = [];
      this.mouse = { x: 0.5, y: 0.5 };
      this.cx = 0;
      this.cy = 0;
      this.maxRx = 10;
      this.ryFactor = 0.34;
    }

    setSystem(system) {
      this.system = system;
      const s = this.screen;
      const rng = G.CosmosRNG.derive(system.seed, 'stars');
      this.stars = [];
      const n = Math.round(clamp(s.cols * s.rows * 0.024, 80, 300));
      for (let i = 0; i < n; i++) {
        this.stars.push({
          x: rng.float(0, 1),
          y: rng.float(0, 1),
          z: rng.float(0.15, 1),
          b: rng.float(0.22, 1),
          tw: rng.float(0, TAU),
          ts: rng.float(0.5, 2.6),
          hue: rng.pick(['#ffffff', '#cfe3ff', '#ffe4b8', '#ffb3a0', '#a8c8ff', '#e8d9ff'])
        });
      }

      this.beltParts = [];
      if (system.belt) {
        const brng = G.CosmosRNG.derive(system.seed, 'belt-particles');
        for (let i = 0; i < system.belt.count; i++) {
          this.beltParts.push({
            a: brng.float(0, TAU),
            r: brng.float(system.belt.inner, system.belt.outer),
            dy: brng.float(-1, 1),
            ch: brng.pick(['.', ',', ':']),
            b: brng.float(0.35, 1)
          });
        }
      }
      this.layout();
    }

    layout() {
      const s = this.screen;
      this.cx = Math.floor(s.cols * 0.5);
      this.cy = Math.floor(s.rows * 0.53);
      // Narrow screens get a steeper viewing angle: the flat default would
      // waste most of the vertical space.
      this.ryFactor = s.cols < 90 ? 0.48 : 0.34;
      // Horizontal radius limited by width and by how much vertical room the
      // squashed ellipse needs; keeps the outermost orbit on screen.
      this.maxRx = Math.max(8, Math.min(s.cols * 0.45, s.rows * 1.35));
    }

    update(dt) {
      this.time += dt;
      const s = this.screen;
      for (const st of this.stars) {
        st.x -= dt * (0.002 + st.z * 0.004);
        if (st.x < -0.02) { st.x += 1.04; st.y = Math.random(); }
      }
      this._s = s;
    }

    draw() {
      const s = this.screen;
      s.clear();
      if (!this.system) return;
      this.drawStars(s);
      this.drawOrbits(s);
      this.drawBelt(s);
      this.drawComet(s);
      this.drawPlanets(s);
      this.drawStar(s);
    }

    drawStars(s) {
      const t = this.time;
      const px = (this.mouse.x - 0.5) * 4;
      const py = (this.mouse.y - 0.5) * 2;
      for (const st of this.stars) {
        const tw = 0.62 + 0.38 * Math.sin(t * st.ts + st.tw);
        const b = st.b * tw;
        const x = Math.round(st.x * s.cols + px * st.z);
        const y = Math.round(st.y * s.rows + py * st.z);
        const ch = b > 0.86 ? '*' : b > 0.7 ? '+' : b > 0.42 ? '.' : ',';
        s.put(x, y, ch, shade(st.hue, 0.12 + 0.5 * b));
      }
    }

    drawOrbits(s) {
      const t = this.time;
      for (const p of this.system.planets) {
        const rx = p.r * this.maxRx;
        const ry = rx * this.ryFactor * (1 + p.tilt * 0.3);
        // The full ellipse stays quiet; a bright arc trails each planet so
        // the eye can connect a world to its orbit at a glance.
        const dim = shade(p.color, 0.34);
        const samples = Math.max(48, Math.round(TAU * rx));
        for (let i = 0; i < samples; i++) {
          const a = (i / samples) * TAU;
          s.putIfEmpty(Math.round(this.cx + rx * Math.cos(a)),
            Math.round(this.cy + ry * Math.sin(a)), '.', dim);
        }
        const ang = p.phase + p.dir * (t / p.periodSec) * TAU;
        for (let k = 0; k <= 36; k++) {
          const a = ang - p.dir * (0.7 - k * 0.0194);
          s.put(
            Math.round(this.cx + rx * Math.cos(a)),
            Math.round(this.cy + ry * Math.sin(a)),
            '.', shade(p.color, 0.28 + 0.67 * (k / 36)));
        }
      }
    }

    drawBelt(s) {
      const b = this.system.belt;
      if (!b) return;
      const t = this.time;
      for (const part of this.beltParts) {
        const rx = part.r * this.maxRx;
        const a = part.a + t * b.speed;
        const x = Math.round(this.cx + rx * Math.cos(a));
        const y = Math.round(this.cy + rx * this.ryFactor * Math.sin(a) + part.dy);
        s.putIfEmpty(x, y, part.ch, shade(b.color, 0.22 + 0.3 * part.b));
      }
    }

    drawComet(s) {
      const c = this.system.comet;
      if (!c) return;
      const a = c.r * this.maxRx * 0.8;
      const e = c.eccentricity;
      const ang = c.phase + (this.time / c.periodSec) * TAU;
      const pos = (tt) => ({
        x: this.cx + a * (Math.cos(tt) + e),
        y: this.cy + a * this.ryFactor * 0.9 * Math.sin(tt)
      });
      const now = pos(ang);
      const prev = pos(ang - 0.05);
      const dx = now.x - prev.x, dy = now.y - prev.y;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len, uy = dy / len;
      // Tail streams away from the direction of travel.
      for (let k = 1; k <= 16; k++) {
        const x = Math.round(now.x - ux * k * 0.9);
        const y = Math.round(now.y - uy * k * 0.9);
        const ch = k < 5 ? ':' : k < 11 ? '.' : ',';
        s.putIfEmpty(x, y, ch, shade(c.color, Math.max(0.12, 0.75 - k * 0.04)));
      }
      s.put(Math.round(now.x), Math.round(now.y), '@', shade(c.color, 1));
    }

    drawPlanets(s) {
      const t = this.time;
      for (const p of this.system.planets) {
        const rx = p.r * this.maxRx;
        const ry = rx * this.ryFactor * (1 + p.tilt * 0.3);
        const ang = p.phase + p.dir * (t / p.periodSec) * TAU;
        const x = Math.round(this.cx + rx * Math.cos(ang));
        const y = Math.round(this.cy + ry * Math.sin(ang));
        const depth = 0.7 + 0.3 * (0.5 + 0.5 * Math.sin(ang));
        // A short trailing arc makes the motion readable in a still frame.
        for (let k = 1; k <= 3; k++) {
          const ta = ang - p.dir * k * 0.028;
          s.putIfEmpty(
            Math.round(this.cx + rx * Math.cos(ta)),
            Math.round(this.cy + ry * Math.sin(ta)),
            '.', shade(p.color, 0.5 - k * 0.09));
        }
        if (p.ring) {
          s.put(x - 1, y, '(', shade(p.color, 0.45 * depth));
          s.put(x + 1, y, ')', shade(p.color, 0.45 * depth));
        }
        s.put(x, y, p.char, shade(p.color, depth));
        s.putIfEmpty(x + 2, y, p.id, shade(p.color, 0.4));
        for (let k = 0; k < p.moons; k++) {
          const ma = p.moonPhase + k * (TAU / p.moons) + t * (1.1 + k * 0.5);
          const mr = p.size + 2 + k * 0.8;
          s.put(Math.round(x + Math.cos(ma) * mr),
            Math.round(y + Math.sin(ma) * mr * 0.55),
            '.', shade(p.color, 0.6 * depth));
        }
      }
    }

    drawStar(s) {
      const st = this.system.star;
      const t = this.time;
      const cx = this.cx, cy = this.cy;
      if (st.pulsar) {
        // Rotating lighthouse beams; the reason a neutron star sounds like a
        // clock in the audio engine.
        const beam = t * 1.6;
        for (let d = -1; d <= 1; d += 2) {
          for (let k = 2; k < 22; k++) {
            const x = Math.round(cx + Math.cos(beam + d * Math.PI / 2) * k);
            const y = Math.round(cy + Math.sin(beam + d * Math.PI / 2) * k * 0.6);
            s.putIfEmpty(x, y, k % 3 ? '.' : ':', shade(st.color, 0.55 - k * 0.018));
          }
        }
      }
      s.put(cx, cy, st.pulsar ? '*' : '@', shade(st.color, 1));
      const R = st.compact ? 2 : st.giant ? 6 : 4;
      const chars = ['*', '+', '.', ':'];

      // Eight twinkling rays: the classic ASCII sun, readable at a glance.
      const dirs = [[1, 0, '-'], [-1, 0, '-'], [0, 1, '|'], [0, -1, '|'],
        [1, 1, '\\'], [-1, 1, '/'], [1, -1, '/'], [-1, -1, '\\']];
      for (let i = 0; i < dirs.length; i++) {
        const d = dirs[i];
        const pulse = 0.5 + 0.5 * Math.sin(t * 1.7 + i * 1.9);
        const len = 3 + Math.round(pulse * 3) + (st.giant ? 3 : 0);
        for (let k = 2; k <= len; k++) {
          s.putIfEmpty(
            Math.round(cx + d[0] * k),
            Math.round(cy + d[1] * k),
            k === len ? '+' : d[2],
            shade(st.color, 0.5 * pulse + 0.2 - k * 0.03));
        }
      }

      for (let r = 1; r <= R; r++) {
        const count = Math.max(4, Math.round(TAU * r * 0.85));
        for (let i = 0; i < count; i++) {
          const a = (i / count) * TAU;
          const fl = 0.5 + 0.5 * Math.sin(t * (1.2 + r * 0.6) + i * 1.7 + r);
          if (fl < 0.3) continue;
          const wob = 0.85 + 0.25 * Math.sin(i * 2.3 + r);
          s.putIfEmpty(
            Math.round(cx + Math.cos(a) * r * wob),
            Math.round(cy + Math.sin(a) * r * wob),
            chars[Math.min(3, r - 1)],
            shade(st.color, 0.25 + 0.65 * fl * (1 - r / (R + 2)))
          );
        }
      }
    }
  }

  G.CosmosScreen = CosmosScreen;
  G.CosmosView = CosmosView;
})(typeof window !== 'undefined' ? window : globalThis);
