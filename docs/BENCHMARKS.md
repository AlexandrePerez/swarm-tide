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

## Measured version-five baseline — four-player free-for-all

Environment: AMD Ryzen 7 2700X, Windows 10 x64 build 19045, Node.js 24.22.3. All results are desktop measurements. Run `pnpm bench` to reproduce 36 headless scenarios using 60 warm-up ticks and 240 timing samples, seed 314159. The population is the total across all players. At 5k and 25k, the matrix also includes both maps with control points enabled and disabled; the shared cap is 140% of initial population (capped at 100k).

### Headless engine, empty map

| Starting particles | 2 players movement median / p95 (ms) | 4 players movement median / p95 (ms) | 2 players combat median / p95 (ms) | 4 players combat median / p95 (ms) |
|---:|---:|---:|---:|---:|
| 1,000 | 0.132 / 0.151 | 0.152 / 0.199 | 0.129 / 0.206 | 0.046 / 0.134 |
| 5,000 | 0.681 / 0.796 | 0.839 / 1.003 | 1.011 / 1.252 | 0.898 / 1.205 |
| 10,000 | 1.617 / 2.311 | 1.684 / 1.762 | 2.495 / 3.080 | 1.992 / 2.693 |
| 25,000 | 3.816 / 4.131 | 3.795 / 4.762 | 6.118 / 6.625 | 5.540 / 7.428 |
| 50,000 | 7.495 / 8.585 | 7.706 / 9.967 | 12.157 / 13.034 | 12.314 / 15.318 |
| 100,000 | 14.933 / 16.809 | 16.916 / 19.469 | 24.279 / 27.311 | 26.506 / 30.949 |

### 25k combat scenarios

| Map | Points | 2p p95 (ms) | 4p p95 (ms) | 2p survivors | 4p survivors |
|---|---|---:|---:|---:|---:|
| Empty | Off | 6.625 | 7.428 | 23,231 | 15,077 |
| Empty | On | 7.331 | 8.628 | 23,232 | 15,136 |
| Obstacles | Off | 6.714 | 6.896 | 24,656 | 16,548 |
| Obstacles | On | 7.124 | 7.590 | 24,639 | 16,569 |

Four-player combat mortality differs from the two-player workload; equal initial population does not imply equal live particle count throughout combat. Movement-only cases isolate the cost of player count more closely. With control points, each swarm reserves the shared cap in stable ID slots, and four-player attack diagnostics track incoming damage by attacker. Four flow fields are allocated on obstacle maps. Process-level ArrayBuffer readings include prior allocations and are not an isolated engine memory measure. The 100k cases exceed a 60 Hz simulation budget. Physical mobile measurements remain pending.

### Automated validation

34 Vitest tests, TypeScript validation, Vite build and 12 Playwright tests passed on Windows. The browser suite compares old and new reference hashes across Node, Chromium, Firefox, WebKit and landscape touch emulation and tests four-player replay export/import. Legacy reference hashes through version 4 are preserved (version 4 empty: `9a80c0be`; obstacle/control points: `a8af4e83`).

### Current tactical bot baseline (5k)

Run `pnpm bench:bot` to reproduce the original charge/pursuit comparisons and the 24 rotated-spawn matches. Each rotated match has one patrol and one or three tactical opponents, seed 314159, total population 5k, maximum 1,600 ticks, range 2, directional combat, wide detours, health 20, regeneration 1 and a 7k cap. Time limits are recorded as unfinished rather than wins. Reports include per-player survivors, cumulative owned-point ticks, tick p95, cumulative bot decision p95/max and state hash.

| Players | Map | Points | Tactical wins | Patrol wins | Unfinished | Max of per-match bot p95 (ms) |
|---:|---|---|---:|---:|---:|---:|
| 2 | Empty | Off | 2 | 0 | 0 | 0.155 |
| 2 | Empty | On | 1 | 0 | 1 | 0.274 |
| 2 | Obstacles | Off | 0 | 0 | 2 | 0.200 |
| 2 | Obstacles | On | 2 | 0 | 0 | 0.127 |
| 4 | Empty | Off | 4 | 0 | 0 | 0.454 |
| 4 | Empty | On | 4 | 0 | 0 | 0.375 |
| 4 | Obstacles | Off | 4 | 0 | 0 | 0.460 |
| 4 | Obstacles | On | 2 | 0 | 2 | 0.351 |

The highest observed individual decision batch was 6.419 ms. Four-player results combine the decisions of all living tactical bots. The current tactical policy dominated this weak patrol baseline, but the four-player obstacle/territory matches included two unfinished games. This provides a reproducible baseline; it does not demonstrate strength against skilled humans. The next comparison will substitute a candidate policy in each rotated spawn against the current tactical baseline.

### 25k desktop Chromium renderer

The eight cases ran headless Chromium 151.0.7922.34 with an 800 × 450 Canvas 2D and the existing 30 Hz tick scheduler. Each case measured 75 simulation ticks after warm-up and 150 animation intervals. The harness uses the scripted movement baseline (range 1); input is measured separately in the interactive sandbox.

| Map | Points | 2p tick median / p95 (ms) | 4p tick median / p95 (ms) | 2p / 4p FPS | 2p / 4p input delay (ms) |
|---|---|---:|---:|---:|---:|
| Empty | Off | 6.2 / 11.9 | 6.3 / 10.9 | 60 / 60 | 4.2 / 2.5 |
| Empty | On | 6.7 / 12.8 | 7.1 / 12.1 | 60 / 60 | 2.2 / 5.9 |
| Obstacles | Off | 5.6 / 8.3 | 5.7 / 7.6 | 60 / 60 | 1.6 / 1.3 |
| Obstacles | On | 5.9 / 8.1 | 6.8 / 12.4 | 60 / 60 | 2.4 / 7.0 |

