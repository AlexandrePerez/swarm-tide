# Game design

## Confirmed direction

- Direct thousands of particles with a single target. Particles navigate impassable terrain, collide and interact locally. No deliberate splitting or complex orders initially.
- Positioning, concave formations and encirclement should matter through local geometry. Enemy particles are destroyed. Army-wide encirclement bonuses are excluded.
- Strategic control points persist after capture and produce particles at their locations. A hard global population cap limits resource use.
- Up to four human or bot players, solo and eventually online. Landscape mobile-first browser UI, full map visible, single-finger and mouse controls. Solo offline and installable PWA are future goals.
- Maps are editable by developers and players. The built-in maps are an empty battlefield and Three gates, with symmetric impassable walls and connected passages. Walls block attacks.

## Hypotheses and experiments

- Health, damage, regeneration, movement neighborhood and progression rules are tunable. The first sandbox lets particles attack locally, with simultaneous health changes.
- Experiments in v0.2 independently vary attack reach, target-relative directional damage and lateral movement around congestion. Each fighter retains a single attack budget and no army-wide bonus. Compare perceived concave strength, retreat viability and performance.
- The first capture experiment uses three neutral points, sustained local presence, frozen progress while contested, persistent ownership and production paused by enemy presence. Capture time, production and a global population cap are configurable. Explore comeback opportunities and measure snowballing.
- Short matches of roughly 3–5 minutes are a hypothesis. Explore multiple victory conditions and evaluate optional local multiplayer later.
- Organic luminous particles are a possible future art direction.

- Version 0.6 supports two or four free-for-all swarms. The total starting population is divided evenly, with symmetric starting positions and four control points in the four-player mode. Elimination at zero particles is permanent, owned points become neutral, and the final surviving swarm wins.
- The strategic AI experiment combines terrain topology, influence maps and utility-scored objectives. Server-side predictive planning remains a future experiment. See the [AI roadmap](docs/AI_ROADMAP.md).
- Version 0.7 experiments with local allied crowd pressure to make swarms spread laterally, leave queues and form wider fronts. Overflow is independently adjustable from Off to High. Measure flow, fighting participation, arrival and CPU cost before choosing the final rule.
- Version 0.8 enables local target-relative flank vulnerability (front 100%, side 150%, rear 200%) as the next encirclement experiment. Compare flat engagements, flanks and wall-assisted encirclements with the independent On/Off setting.
- Version 0.9 experiments with terrain-aware strategic AI, including passage selection, local influence, territorial objectives, and combat decisions that consider defender-facing vulnerability.
- Future fairness experiments: configurable AI reaction time before its first command; a configurable maximum number of target commands per simulated second, with AI planning cadence adjusted separately to reduce computation. Compare human and bot command rates and match outcomes.
- Future terrain experiment: traversable hazardous zones that inflict configurable damage on particles. Test damage rates, route trade-offs and whether players and bots choose safer detours. The exact damage cadence and terrain representation remain open questions.

## Prototype scope

Two or four swarms, collision, local combat, configurable rules, bot opponents, manual control, performance diagnostics and replays. The local map editor includes four landscape sizes, walls, player spawns, neutral control points, playtesting and JSON files. Shared map hosting, networking, campaign, advanced graphics, monetization, final licensing and full PWA integration are outside the current scope.

## Proposed next iterations

1. Establish a phone baseline. Run five-minute landscape playtests on Android and iOS, starting with Standard at 10k and Large at 25k, with four swarms and three strategic opponents. Record sustained ticks/s and FPS, tick p95 and input latency. Try XL at 50k as a stress case. Use the results to choose the mobile presets and simulation rate.
2. Profile movement under congestion if Large misses the phone budget. Measure stuck, dispersed and wall-heavy swarms separately. Compare neighborhood scoring and reserved-slot scans against fixed-command replays before adopting any changes.
3. Experiment with a configurable reaction delay and action rate cap for AI. Measure command frequency independently from planning cost. Compare fairness and territorial duel results on obstacle maps.
4. Prototype damaging, traversable terrain in the editor. Test damage cadence, route choices and whether bots should detour. Settle the gameplay rule before versioning the map and replay formats for it.
