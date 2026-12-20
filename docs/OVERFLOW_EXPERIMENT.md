# Overflow movement experiment — v0.7

## Rule

The Overflow setting (Off / Low / Medium / High) adds a local pressure term to movement. For every candidate empty cell, a crowded particle compares the allied population in a 5 by 5 square at its current and proposed positions. The pressure calculation activates with six or more nearby allies, including the moving particle. Its own contribution is present in both counts. Near walls, only allies with clear line of sight contribute. The cost combines eight integer units per cardinal path-distance step (normalized squared Euclidean distance on the empty map) with one, two or three units per allied particle released from the neighborhood. Ties prefer progress and then seeded direction order. A move outside the normal lateral allowance requires strictly beneficial pressure relief. A particle at its target remains anchored.

The option changes the movement scoring alone. Target commands, collision arbitration, navigation, combat and control points are shared with the existing engine. This is a local pressure proxy. It can widen an approaching swarm and help it leave a saturated route; it cannot guarantee that distant alternative gates are discovered. The original Off mode retains the previous movement rules and every replay through engine version 5 keeps its original hash.

Medium is the introductory sandbox setting. Low and High provide distinct strengths for playtesting. The headless preset remains Off for existing baseline comparisons.

## Benchmark

Run `pnpm bench:overflow` for 32 movement-only and eight four-player directional-combat cases. The benchmark uses seed 314159, 300 ticks, 30 warm-up ticks, wide detours and both maps. The movement workload sends each player towards the other half without damage. It measures the fraction of particles moving each tick, the percentage across the middle line and the vertical span containing the middle 80% of each swarm, sampled every 30 ticks. A larger spread is useful only when fighters can still make progress towards their target.

Measured on the Windows x64 Ryzen 7 2700X development machine, Node 24.22.3. All results are desktop headless simulation timings, excluding rendering and bot decisions.

### Movement — 25,000 total particles, four players

| Map | Overflow | Mean moving (%) | Mean central 80% span (cells) | Final across (%) | Median (ms) | P95 (ms) |
|---|---|---:|---:|---:|---:|---:|
| Empty | Off | 21.7 | 45.7 | 3.7 | 4.310 | 5.190 |
| Empty | Low | 30.5 | 51.8 | 6.0 | 6.621 | 7.857 |
| Empty | Medium | 34.3 | 65.8 | 7.5 | 6.533 | 8.242 |
| Empty | High | 36.6 | 68.3 | 7.8 | 6.599 | 8.526 |
| Obstacles | Off | 12.9 | 46.0 | 2.4 | 3.945 | 4.087 |
| Obstacles | Low | 12.4 | 45.4 | 2.6 | 5.082 | 5.504 |
| Obstacles | Medium | 13.9 | 44.6 | 2.5 | 5.465 | 6.837 |
| Obstacles | High | 17.4 | 44.0 | 2.7 | 6.035 | 10.906 |

Medium widened the four-player open-map swarm by 44% and increased movement participation from 21.7% to 34.3%. The 25k obstacle-map spread did not improve, although High increased the fraction moving. At 5k, four-player obstacle-map High increased the mean span from 19.5 to 28.2 cells and final crossings from 7.7% to 10.9%. Some other cases crossed less efficiently despite wider spread. These are comparative scenarios with the same initial populations, targets and seed; the results do not prove general pathfinding improvement.

The initial lazy neighborhood implementation had a 17.174 ms movement p95 for 25k four-player Empty/Medium. The rectangular difference grid reduced this to 8.242 ms in the final run. All 32 movement hashes were unchanged. The optimization adds per-player byte grids and a reusable signed difference grid only when overflow is enabled.

### Directional combat — 25,000 total particles, four players, control points on

Run `pnpm bench:overflow --combat-only` to repeat these eight cases. Health 20, damage 1, regeneration 1, range 2, directional combat, 35k population cap and fixed commands every 100 ticks. Engagement is aggregated over the 270 timed ticks, as a percentage of live particles.

| Map | Overflow | Engaged (%) | Mean damage/tick | Median (ms) | P95 (ms) |
|---|---|---:|---:|---:|---:|
| Empty | Off | 2.36 | 396.0 | 12.450 | 16.913 |
| Empty | Low | 2.65 | 439.6 | 14.539 | 15.315 |
| Empty | Medium | 2.99 | 490.1 | 14.598 | 16.263 |
| Empty | High | 3.11 | 504.0 | 14.797 | 17.685 |
| Obstacles | Off | 2.22 | 359.7 | 11.465 | 15.949 |
| Obstacles | Low | 2.25 | 357.0 | 13.081 | 15.511 |
| Obstacles | Medium | 2.34 | 370.3 | 13.510 | 15.948 |
| Obstacles | High | 2.48 | 392.1 | 13.884 | 17.965 |

Higher pressure increased combat participation in this workload, particularly on the open map. Median tick cost increased, and timing variance between runs was substantial. Four-player combat at 25k approaches or exceeds the 60 Hz simulation budget before rendering or bot work. Real-device playtests are required to choose the preferred level, population and tick rate. Future congestion-aware route selection may be needed for larger obstacles.
