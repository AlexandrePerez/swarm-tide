# Tactical AI roadmap

## Approved direction after the four-player baseline

The current reactive bot uses swarm centroids and Euclidean distances for approach, flanking and control objectives. Opponents separated by a wall can appear close even when their usable route is long. Particle navigation already uses terrain-aware distance fields.

The next experiment combines three complementary techniques:

- Analyse static terrain into regions and passages, including clearance and passage width. Estimate geodesic travel costs between objectives and compare alternative routes.
- Aggregate swarm density, health, threats, directional contact and congestion on a coarse grid (initial hypothesis: 8 by 8 simulation cells). Avoid coarse paths that cut across walls. Search a small set of tactical objectives with a utility score for capture, defence, attack, flanking and retreat.
- Make strategic decisions less frequently than local combat decisions and retain an objective until a meaningful change. Keep decisions tick-indexed and deterministic. Issue only ordinary target commands.

Aim for less than 1 ms additional mean CPU cost per tick on the local version, then measure decision p95 and sustained performance on physical phones. This is a target, pending measurement. Score changes against fixed-seed, rotated-spawn matches on both maps with two and four players and with control points enabled and disabled.

Future fairness experiments include a configurable initial AI reaction delay and a maximum number of target commands per simulated second. Measure effective command rate separately from decision frequency, so reducing the latter can reduce CPU cost. See [Game design](../GAME_DESIGN.md) for the corresponding gameplay hypotheses and hazardous-terrain experiment.

## Version 0.9 — implemented Strategic AI

The new policy shares a spatial analysis across bots. It uses actual connected components of walkable cells inside 8-by-8 blocks and measures each inter-component border width. Population and health contribute to an influence field over graph neighbors. A weighted route search incorporates travel distance, narrow portals and unfriendly influence. Territorial priorities consider rival arrival estimates, capture progress, defense of threatened production, raiding points whose owners have moved away, and repeating or stalled objectives. When combat occurs, sampled contact positions score candidate targets using both attack direction and defender vulnerability, with a conservative estimate of incoming damage. Each bot still emits one ordinary target command. Strategy and combat decisions use staggered 24- and eight-tick cadences; topology is prepared at browser reset or opponent selection. No authoritative engine or replay changes were required.

### Rotated-spawn matches

Run `pnpm bench:ai` for 24 matches with one Strategic AI and all other players using the original Tactical AI. Each match starts with 5,000 total particles, seed 314159, maximum 1,800 ticks, range 2, directional combat, flank vulnerability, Overflow Medium, health 20, regeneration 1 and production 120 when points are enabled. The candidate occupies each spawn in turn. A candidate eliminated before the other players finish is classified as a loss. Unfinished games are compared by live population.

| Players | Map | Points | Wins | Losses | Unfinished leading |
|---:|---|---|---:|---:|---:|
| 2 | Empty | Off | 2 | 0 | 0 |
| 2 | Empty | On | 1 | 1 | 0 |
| 2 | Obstacles | Off | 2 | 0 | 0 |
| 2 | Obstacles | On | 0 | 2 | 0 |
| 4 | Empty | Off | 4 | 0 | 0 |
| 4 | Empty | On | 3 | 1 | 0 |
| 4 | Obstacles | Off | 4 | 0 | 0 |
| 4 | Obstacles | On | 0 | 2 | 2 |

The policy won 16 matches, lost six and led the remaining two. The obstacle-map territorial cases remain a weakness, particularly the two-player race. Results use one seed and a policy tuned during development; they are preliminary. A separate seed spot check (`pnpm bench:ai --quick --seed=271828`, candidate in spawn zero) produced five wins, two losses and one unfinished trailing match. Further playtests should evaluate human opponents and vary population.

Two additional 25k obstacle-map matches with points enabled (`pnpm bench:ai --large`) ended at the 1,800-tick limit. In the two-player case, Strategic AI trailed 8,526 to 11,034 particles. In the four-player case, it led with 5,901 against 331 remaining particles, with the other two opponents eliminated. This larger workload validates a promising four-player scenario while the territorial duel needs further tuning.

### CPU measurements

Run `pnpm bench:ai --performance` for 360 ticks at 25,000 particles. The human slot uses a deterministic patrol and every other slot uses Strategic AI. The total measured decision time includes lazy topology construction at the first tick in the headless harness. The browser builds that topology before starting the simulation. Desktop Windows x64, Ryzen 7 2700X, Node 24.22.3.

| Players | Map | Total bot mean (ms/tick) | Bot p95 (ms) | Simulation p95 excluding bots (ms) |
|---:|---|---:|---:|---:|
| 2 | Empty | 0.310 | 0.774 | 14.648 |
| 2 | Obstacles | 0.139 | 0.442 | 13.932 |
| 4 | Empty | 0.305 | 1.128 | 15.391 |
| 4 | Obstacles | 0.302 | 1.024 | 14.015 |

The average bot batch stays below the provisional 1 ms desktop target, including three strategic opponents. Initial topology construction contributed spikes of up to 56 ms in these measurements. Sustained phone performance, thermal behavior and actual human-relative strength remain unmeasured. The current policy uses approximate route and combat evaluations, so steering can still get stuck in difficult territorial engagements.

## Server experiments

Predict candidate outcomes using an aggregate combat model before considering parallel complete simulation rollouts. Use a fixed logical planning horizon, candidate budget and deterministic tie-breaking in comparative tests. The authoritative engine remains replayable; server-side computation produces regular commands. Offline parameter optimisation can improve the lightweight mobile policy. Evaluate latency and computation budgets when multiplayer architecture is investigated.

## Research references

- [Perkins, Terrain Analysis in Real-Time Strategy Games (AIIDE 2010)](https://ojs.aaai.org/index.php/AIIDE/article/view/12405).
- [Botea et al., Near Optimal Hierarchical Path-Finding (2004)](https://webdocs.cs.ualberta.ca/~mmueller/ps/2004/hpastar.pdf).
- [Uriarte and Ontañón, Kiting in RTS Games Using Influence Maps (AIIDE 2012)](https://ojs.aaai.org/index.php/AIIDE/article/view/12544).
- [Game AI Pro, An Introduction to Utility Theory](https://www.gameaipro.com/GameAIPro/GameAIPro_Chapter09_An_Introduction_to_Utility_Theory.pdf).
- [Churchill and Buro, Portfolio Greedy Search and Simulation for Large-Scale Combat in StarCraft (2013)](https://skatgame.net/mburo/ps/combat13.pdf).
- [Stanescu et al., Introducing Hierarchical Adversarial Search (2014)](https://skatgame.net/mburo/ps/HierarchicalSearch-short-ECAI-2014.pdf).

The work will use independently implemented algorithms based on published concepts. Any external code or assets require license review.