All eight browser benchmark cases passed. The reported Chromium heap was 9.54–12.11 MiB. The input values are single samples and FPS measurements use browser callbacks; physical mobile responsiveness and thermal behaviour require real-device measurements. These results also do not include the full directional-combat and tactical-bot workload in each timed tick.

## Version-six overflow experiment

See [Overflow movement experiment](OVERFLOW_EXPERIMENT.md) for the 32 movement and eight directional-combat scenarios comparing pressure levels on both maps.

## Custom map sizes — version 0.10

Run `pnpm bench:browser custom-map.bench.ts`. Measured on Windows x64, Ryzen 7 2700X, headless Chromium and Canvas 2D with an 800 × 450 canvas. A four-swarm map with walls and control points uses three Strategic AI opponents, a scripted human slot, directional combat, flank vulnerability and medium overflow. The scheduler targets 30 ticks/s. After 120 warm-up ticks, the benchmark samples 100 animation intervals and the simulation ticks during them. Preparation includes map validation, simulation initialization and the shared AI graph. Input is a separate, single pointer-to-tick sample from the interactive sandbox and varies with tick phase.

| Size | Particles | Preparation (ms) | Tick p95 with AI (ms) | FPS | Ticks/s | Input sample (ms) |
|---|---:|---:|---:|---:|---:|---:|
| Compact | 10,000 | 22.5 | 10.0 | 60.0 | 30.0 | 21.6 |
| Standard | 10,000 | 31.7 | 6.9 | 60.0 | 30.0 | 7.0 |
| Large | 10,000 | 46.9 | 9.9 | 60.0 | 30.0 | 40.6 |
| XL | 10,000 | 69.8 | 10.9 | 60.0 | 30.0 | 9.8 |
| Large | 25,000 | 51.4 | 17.1 | 60.0 | 30.0 | 0.6 |
| XL | 25,000 | 74.8 | 18.8 | 60.0 | 30.0 | 12.8 |
| XL | 50,000 | 75.3 | 31.1 | 55.6 | 30.0 | 0.3 |

Different map sizes change when and where swarms meet, so these runs compare complete workloads at the same starting population. The XL 50k case approaches the 33.3 ms tick budget and has lower animation cadence. These are short desktop measurements. To compare on an Android phone and on an iPhone, set 30 Hz and 1× speed, play for five minutes and record tick p95, frame rate, input delay and changes after warm-up. Sustained performance, thermals and physical-device input remain unmeasured.

Validation passed locally with 52 unit tests, 16 browser tests, seven benchmark scenarios, TypeScript and a Vite production build. Browser tests preserve v1–v7 reference behavior and compare the custom-map fingerprint against Node in Chromium, Firefox, WebKit and landscape touch emulation.

## Profiling pass — version 0.10.1

Run `pnpm bench:profile` for fixed-tick Node timings and `pnpm bench:profile --sample` for the CPU sample breakdown. The script runs 360 ticks per case and measures the last 240. The baselines were measured with the same script before changing the engine. With XL and 50k particles, initial self samples were 48.5% combat, 42.3% movement and 6.2% pressure construction. After the combat filter, they were 13.9% combat, 2.8% mask construction, 67.8% movement and 10.2% pressure construction. These proportions come from separate profiling runs.

| Case | Node tick + AI p95 before → after (ms) | Final hash in both runs |
|---|---:|---|
| Large, 25k | 15.23 → 11.57 | `8772d7af` |
| XL, 50k | 29.80 → 18.69 | `87eeef9c` |

Browser comparison uses three runs per case and reports the median of each run's result. Reproduce with `pnpm bench:browser custom-map.bench.ts --grep 'large.*25000|xl.*50000' --repeat-each=3`. Both versions used the same Windows desktop and 30 Hz scheduler. Render times measure the JavaScript call, including calls that reuse the visible frame.

| Case | Browser tick + AI p95 (ms) | Render JS median (ms) | Animation FPS |
|---|---:|---:|---:|
| Large, 25k | 18.0 → 10.6 | 0.9 → 0.1 | 60.0 → 60.0 |
| XL, 50k | 32.4 → 22.4 | 1.7 → 1.4 | 55.0 → 59.4 |

The combat filter saves the most work while opposing swarms occupy distinct areas. The render savings depend on tick rate versus display cadence. These short desktop measurements leave physical phone performance, thermal behavior and dense mixed-swarm performance to measure.

## Local frame budget — version 0.10.3

The interactive desktop Chromium sandbox ran the XL benchmark map with 50,000 starting particles, a 70,000 cap, four swarms, three strategic bots and a 30 Hz base rate. Each run used an 844 × 290 viewport and recorded the seven one-second HUD windows after discarding the first two. The last row uses Chromium's 2× CPU slowdown. Each row is one matched before/after pair.

| Speed / CPU setting | Minimum FPS before → after | Median FPS before → after | Median ticks/s before → after |
|---|---:|---:|---:|
| 2× / normal | 15 → 49 | 32 → 56 | 60 → 56 |
| 4× / normal | 14 → 49 | 15 → 55 | 62 → 55 |
| 4× / 2× slowdown | 7 → 28 | 8 → 28 | 30 → 28 |

This comparison measures browser callback cadence and sequential simulation throughput on desktop. A sustained run on physical phones is still needed. The scheduler cannot interrupt an expensive individual tick.
