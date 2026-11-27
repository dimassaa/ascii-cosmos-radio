# ASCII Cosmos Radio

A single-page generative audiovisual instrument. Every seed builds a star
system, draws it with printable ASCII characters on a canvas, and synthesises
ambient music whose scale, root note, tempo and texture are derived from that
same system.

There is no build step, no package manager, no external library and no network
request at runtime. One HTML file, six plain scripts, one stylesheet.

![ASCII Cosmos Radio](docs/screenshot.png)

Press `H` to hide the HUD and get a clean orbital view:

![Photo mode](docs/photo-mode.png)

On a phone the same grid reflows, orbits steepen and the control bar moves to
the bottom:

<img src="docs/mobile.png" alt="Mobile layout" width="300">

## Run

```bash
cd <this directory>
./serve.sh          # or: python3 serve.py 8080
```

The bundled `serve.py` sends `Cache-Control: no-store`, so edits to the
scripts show up on a plain reload. `python3 -m http.server` works too, but
some browsers may keep stale JS.

Then open <http://localhost:8080>. The app also works when `index.html` is
opened directly from disk in most browsers, but a local server is recommended:
some browsers restrict Web Audio in the `file://` origin.

Requirements: any modern browser with Web Audio and canvas. The bundled server
needs Python 3; the test suite needs Node 18 or newer. Nothing is installed
into the project.

A seed can be shared or bookmarked in the URL:

```
http://localhost:8080/#seed=KAVEX-914
```

## Controls

| Input | Action |
| --- | --- |
| `SPACE` / `[RADIO]` | Tune in / tune out (start or pause audio) |
| `N` / `[NEW COSMOS]` | Generate a new system and a new score |
| `M` / `[MUTE]` | Mute / unmute without losing the station |
| `H` | Show / hide the HUD (and fade the control bar on desktop) |
| Click anywhere on the boot screen | Tune in |

Audio starts only after a user gesture, as required by browser autoplay policy.
If Web Audio is unavailable the transmission continues as a silent visual.

## What is generated

### One seed, many streams

`js/rng.js` hashes the seed with FNV-1a and drives a `mulberry32` generator.
Independent streams are derived from the seed for the system, title, starfield,
belt particles, noise, reverb impulse and live performance, so changing one
part of the app does not silently reshuffle another.

The same seed always produces the same star, worlds, orbital layout, scale and
tempo. The performance itself is real-time: how long you listen changes which
notes have already been played, but not which universe you are in.

### Star system

- 10 stellar classes with realistic weights: M dwarfs are common, O
  supergiants are rare. White dwarfs and neutron stars are smaller and dimmer;
  neutron stars are pulsars with rotating ASCII beams.
- 2-7 worlds on Kepler-flavoured orbits (`period ~ radius^1.5`), each with a
  type, colour, size, orbit inclination, direction, moons, optional rings and a
  small chance of a biosignature.
- Optional debris belt between two neighbouring orbits, and an optional comet
  on a long, eccentric pass with a trailing tail.
- Every planet is labelled b, c, d... and listed in the world panel.

### From sky to sound

| System property | Musical consequence |
| --- | --- |
| Stellar temperature | Root pitch (`34 + log2(temp/3000) * 6`, clamped to MIDI 33-57) |
| Seed | Mode: aeolian, dorian, lydian, phrygian, harmonic minor, pentatonic, whole tone, hirajoshi |
| Innermost orbital period | Tempo (54-88 BPM) |
| Number of worlds (plus belt) | Note density |
| Stellar brightness | Drone filter cutoff and pluck waveform |
| Debris belt | Probability of tiny noise "dust" ticks |
| Neutron star | Audible clock: filtered noise tick plus low thump |
| Two seed-derived streams | Chord progression and the melodic random walk |

The engine schedules 16th notes with a 160 ms look-ahead. A four-voice detuned
drone changes chord every four bars; plucks walk through the mode with small
steps and occasional octave jumps; a sub-bass anchors each bar; a feedback
delay and a generated stereo convolution reverb place everything in a large,
slow space. A `DynamicsCompressor` keeps the summed voices under control.

The HUD spectrum is fed by a real `AnalyserNode` (log-spaced bands, peak per
band, smoothed), so what you see is the actual output signal.

## Rendering

The canvas is a fixed character grid (roughly 130x45 cells on a desktop). Each
frame:

1. The scene fills a cell buffer: starfield, orbit ellipses, lit orbital arcs
   behind each planet, belt, comet, moons, planets, star and corona.
2. Consecutive cells with the same colour are batched into one `fillText` run,
   which keeps thousands of characters cheap.
3. The HUD is painted directly on the canvas: translucent ASCII panels,
   system readout, world list, spectrum and a typewriter transmission ticker.

Only printable ASCII (32-126) is drawn on the canvas. The nebula is a set of
CSS radial gradients behind the transparent canvas; scanlines and a vignette
are CSS overlays. The font is whatever system monospace the browser has
(`DejaVu Sans Mono`, `SFMono-Regular`, `Consolas`, ...).

## Project layout

```
index.html          boot screen, canvas, control bar
css/style.css       CRT styling, colours, responsive rules
js/rng.js           FNV-1a hash, mulberry32, colour helpers
js/system.js        procedural system + score description
js/render.js        ASCII cell buffer, starfield, orbits, planets, comet
js/hud.js           panels, world list, analyser spectrum, ticker
js/audio.js         Web Audio graph and the step scheduler
js/main.js          boot, interaction, animation loop, URL seed
test/system.test.js Node checks for the deterministic core
serve.py            static server with no-store headers
serve.sh            wrapper for serve.py
docs/               screenshots
```

## Tests

```bash
node test/system.test.js
```

Eight checks cover PRNG determinism, 200-seed ranges for orbits, planet and
music parameters, belt placement, RNG coverage and colour clamping. The
browser-only parts (canvas layout, audio graph, interaction) were checked
manually with headless Chromium screenshots at 1440x900, 1024x768 and 390x844, including
a pulsar, a life-bearing world, mute, HUD hide and new-cosmos flows; the
analyser bars confirm the audio graph produces signal. There is no automated
audio or visual regression suite yet.

## Known limitations

- Audio needs a user gesture; no Web Audio means a silent visual.
- No volume slider yet; mute is the only level control.
- Star respawn positions use `Math.random`, so the background starfield is not
  fully seed-deterministic (the system and score are).
- On phones the receiver panel and outer orbits can overlap; the HUD is
  intentionally overlaid rather than reserving layout space.
- Tested in Chromium only. Firefox and Safari should work, but their Web Audio
  and canvas glyph metrics have not been verified.
- The typewriter ticker is hidden below 70 columns instead of reflowing.

See `IMPROVEMENTS.md` for the deliberately deferred polish items.

## Sources and credits

All code, system data and sound are original and generated at runtime. No
third-party libraries, fonts, samples, images or datasets are bundled or
fetched. The screenshots in `docs/` were captured from this app.

## Licence

MIT, copyright 2026 dimassaa. See `LICENSE`.
