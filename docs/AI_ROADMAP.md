# Tactical AI roadmap

## Approved direction after the four-player baseline

The current reactive bot uses swarm centroids and Euclidean distances for approach, flanking and control objectives. Opponents separated by a wall can appear close even when their usable route is long. Particle navigation already uses terrain-aware distance fields.

The next experiment combines three complementary techniques:

- Analyse static terrain into regions and passages, including clearance and passage width. Estimate geodesic travel costs between objectives and compare alternative routes.
- Aggregate swarm density, health, threats, directional contact and congestion on a coarse grid (initial hypothesis: 8 by 8 simulation cells). Avoid coarse paths that cut across walls. Search a small set of tactical objectives with a utility score for capture, defence, attack, flanking and retreat.
- Make strategic decisions less frequently than local combat decisions and retain an objective until a meaningful change. Keep decisions tick-indexed and deterministic. Issue only ordinary target commands.

Aim for less than 1 ms additional mean CPU cost per tick on the local version, then measure decision p95 and sustained performance on physical phones. This is a target, pending measurement. Score changes against fixed-seed, rotated-spawn matches on both maps with two and four players and with control points enabled and disabled.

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
