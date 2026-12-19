# Benchmarks

## Reproduce

Run `pnpm bench` for the headless engine and `pnpm bench:browser` for the browser benchmark after installing Playwright browsers. All scenarios use seed 314159, eight-neighbor movement and the population-specific map preset. Fixed tick-indexed waypoints bring the swarms into contact.

## Measured version-one baseline — 2026-12-19

Environment: AMD Ryzen 7 2700X, Windows 10 x64 build 19045, Node.js 24.22.3, Chromium 151.0.7922.34 (Playwright headless). These are desktop results.

### Headless engine

Each row contains two independent runs with 60 warm-up ticks and 240 timed ticks. The movement run sets damage to zero and preserves the initial population; the combat run enables damage and allows destruction. Timings are milliseconds per simulation tick, excluding command generation and rendering.

| Initial particles | Map | Movement median | Movement p95 | Combat median | Combat p95 | Combat survivors |
|---:|:---|---:|---:|---:|---:|---:|
| 1,000 | 96×54 | 0.128 | 0.147 | 0.101 | 0.160 | 487 |
| 5,000 | 224×126 | 0.698 | 0.964 | 0.761 | 0.954 | 4,398 |
| 10,000 | 320×180 | 1.398 | 1.687 | 1.758 | 1.973 | 9,055 |
| 25,000 | 480×270 | 3.533 | 3.808 | 4.443 | 4.943 | 23,231 |
| 50,000 | 672×378 | 6.927 | 7.824 | 8.692 | 9.491 | 48,216 |
| 100,000 | 960×540 | 13.767 | 14.142 | 17.284 | 17.790 | 98,783 |

Process JS heap reported approximately 8.7–10.0 MiB across runs. At the end of the 100k combat run, Node reported 5.80 MiB of ArrayBuffers. This process-level measure can include previous allocations awaiting garbage collection. The engine's typed-array storage is exactly 18 bytes per initial particle plus 8 bytes per map cell, excluding object/runtime overhead.

Version 2 uses 32-bit quarter-health storage, increasing that calculated allocation to 20 bytes per particle. See [Combat experiments](COMBAT_EXPERIMENTS.md) for the version-two measurements.

### Desktop Chromium with Canvas 2D

The browser harness runs headless Chromium with an 800×450 canvas, a 30 Hz fixed-tick scheduler, 50–192 contact warm-up ticks depending on map size, then 180 animation callbacks. The first 30 callbacks are discarded. The sample contains 75 timed ticks at each size. FPS is the measured animation callback cadence. Input delay is a separate single pointer-event to next-tick application measurement in the interactive sandbox; it excludes device, OS and display latency.

| Initial particles | Tick median (ms) | Tick p95 (ms) | FPS | Input delay (ms) | Survivors | Reported heap (MiB) |
|---:|---:|---:|---:|---:|---:|---:|
| 1,000 | 0.20 | 0.30 | 60.0 | 43.8 | 495 | 9.54 |
| 5,000 | 1.20 | 1.90 | 60.0 | 29.3 | 4,473 | 9.54 |
| 10,000 | 1.90 | 3.50 | 60.0 | 27.9 | 9,394 | 9.54 |
| 25,000 | 4.50 | 7.80 | 60.0 | 13.2 | 24,240 | 9.54 |
| 50,000 | 9.30 | 13.40 | 60.0 | 9.5 | 49,166 | 9.54 |
| 100,000 | 17.30 | 21.40 | 60.0 | 6.1 | 99,011 | 10.68 |

The browser heap measure is from Chromium's non-standard, potentially coarse `performance.memory` API and does not include all backing stores or GPU memory. Headless FPS does not establish physical display presentation rates. Single input samples vary with tick phase and should not be used to rank population scales.

## Determinism

The 720-tick reference scenario (5,000 particles) hashes to `e8d2080f`. Node, Chromium, Firefox and WebKit produced an identical hash on this Windows x64 environment. Playwright also tested iPhone-landscape touch emulation with WebKit.

Final validation: 10 Vitest tests passed, eight Playwright browser tests passed (including export, import, replay verification and touch interaction), and six browser benchmark cases passed. TypeScript validation and the Vite production build succeeded.

## Limitations and next measurements

No physical mobile device or other CPU architecture was available. These short desktop measurements cannot establish sustained mobile performance, thermal behavior or battery impact. The highest population's combat p95 already consumes more than a 60 Hz simulation tick budget on this machine. A 5k starting population and 30 Hz scheduler remain provisional. Run several-minute tests on real Android and iOS hardware, compare movement settings and record p95/p99 latency, frame cadence, temperature and memory before choosing a supported population target.
