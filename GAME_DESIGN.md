# Game design

## Confirmed direction

- Direct thousands of particles with a single target. Particles navigate impassable terrain, collide and interact locally. No deliberate splitting or complex orders initially.
- Positioning, concave formations and encirclement should matter through local geometry. Enemy particles are destroyed. Army-wide encirclement bonuses are excluded.
- Strategic control points persist after capture and produce particles at their locations. A hard global population cap limits resource use.
- Up to four human or bot players, solo and eventually online. Landscape mobile-first browser UI, full map visible, single-finger and mouse controls. Solo offline and installable PWA are future goals.
- Future maps are editable by developers and players. Initial experiments use a blank rectangular battlefield. The second experimental map has three symmetric, impassable obstacles, connected passages and walls that block attacks.

## Hypotheses and experiments

- Health, damage, regeneration, movement neighborhood and progression rules are tunable. The first sandbox lets particles attack locally, with simultaneous health changes.
- Experiments in v0.2 independently vary attack reach, target-relative directional damage and lateral movement around congestion. Each fighter retains a single attack budget and no army-wide bonus. Compare perceived concave strength, retreat viability and performance.
- The first capture experiment uses three neutral points, sustained local presence, frozen progress while contested, persistent ownership and production paused by enemy presence. Capture time, production and a global population cap are configurable. Explore comeback opportunities and measure snowballing.
- Short matches of roughly 3–5 minutes are a hypothesis. Explore multiple victory conditions and evaluate optional local multiplayer later.
- Organic luminous particles are a possible future art direction.

- Version 0.6 supports two or four free-for-all swarms. The total starting population is divided evenly, with symmetric starting positions and four control points in the four-player mode. Elimination at zero particles is permanent, owned points become neutral, and the final surviving swarm wins.
- Next AI experiment: terrain topology, influence maps and utility-scored objectives, followed by server-side predictive planning. See the [AI roadmap](docs/AI_ROADMAP.md).
- Version 0.7 experiments with local allied crowd pressure to make swarms spread laterally, leave queues and form wider fronts. Overflow is independently adjustable from Off to High. Measure flow, fighting participation, arrival and CPU cost before choosing the final rule.
- Version 0.8 enables local target-relative flank vulnerability (front 100%, side 150%, rear 200%) as the next encirclement experiment. Compare flat engagements, flanks and wall-assisted encirclements with the independent On/Off setting.

## Prototype scope

Two or four swarms, collision, local combat, configurable rules, tactical or scripted opponent, manual control, performance diagnostics and replays. Map editing, networking, campaign, editor, advanced graphics, monetization, final licensing and full PWA integration are outside this mission.
