# Architecture

## Requirements

The simulation runs without a browser. Given the same engine version, map, initial state, configuration, seed and tick-indexed commands, all supported devices must produce identical state at each tick. The renderer and input scheduler use wall time independently.

## Initial design

- TypeScript engine with dense typed arrays, stable particle IDs and a rectangular occupancy grid. One particle per cell.
- Use exact integer distance on the empty map. Investigate shared distance/flow fields with impassable terrain later.
- Apply commands, propose moves against beginning-of-tick occupancy, resolve contested cells, commit accepted moves, accumulate local attacks, apply damage and regeneration, then destroy defeated particles. Movement and combat resolve in separate phases.
- Use bounded integer values, explicit iteration order and a seeded xorshift32 generator. Seed zero maps to a specified nonzero generator state. Rotate directional preferences and arbitrate contested destinations with deterministic priorities.
- Keep state and configuration versioned. Reconstruct occupancy and scratch buffers from validated snapshots. Hash canonical integer fields in a fixed order with FNV-1a using little-endian bytes. The hash is a diagnostic checksum and replay tests also compare complete snapshots.
- Humans, scripts, future bots, network players and replays use the same target-command interface. Rendering, input, bots, benchmarking and replay are separate modules.

## Performance and experiments

Canvas 2D and a reusable pixel buffer provide the first rendering baseline. Record the simulation median/p95, FPS, input-to-application delay and memory where measurable at 1k, 5k, 10k, 25k, 50k and 100k particles. Test sustained workloads and actual mobile devices when available. Choose population and graphical quality based on measurements. Evaluate WebGL2, workers or Rust/WASM only if evidence warrants the complexity.

## Future multiplayer

Deterministic lockstep is a candidate. Investigate server coordination, WebSockets, input delays, latency, replay-compatible commands, desync detection, snapshot resynchronization, reconnection, cheating and authoritative verification. Networking is outside the first prototype.
