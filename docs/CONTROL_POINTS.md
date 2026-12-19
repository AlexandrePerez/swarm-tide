# Control point experiment — v0.5

## Initial rules

- Three neutral zones, mirrored across the vertical axis of both maps. The upper central point and two lower side points encourage a choice between contesting the passage and capturing closer territory.
- Capture requires exclusive presence of a minimum number of fighters (zone capacity divided by 30, rounded down, at least one). A contested zone freezes capture progress; leaving the zone resets unfinished capture when no challenger qualifies.
- After capture, ownership persists when the swarm leaves. An enemy inside the zone pauses production while attempting to capture.
- Production occurs in walkable, unoccupied cells in the zone, nearest the center first. Full-health births act from the following tick. Blocked production opportunities are discarded. The global population cap holds across both swarms.
- The prototype still ends when either swarm is eliminated. The tactical opponent seeks nearby neutral, hostile or threatened owned points when outside local combat.

## Defaults

The Three gates map starts with 25,000 fighters, a configurable global cap of 35,000, capture time of 180 ticks and production of 120 particles per 60 logical ticks per owned point. The directional combat, wide detours, range 2, health 20, damage 1 and regeneration 1 remain the owner's playtest configuration. The browser scheduler defaults to 60 ticks/sec. Three-gate and open-map experiments can toggle control points independently.

Measure territorial choices, comeback potential, production blocked by crowding, and real-device performance; these are playtest hypotheses.
