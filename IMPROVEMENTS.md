# IMPROVEMENTS — deferred, non-critical

Recorded during the build. None of these block the current artifact; they are
ranked by expected value.

1. **HUD redraw cost.** Panels and the spectrum are repainted with ~500 direct
   `fillText` calls every frame. A second stacked canvas (scene at 60 fps, HUD
   at 20-30 fps) or a cached glyph atlas would cut that. Currently acceptable
   on desktop, visible on low-end phones.
2. **Voice pooling for plucks.** Each note allocates oscillator, gain and
   pan nodes. A small pool with gain re-triggering would reduce GC pressure
   during dense passages.
3. **Full starfield determinism.** Star respawn on wrap uses `Math.random`.
   Deriving the new y from the star index and a wrap counter would make even
   the background reproducible for a given seed and elapsed time.
4. **Belt legibility.** The belt is deliberately subtle, but at some seeds it
   reads as visual noise between the orbit rings. A narrower annulus with more
   particles, or a two-character thickness, is worth an A/B test.
5. **Seed input and copy-link.** The URL hash works, but a small input on the
   boot screen plus a "copy seed" action would make exploration cheaper.
6. **Volume and persistence.** Add a gain slider and remember mute/volume in
   `localStorage` (seed is already persisted in the URL).
7. **Automated audio + visual regression.** Render the engine into an
   `OfflineAudioContext` and assert RMS/spectral centroid bounds; keep a
   screenshot baseline per representative seed (pulsar, life world, belt).
8. **Reduced motion.** Honour `prefers-reduced-motion` by slowing or freezing
   the starfield and orbital drift, and by disabling the scanline overlay.
9. **Accessibility fallback.** The canvas has an `aria-label`, but a
   screen-reader-readable system summary and focus-visible skip for the
   decorative boot ASCII would be better.
10. **Compact HUD.** Reserving layout space or collapsing the receiver on
    short screens would stop panels covering outer orbits.
11. **Cross-browser audio check.** Verify filter/oscillator behaviour and
    autoplay handling in Firefox and Safari; only Chromium was exercised.
12. **Pulsar beam clipping.** Beams are drawn to 22 cells from the star and can
    leave the viewport on narrow screens; clip length to the grid.
