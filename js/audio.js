/* Generative ambient engine.
 * Everything is derived from the star system: mode from the seed, root pitch
 * from stellar temperature, tempo from the innermost orbital period, note
 * density from the number of worlds, and a clock from a pulsar.
 * Exposes: CosmosAudio.
 */
(function (G) {
  'use strict';

  const { clamp } = G.CosmosUtil;
  const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

  class CosmosAudio {
    constructor(ctx, system) {
      this.ctx = ctx;
      this.system = system;
      this.music = system.music;
      this.isPlaying = false;
      this.isMuted = false;
      this.step = 0;
      this.nextStepTime = 0;
      this.timer = null;
      this.chordIndex = 0;
      this.degree = 4;
      this.lastMidi = 0;
      this.rng = G.CosmosRNG.derive(system.seed, 'performance');
      this.data = null;
      this.master = null;
      this.droneOscs = [];
      this.droneGains = [];
      this.buildGraph();
    }

    // Scale degree -> midi, degree 0 is the root; supports negative degrees.
    degreeToMidi(d) {
      const len = this.music.steps.length;
      const oct = Math.floor(d / len);
      const idx = ((d % len) + len) % len;
      return this.music.rootMidi + oct * 12 + this.music.steps[idx];
    }

    chordMidi(offset, baseDeg) {
      return this.degreeToMidi(baseDeg + offset);
    }

    buildGraph() {
      const ctx = this.ctx;
      const m = this.music;

      this.master = ctx.createGain();
      this.master.gain.value = 0;
      this.comp = ctx.createDynamicsCompressor();
      this.comp.threshold.value = -16;
      this.comp.knee.value = 24;
      this.comp.ratio.value = 4;
      this.comp.attack.value = 0.008;
      this.comp.release.value = 0.28;
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0.72;
      this.data = new Uint8Array(this.analyser.frequencyBinCount);

      this.master.connect(this.comp);
      this.comp.connect(this.analyser);
      this.analyser.connect(ctx.destination);

      this.bus = ctx.createGain();
      this.bus.gain.value = 0.85;

      this.dry = ctx.createGain();
      this.dry.gain.value = 0.8;
      this.wet = ctx.createGain();
      this.wet.gain.value = 0.55;
      this.convolver = ctx.createConvolver();
      this.convolver.buffer = this.makeImpulse(3.4, 2.4);

      this.bus.connect(this.dry);
      this.dry.connect(this.master);
      this.bus.connect(this.convolver);
      this.convolver.connect(this.wet);
      this.wet.connect(this.master);

      // --- Drone -------------------------------------------------------
      this.droneGain = ctx.createGain();
      this.droneGain.gain.value = 0.0001;
      this.droneFilter = ctx.createBiquadFilter();
      this.droneFilter.type = 'lowpass';
      this.droneFilter.frequency.value = 220 + m.brightness * 900;
      this.droneFilter.Q.value = 0.8;
      this.droneGain.connect(this.droneFilter);
      this.droneFilter.connect(this.bus);

      const cutoffLfo = ctx.createOscillator();
      cutoffLfo.frequency.value = 0.045;
      const cutoffDepth = ctx.createGain();
      cutoffDepth.gain.value = 140 + m.brightness * 220;
      cutoffLfo.connect(cutoffDepth);
      cutoffDepth.connect(this.droneFilter.frequency);
      cutoffLfo.start();
      this.lfo = cutoffLfo;

      const baseDeg = this.music.chordDegrees[0];
      const tones = [
        this.chordMidi(0, baseDeg),
        this.chordMidi(2, baseDeg),
        this.chordMidi(4, baseDeg),
        this.chordMidi(7, baseDeg)
      ];
      for (let i = 0; i < tones.length; i++) {
        for (const det of [-7, 7]) {
          const osc = ctx.createOscillator();
          osc.type = i === 0 ? 'triangle' : 'sawtooth';
          osc.frequency.value = midiToFreq(tones[i]);
          osc.detune.value = det;
          const g = ctx.createGain();
          g.gain.value = i === 0 ? 0.09 : 0.035;
          osc.connect(g);
          g.connect(this.droneGain);
          osc.start();
          this.droneOscs.push(osc);
          this.droneGains.push(g);
        }
      }
      this.droneTones = tones;

      // --- Continuous space wind ---------------------------------------
      this.noiseBuf = this.makeNoise(3);
      const wind = ctx.createBufferSource();
      wind.buffer = this.noiseBuf;
      wind.loop = true;
      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 420;
      windFilter.Q.value = 0.6;
      const windGain = ctx.createGain();
      windGain.gain.value = 0.022;
      wind.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(this.bus);
      wind.start();
      this.wind = wind;
      this.windNodes = [windFilter, windGain];

      // --- Pluck bus + feedback delay ----------------------------------
      this.arpBus = ctx.createGain();
      this.arpBus.gain.value = 0.75;
      this.arpBus.connect(this.bus);
      this.delay = ctx.createDelay(1.5);
      this.delay.delayTime.value = 60 / this.music.bpm * 0.75; // dotted 8th
      this.delayFilter = ctx.createBiquadFilter();
      this.delayFilter.type = 'lowpass';
      this.delayFilter.frequency.value = 2400;
      this.feedback = ctx.createGain();
      this.feedback.gain.value = 0.34;
      const delayOut = ctx.createGain();
      delayOut.gain.value = 0.45;
      this.arpBus.connect(this.delay);
      this.delay.connect(this.delayFilter);
      this.delayFilter.connect(this.feedback);
      this.feedback.connect(this.delay);
      this.delayFilter.connect(delayOut);
      delayOut.connect(this.bus);

      // Persistent arpeggio oscillator type from the star: hot stars get a
      // brighter waveform, cold stars a rounder one.
      this.arpWave = m.brightness > 0.55 ? 'triangle' : 'sine';
    }

    makeNoise(seconds) {
      const rate = this.ctx.sampleRate;
      const len = Math.floor(rate * seconds);
      const buf = this.ctx.createBuffer(1, len, rate);
      const data = buf.getChannelData(0);
      const rng = G.CosmosRNG.derive(this.system.seed, 'noise');
      for (let i = 0; i < len; i++) data[i] = rng.float(-1, 1);
      return buf;
    }

    makeImpulse(seconds, decay) {
      const rate = this.ctx.sampleRate;
      const len = Math.floor(rate * seconds);
      const buf = this.ctx.createBuffer(2, len, rate);
      const rng = G.CosmosRNG.derive(this.system.seed, 'reverb');
      for (let ch = 0; ch < 2; ch++) {
        const data = buf.getChannelData(ch);
        for (let i = 0; i < len; i++) {
          const t = i / len;
          // Sparse early reflections plus a noise tail; not a real hall, but
          // wide and cheap.
          const early = (i % Math.floor(rate * 0.031) === 0) ? 0.7 : 0;
          data[i] = (rng.float(-1, 1) * 0.8 + early) * Math.pow(1 - t, decay);
        }
      }
      return buf;
    }

    start() {
      if (this.isPlaying) return;
      this.isPlaying = true;
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setValueAtTime(this.master.gain.value, now);
      this.master.gain.linearRampToValueAtTime(this.isMuted ? 0 : 0.8, now + 1.8);
      this.droneGain.gain.setTargetAtTime(0.9, now, 1.5);
      this.nextStepTime = now + 0.1;
      this.step = 0;
      this.timer = setInterval(() => this.schedule(), 25);
      this.schedule();
    }

    pause() {
      if (!this.isPlaying) return;
      this.isPlaying = false;
      clearInterval(this.timer);
      this.timer = null;
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setValueAtTime(this.master.gain.value, now);
      this.master.gain.linearRampToValueAtTime(0, now + 1.2);
      this.droneGain.gain.setTargetAtTime(0.0001, now, 0.8);
    }

    setMuted(muted) {
      this.isMuted = muted;
      if (!this.isPlaying) return;
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setValueAtTime(this.master.gain.value, now);
      this.master.gain.linearRampToValueAtTime(muted ? 0 : 0.8, now + 0.4);
    }

    schedule() {
      if (!this.isPlaying) return;
      const now = this.ctx.currentTime;
      const lookahead = 0.16;
      const secPerStep = 60 / this.music.bpm / 4;
      // If the tab was throttled, don't snap through a thousand steps.
      if (this.nextStepTime < now - 0.5) this.nextStepTime = now + 0.05;
      while (this.nextStepTime < now + lookahead) {
        let t = this.nextStepTime;
        if (this.step % 2 === 1) t += secPerStep * this.music.swing;
        this.scheduleStep(this.step, t);
        this.nextStepTime += secPerStep;
        this.step++;
      }
    }

    scheduleStep(step, time) {
      const m = this.music;
      const bar = Math.floor(step / 16);

      if (step % 64 === 0) {
        this.chordIndex = (this.chordIndex + 1) % m.chordDegrees.length;
        const base = m.chordDegrees[this.chordIndex];
        const tones = [
          this.chordMidi(0, base),
          this.chordMidi(2, base),
          this.chordMidi(4, base),
          this.chordMidi(7, base)
        ];
        this.droneTones = tones;
        for (let i = 0; i < this.droneOscs.length; i++) {
          const tone = tones[Math.floor(i / 2)];
          this.droneOscs[i].frequency.setTargetAtTime(midiToFreq(tone), time, 2.2);
        }
      }

      const beat = step % 16;
      const accent = beat % 4 === 0;

      // Plucks: probability scales with world count/debris.
      const p = m.density * (accent ? 0.75 : 0.52);
      if (this.rng.chance(p)) {
        this.degree += this.rng.pick([-3, -2, -1, -1, 0, 1, 1, 2, 3]);
        this.degree = clamp(this.degree, -4, 14);
        let midi = this.degreeToMidi(this.degree + 8); // lift into the melody register
        if (this.rng.chance(0.18)) midi += 12;
        if (midi === this.lastMidi) midi += this.rng.chance(0.5) ? 2 : -2;
        this.lastMidi = midi;
        this.pluck(midi, time, this.rng.float(0.35, 1.1), accent ? 0.28 : 0.19);
        if (this.system.star.giant && this.rng.chance(0.12)) {
          this.pluck(midi + 12, time + 0.04, 0.5, 0.08);
        }
      }

      // Bass on the downbeat.
      if (beat === 0) {
        const bass = clamp(m.rootMidi - 12, 26, 50);
        this.bass(bass, time, 60 / m.bpm * 3.2, 0.34);
      }

      // Neutron star: a clock you can hear.
      if (m.pulse && step % 4 === 0) this.pulseTick(time, beat === 0 ? 0.3 : 0.18);
      if (m.pulse && step % 8 === 2) this.highTick(time, 0.06);

      // Dust: tiny off-beat noise, density from the debris belt.
      if (this.rng.chance(0.1 + (this.system.belt ? 0.06 : 0))) {
        this.dust(time, 0.05);
      }
    }

    pluck(midi, time, dur, vel) {
      const ctx = this.ctx;
      const osc = ctx.createOscillator();
      osc.type = this.arpWave;
      osc.frequency.value = midiToFreq(midi);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, time);
      g.gain.linearRampToValueAtTime(vel, time + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
      const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      if (pan) pan.pan.value = (midi % 12) / 12 - 0.5;
      osc.connect(g);
      if (pan) { g.connect(pan); pan.connect(this.arpBus); }
      else g.connect(this.arpBus);
      osc.start(time);
      osc.stop(time + dur + 0.05);
      osc.onended = () => { osc.disconnect(); g.disconnect(); if (pan) pan.disconnect(); };
    }

    bass(midi, time, dur, vel) {
      const ctx = this.ctx;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = midiToFreq(midi);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, time);
      g.gain.linearRampToValueAtTime(vel, time + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
      osc.connect(g);
      g.connect(this.bus);
      osc.start(time);
      osc.stop(time + dur + 0.05);
      osc.onended = () => { osc.disconnect(); g.disconnect(); };
    }

    pulseTick(time, vel) {
      const ctx = this.ctx;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1500;
      bp.Q.value = 9;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, time);
      g.gain.linearRampToValueAtTime(vel, time + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, time + 0.14);
      src.connect(bp); bp.connect(g); g.connect(this.bus);
      src.start(time); src.stop(time + 0.16);
      src.onended = () => { src.disconnect(); bp.disconnect(); g.disconnect(); };

      const thump = ctx.createOscillator();
      thump.type = 'sine';
      thump.frequency.setValueAtTime(90, time);
      thump.frequency.exponentialRampToValueAtTime(38, time + 0.2);
      const tg = ctx.createGain();
      tg.gain.setValueAtTime(0.0001, time);
      tg.gain.linearRampToValueAtTime(vel * 0.8, time + 0.006);
      tg.gain.exponentialRampToValueAtTime(0.0001, time + 0.28);
      thump.connect(tg); tg.connect(this.bus);
      thump.start(time); thump.stop(time + 0.3);
      thump.onended = () => { thump.disconnect(); tg.disconnect(); };
    }

    highTick(time, vel) {
      const ctx = this.ctx;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 5200;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, time);
      g.gain.linearRampToValueAtTime(vel, time + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, time + 0.05);
      src.connect(hp); hp.connect(g); g.connect(this.bus);
      src.start(time); src.stop(time + 0.06);
      src.onended = () => { src.disconnect(); hp.disconnect(); g.disconnect(); };
    }

    dust(time, vel) {
      const ctx = this.ctx;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.playbackRate.value = 0.7 + Math.random() * 0.6;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 2200 + Math.random() * 3000;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, time);
      g.gain.linearRampToValueAtTime(vel, time + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, time + 0.06);
      src.connect(hp); hp.connect(g); g.connect(this.bus);
      src.start(time); src.stop(time + 0.08);
      src.onended = () => { src.disconnect(); hp.disconnect(); g.disconnect(); };
    }

    getBands(count) {
      if (!this.analyser) return new Array(count).fill(0);
      this.analyser.getByteFrequencyData(this.data);
      const out = new Array(count);
      const bins = this.data.length;
      const nyquist = this.ctx.sampleRate / 2;
      const fMin = 45, fMax = 12000;
      for (let i = 0; i < count; i++) {
        const f0 = fMin * Math.pow(fMax / fMin, i / count);
        const f1 = fMin * Math.pow(fMax / fMin, (i + 1) / count);
        const b0 = Math.max(0, Math.floor((f0 / nyquist) * bins));
        const b1 = Math.min(bins - 1, Math.max(b0, Math.floor((f1 / nyquist) * bins)));
        let peak = 0;
        for (let b = b0; b <= b1; b++) if (this.data[b] > peak) peak = this.data[b];
        const tilt = 0.7 + (i / count) * 0.9;
        out[i] = clamp(Math.pow(peak / 255, 1.0) * tilt * 1.15, 0, 1);
      }
      return out;
    }

    dispose() {
      clearInterval(this.timer);
      this.timer = null;
      this.isPlaying = false;
      const now = this.ctx.currentTime;
      try {
        this.master.gain.cancelScheduledValues(now);
        this.master.gain.setValueAtTime(this.master.gain.value, now);
        this.master.gain.linearRampToValueAtTime(0.0001, now + 0.25);
      } catch (e) { /* context may already be closed */ }
      const oscs = this.droneOscs.concat([this.lfo, this.wind]);
      setTimeout(() => {
        for (const o of oscs) { try { o.stop(); } catch (e) { /* already stopped */ } }
        try { this.master.disconnect(); } catch (e) { /* noop */ }
        try { this.analyser.disconnect(); } catch (e) { /* noop */ }
        try { this.convolver.disconnect(); } catch (e) { /* noop */ }
        for (const g of this.droneGains) { try { g.disconnect(); } catch (e) { /* noop */ } }
        for (const n of this.windNodes) { try { n.disconnect(); } catch (e) { /* noop */ } }
      }, 600);
    }
  }

  G.CosmosAudio = CosmosAudio;
})(typeof window !== 'undefined' ? window : globalThis);
