/* HUD: system readout, world list, ASCII spectrum, transmission ticker.
 * Uses direct canvas text (not the cell buffer) so panels can paint their own
 * translucent background over the starfield.
 */
(function (G) {
  'use strict';

  const { clamp, shade } = G.CosmosUtil;

  const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  function noteName(midi) {
    return NOTE_NAMES[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
  }

  const SPECTRUM = ' .:-=+*#%@';

  class CosmosHud {
    constructor(screen) {
      this.screen = screen;
      this.system = null;
      this.visible = true;
      this.logIndex = 0;
      this.logStart = 0;
      this.levels = new Array(64).fill(0);
    }

    setSystem(system) {
      this.system = system;
      this.logIndex = 0;
      this.logStart = performance.now() / 1000;
      this.levels.fill(0);
    }

    panel(x, y, w, h, title, titleColor) {
      const s = this.screen;
      s.fillCells(x, y, w, h, 'rgba(4, 7, 13, 0.78)');
      const line = '+' + '-'.repeat(Math.max(0, w - 2)) + '+';
      s.drawText(x, y, line, shade(titleColor, 0.55));
      s.drawText(x, y + h - 1, line, shade(titleColor, 0.55));
      for (let r = 1; r < h - 1; r++) {
        s.drawText(x, y + r, '|', shade(titleColor, 0.55));
        s.drawText(x + w - 1, y + r, '|', shade(titleColor, 0.55));
      }
      const tag = ' ' + title + ' ';
      s.drawText(x + 2, y, tag.slice(0, Math.max(0, w - 4)), shade(titleColor, 0.9));
    }

    clip(str, w) {
      return str.length > w ? str.slice(0, w) : str;
    }

    draw(nowSec, audio) {
      if (!this.visible || !this.system) return;
      const s = this.screen;
      const sys = this.system;

      this.drawSystemPanel(sys);
      this.drawWorldPanel(sys);
      this.drawReceiver(audio, nowSec);
      this.drawTicker(sys, nowSec);
      this.drawHints();
    }

    drawSystemPanel(sys) {
      const s = this.screen;
      const w = Math.min(56, s.cols - 4);
      if (w < 28) return;
      const h = 6;
      const x = 2, y = 1;
      this.panel(x, y, w, h, 'SYSTEM ' + sys.seed, sys.star.color);
      const inner = w - 2;
      const moons = sys.planets.reduce((n, p) => n + p.moons, 0);
      const lines = [
        'STAR   ' + sys.star.cls + ' ' + Math.round(sys.star.temp) + 'K ' + sys.star.sub,
        'SURVEY ' + sys.planets.length + ' WORLDS  ' + moons + ' MOONS' + (sys.belt ? '  BELT' : ''),
        'TONAL  ' + sys.music.scale + '  ROOT ' + noteName(sys.music.rootMidi) +
          '  ' + sys.music.bpm + ' BPM',
        'RADIO  ' + sys.music.title + '  ' + sys.freq.toFixed(1) + ' MHz'
      ];
      for (let i = 0; i < lines.length; i++) {
        s.drawText(x + 2, y + 1 + i, this.clip(lines[i], inner - 2),
          i === 3 ? shade(sys.star.color, 0.85) : shade('#a9c4b8', 0.9));
      }
    }

    drawWorldPanel(sys) {
      const s = this.screen;
      if (s.cols < 100) return;
      const w = Math.min(32, s.cols - 4);
      const h = Math.min(sys.planets.length + 2, s.rows - 12);
      if (h < 3) return;
      const x = s.cols - w - 2, y = 1;
      this.panel(x, y, w, h, 'WORLDS / ' + sys.planets.length, '#8fb6a8');
      for (let i = 0; i < Math.min(sys.planets.length, h - 2); i++) {
        const p = sys.planets[i];
        const line = p.id + ' ' + p.typeLabel + '  M' + p.moons +
          '  ' + Math.round(p.periodSec) + 'S' + (p.life ? ' *LIFE' : '');
        s.drawText(x + 2, y + 1 + i, this.clip(line, w - 4),
          shade(p.life ? '#7dffa8' : p.color, 0.82));
      }
    }

    drawReceiver(audio, nowSec) {
      const s = this.screen;
      const w = Math.min(64, s.cols - 4);
      if (w < 24) return;
      const h = 9;
      // On phones the HTML control bar lives at the bottom; lift the receiver
      // so the two do not collide.
      const x = 2, y = s.rows - h - (s.cols < 90 ? 5 : 2);
      const on = !!(audio && audio.isPlaying && !audio.isMuted);
      const title = 'RECEIVER  ' + (on ? 'ON AIR' : audio && audio.isMuted ? 'MUTED' : 'STANDBY');
      this.panel(x, y, w, h, title, on ? '#c9a227' : '#546a62');

      const innerX = x + 2, innerY = y + 1, innerW = w - 4, innerH = h - 2;
      const bands = Math.min(56, innerW);
      const raw = (audio && on) ? audio.getBands(bands) : null;
      // Smooth falloff so bars don't flicker like a cheap VU meter.
      for (let i = 0; i < bands; i++) {
        const idle = 0.06 + 0.045 * (1 + Math.sin(nowSec * 1.3 + i * 0.9));
        const target = raw ? raw[i] : idle;
        const prev = this.levels[i] || 0;
        this.levels[i] = target > prev ? target : Math.max(target, prev - 0.055);
      }
      const used = Math.min(bands, innerW);
      for (let c = 0; c < used; c++) {
        const lvl = clamp(this.levels[c], 0, 1);
        const lit = Math.round(lvl * innerH);
        const hue = 188 - (c / used) * 145;
        for (let r = 0; r < lit; r++) {
          const frac = (r + 1) / innerH;
          const ch = frac > 0.8 ? '@' : frac > 0.6 ? '#' : frac > 0.4 ? '*' : frac > 0.22 ? '+' : '.';
          const bright = 0.45 + 0.5 * frac;
          s.drawText(innerX + c, innerY + innerH - 1 - r, ch,
            'hsl(' + hue.toFixed(0) + ' 75% ' + (bright * 70).toFixed(0) + '%)');
        }
      }
      if (!raw) {
        s.drawText(innerX, innerY + innerH - 1, this.clip('NO CARRIER', innerW), shade('#6f8a80', 0.8));
      }
    }

    drawTicker(sys, nowSec) {
      const s = this.screen;
      if (s.cols < 70) return;
      const w = Math.min(66, s.cols - 4);
      if (w < 30) return;
      const period = 11;
      const elapsed = Math.max(0, nowSec - this.logStart);
      const idx = Math.floor(elapsed / period);
      const local = elapsed % period;
      if (idx !== this.logIndex) {
        this.logIndex = idx;
        this.logStart = nowSec;
      }
      const count = sys.log.length;
      const line = sys.log[((idx % count) + count) % count];
      const shown = Math.floor(local * 22);
      const text = '> ' + line.slice(0, Math.max(0, shown));
      const x = 2;
      const y = 8;
      const cursor = (nowSec % 1) < 0.5 ? '_' : ' ';
      s.fillCells(x, y, w, 1, 'rgba(4, 7, 13, 0.55)');
      s.drawText(x, y, this.clip(text + (local < line.length / 22 ? cursor : ''), w),
        shade('#c9a227', 0.9));
    }

    drawHints() {
      const s = this.screen;
      // Below 100 columns the HTML control bar sits in the same bottom strip;
      // the buttons themselves already carry the labels there.
      if (s.cols < 100) return;
      const full = '[SPACE] RADIO   [N] NEW COSMOS   [M] MUTE   [H] HUD';
      const short = '[SPACE] RADIO  [N] NEW  [M] MUTE';
      const text = s.cols >= 115 ? full : short;
      s.drawText(2, s.rows - 1, text, shade('#5f7a70', 1));
    }
  }

  G.CosmosHud = CosmosHud;
})(typeof window !== 'undefined' ? window : globalThis);
