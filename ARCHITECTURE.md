# Architecture

## Requirements

The simulation runs without a browser. Given the same engine version, map, initial state, configuration, seed and tick-indexed commands, all supported devices must produce identical state at each tick. The renderer and input scheduler use wall time independently.

## Initial design

- TypeScript engine with dense typed arrays, stable particle IDs and a rectangular occupancy grid. One particle per cell.
- Use exact integer distance on the empty map. On obstacle maps, use shared integer distance fields that are rebuilt when a target changes.
- Apply commands, propose moves against beginning-of-tick occupancy, resolve contested cells, commit accepted moves, accumulate local attacks, apply damage and regeneration, then destroy defeated particles. Movement and combat resolve in separate phases.
- Use bounded integer values, explicit iteration order and a seeded xorshift32 generator. Seed zero maps to 0x6d2b79f5. Rotate directional preferences and arbitrate contested destinations with deterministic priorities. Each movement destination is empty at tick start; failed proposals wait until the next tick.
- Keep state and configuration versioned. Reconstruct occupancy and scratch buffers from validated snapshots. Hash canonical integer fields in a fixed order with FNV-1a using little-endian bytes. The hash is a diagnostic checksum and replay tests also compare complete snapshots.
- Humans, scripts, future bots, network players and replays use the same target-command interface. Rendering, input, bots, benchmarking and replay are separate modules.

Version 1 uses squared Euclidean distance, four- or eight-neighbor movement, one optional squared-distance unit of lateral allowance, and four-neighbor attacks. An attacker chooses the adjacent opponent closest to its own target. Damage from different attackers accumulates, and damage-free survivors can regenerate. Direction ties use the seeded iteration rotation. Equal movement priorities fall back to the lower particle ID. No swaps or moves into cells vacated during that tick are permitted.

Version 2 preserves the phase ordering and adds independent experimental rules. Attacks search a discrete Euclidean radius of 1, 2 or 3 cells, including intervening occupied cells. Each attacker chooses one reachable enemy, preferring higher directional damage, shorter reach, then proximity to its own target. A seeded rotation resolves remaining ties. The optional target-relative directional rule grants full, half or quarter attack damage in the front, side and rear arcs using integer dot/cross products. Health, damage and regeneration are represented internally in quarter-health units with bounded 32-bit storage. Wide side steps allow a maximum increase in squared target distance equal to the largest axis distance; closer available cells always take precedence.

Version 2 snapshots and replays represent the original experimental combat rules. Version 1 snapshots/replays continue to use original movement, health units, attack ordering and canonical hash fields. Engaged attacker counts and damage removed from enemy health are last-tick diagnostics, excluded from serialized authoritative state. The browser aggregates actual damage per real second.

Version 3 snapshots and replays add a map identifier. Empty arena preserves version-two movement and combat; Three gates uses three fixed symmetric rectangles scaled to map dimensions. Each target has a cardinal breadth-first distance field rebuilt only when its walkable target changes. Diagonal moves require both orthogonal terrain neighbors to be free. Equal path-distance choices prefer proximity to the target, and the lateral setting permits equal-distance or bounded uphill steps. A target inside a wall snaps to a nearest walkable cell by Manhattan distance with row-major tie breaking. Attacks require an integer supercover line unobstructed by terrain, including corner crossings. The map identifier is hashed in version 3; terrain and distance fields are reconstructed rather than serialized. Version 1 and 2 replays continue on the empty map with their original hashes.

Version 4 adds optional control points and production config/state. Each of three mirrored capture zones samples free cells after movement and simultaneous combat. Exclusive minimum presence advances capture; contention freezes progress and an empty or friendly zone resets the challenger. Ownership persists, and hostile presence pauses production. Each owned point earns integer credits per tick and releases one full-health particle per 60 credits into the nearest free zone cells. Production opportunities blocked by occupancy or the shared global cap are discarded. Points rotate production priority by tick. New particles use the lowest free ID in their team's reserved range and act next tick; free-ID cursors are derived from occupancy during restore. The combined live population is capped even though each team reserves that many slots. Elimination of either swarm still ends the match. Version 4 serializes ownership, challenger, progress and fractional credit alongside particle state; layouts and presence counts are derived. Earlier replay versions retain their original config and hash fields.

The v0.3 tactical opponent is outside the authoritative engine. Every eight logical ticks it evaluates the visible swarm geometry, local contact directions and recent actual damage exchanges. Its only output is a regular target command. Its internal decision state is discarded when starting a new game; replays use recorded commands and their original engine version. Tactical contact sampling respects terrain blocking, and requested targets are snapped to walkable cells. With control points enabled, the bot pursues available capture zones or defends threatened owned zones when outside local combat. Sampling is deterministic and bounded to avoid full simulation lookahead on mobile.

Tick scheduling, rate and speed are presentation-layer choices. The engine executes exactly one logical tick per step; it never consults a clock. The browser caps per-frame catch-up work to avoid long input stalls. Under load it may advance fewer ticks per real second. Replay uses recorded ticks rather than the browser scheduler.

## Performance and experiments

Canvas 2D and a reusable pixel buffer provide the first rendering baseline. Record the simulation median/p95, FPS, input-to-application delay and memory where measurable at 1k, 5k, 10k, 25k, 50k and 100k particles. Test sustained workloads and actual mobile devices when available. Choose population and graphical quality based on measurements. Evaluate WebGL2, workers or Rust/WASM only if evidence warrants the complexity.

## Future multiplayer

Deterministic lockstep is a candidate. Investigate server coordination, WebSockets, input delays, latency, replay-compatible commands, desync detection, snapshot resynchronization, reconnection, cheating and authoritative verification. Networking is outside the first prototype.
