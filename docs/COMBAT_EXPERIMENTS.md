# Combat experiments — v0.2

## Motivation

A 25,000-particle owner playtest used eight-direction movement, strict progress, 20 health, 1 damage and 1 regeneration. Its version-one replay reproduced the recorded hash `a9a94f67` and ended with 751 cyan survivors. Across 147 sampled ticks with contact, approximately 2.2% of surviving fighters per swarm were adjacent to an opponent. In 101 sampled large-front situations with at least 50 engaged fighters per side, the mean ratio of the larger to smaller engaged count was 1.046.

Recalculating reachable opponents on the same recorded positions yielded approximately 2.65%, 5.13% and 8.05% of surviving fighters engaged at radii 1, 2 and 3. Peak count ratios were 1.16, 1.35 and 1.58. These are geometry diagnostics on the recorded positions, not reruns with changed rules. Replaying with regeneration disabled led to near-mutual annihilation; the existing one-unit lateral option produced little change in contact count ratios.

## Experimental controls

- **Attack range**: Euclidean radius of one, two or three cells. One attack per fighter per tick. Larger ranges allow a second or third rank to contribute and may attack across intervening cells.
- **Directional combat**: 100% in the front 90-degree arc, 50% in the side arcs, 25% in the rear arc relative to each fighter's target direction. A fighter at its own target has no preferred direction and deals full damage. Integer quarter-health units preserve reproducibility.
- **Wide detours**: allow bounded side steps around congestion while preferring closer empty positions. This is separate from the original strict and one-unit lateral modes.
- **HUD**: number of fighters actually attacking in the latest completed tick, actual health removed per second in the browser, excluding overkill.

The sandbox starts with 25,000 particles, 20 health, 1 damage, 1 regeneration, range 2, directional combat off and strict movement. The 60 Hz scheduler is an experimental faster starting setting. The owner can change one rule at a time and reset. Importing an existing replay copies its rule settings into the form; playback uses the original version.

## Controlled measurement

Run `pnpm bench:combat` to compare each rule independently and in combination with the same deterministic commands and configuration. The benchmark reports median/p95 tick time, engagement, actual damage, survival and state hashes. The result is a synthetic workload and does not establish real-device performance or prove tactical balance.

Measured on the Windows x64 Ryzen 7 2700X development machine with Node 24.22.3, 25,000 initial fighters, 120 warm-up ticks and 240 measured ticks:

| Rules | Median (ms) | P95 (ms) | Engaged | Mean damage/tick | Large-front damage ratio |
|---|---:|---:|---:|---:|---:|
| Baseline | 5.664 | 6.217 | 0.59% | 140.85 | 1.057 |
| Range 2 | 8.397 | 9.325 | 0.70% | 158.83 | 1.067 |
| Range 3 | 13.988 | 16.676 | 0.83% | 177.38 | 1.076 |
| Directional | 5.856 | 6.604 | 0.67% | 121.67 | 1.029 |
| Wide detours | 6.161 | 6.959 | 0.60% | 142.49 | 1.058 |
| Combined (range 2) | 9.081 | 10.253 | 0.83% | 164.41 | 1.051 |

This symmetric, moving-front workload increases participation with reach, but directional combat alone does not increase average damage asymmetry. The range-3 p95 consumes the full 60 Hz simulation budget on this desktop before rendering. Range 2 remains the starting experiment. Directional combat needs actual flank and retreat playtests.

The version-one owner replay still verifies as `a9a94f67` with 751 cyan survivors. The version-two experimental reference scenario hashes to `cc193de7`.

Use the manual opponent mode to compare a flat front, concave, and retreat with matched population and settings. Track engaged attackers and damage asymmetry; verify performance on target phones before choosing defaults.
