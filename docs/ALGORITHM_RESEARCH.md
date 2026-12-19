# Movement and combat research

## Public references

- Christian Mauduit, [Liquid War 5 core algorithm](https://ufoot.org/liquidwar/v5/techinfo/algorithm/en/) and [rules](https://ufoot.org/liquidwar/v5/doc/rules/en/).
- [Liquid War 6 manual, sections 3.4 and 3.7](https://www.gnu.org/software/liquidwar6/manual/liquidwar6.pdf#page=69), including its determinism discussion [on page 66](https://www.gnu.org/software/liquidwar6/manual/liquidwar6.pdf#page=66).
- [Liquid War 5 project and license](https://ufoot.org/liquidwar/v5/en/), [Liquid War 6 GNU GPL documentation](https://www.gnu.org/software/liquidwar6/manual/liquidwar6.pdf#page=270).

## Findings

Liquid War demonstrates the value of sharing navigation information across a large army. In version 5, variable-size regions reduce gradient storage; directional relaxation gradually improves distance estimates. The movement stage uses local direction preferences and occupancy. Fighters can attack or help allies when movement is blocked. Version 6 continues with separate navigation and fighter-update stages and explicitly avoids processor-dependent floating arithmetic and random functions in simulation. Local interaction and narrow fronts produce emergent tactical opportunities.

Shared navigation amortizes the cost across thousands of fighters, particularly on maps with open regions. The benefit decreases if many independent destinations are needed. Incremental gradients can produce temporarily stale directions after abrupt target changes, and parallel updates require carefully specified ordering to avoid desynchronization. Version 6's documented constraints reinforce the need to keep simulation phases explicit even if the future browser renderer runs on a separate thread.

With P players, N particles, Z mesh regions and a bounded number of links per region, one directional relaxation pass is O(PZ) and fighter updates are O(N). Multiple passes may be required to converge, especially after cursor changes. These are analytical estimates, not measured Liquid War performance. A grid flood fill with fixed neighbor count is O(PWH) time and storage per complete field rebuild for a W by H grid. It supports terrain and removes convergence uncertainty. Independent shortest-path searches per particle would duplicate work.

## Prototype recommendation

On an unobstructed map an integer distance score is available in O(1) per candidate cell, so no stored navigation field is necessary. Use squared Euclidean distance as the primary score, selectable four/eight-neighbor movement, explicit occupancy and a two-phase proposal/commit scheme. An optional small lateral allowance lets particles try near-target tangential steps. Seeded priorities reduce fixed directional and team-order bias. Eight-neighbor movement allows diagonals to cover more distance per tick; compare four-neighbor movement experimentally.

Each fighter attacks at most one adjacent enemy based on deterministic local preferences, with simultaneous damage and configurable regeneration. Multiple adjacent attackers can focus on one defender, creating geometric advantage. Destroy defeated fighters. Measure whether movement creates fluid flanks or persistent congestion before introducing navigation fields or more complex steering.

## Licensing

Liquid War's publicly documented principles were studied. The original implementation uses independently designed rules and data structures. No source code or assets from Liquid War were used. Its GPL licensing and the future project license are separate concerns. Future third-party material requires a license review.

The project has no runtime package dependencies. The installed Windows development dependency graph was inspected using package metadata on 2026-12-19; declared licenses were MIT, Apache-2.0, ISC and BSD-3-Clause. Direct dependencies Vite, Vitest and Node type definitions declare MIT, and TypeScript and Playwright declare Apache-2.0. Platform-specific packages may differ and should be checked when changing the lockfile. This inventory does not select or grant a license for Swarm Tide.
