# Tactical opponent — v0.3

## Motivation

The owner's second playtest used 25,000 particles, eight-way movement, wide detours, range 2, directional combat, 20 health, 1 damage and 1 regeneration. Its original replay verified to `a809a99c` with 1,913 cyan survivors at tick 1916. The original opponent followed only four fixed waypoints, regardless of contact and positioning.

## Rules

The adaptive opponent issues the same single target command as a human. It observes swarms and the visible opponent target, without changing simulation mechanics. Every eight ticks:

- Summarize actual army positions, size, compactness and recent damage exchanges.
- Approach a flank initially; choose a side relative to the opponent's heading and retain it during the approach.
- During engagement, sample fighters with local attack contacts and evaluate candidate target orientations to maximize directional attack strength. Prefer pushing through the opposing front on ties.
- Chase nearby opponents when the enemy becomes small or dispersed. Briefly disengage with a lateral regrouping movement when significantly outnumbered and suffering sustained unfavorable exchanges, then return to combat.

Sampling is deterministic, and the decision state is external to the engine. A recorded replay uses its actual commands, so it remains reproducible without the bot.

The sandbox defaults to Tactical AI and the owner's latest simulation parameters, with a 60 Hz scheduler. The original Patrol (easy) and manual control are available in settings. The HUD compares population, current attacking particles and actual health damage per second using separate proportional bars. When neither side is dealing damage or in contact, the relevant bar is neutral.

## Evaluation

Run `pnpm bench:bot` for two reproducible fixed-input opponents: a single charge order and a pursuing opponent that retargets the rival centroid every 12 ticks. The benchmark compares patrol and tactical AI with equal army sizes and rules, reporting survivors, commands and decision times. An optional local replay path preserves player-zero commands while replacing the recorded opponent with Tactical AI; the benchmark first verifies the original replay.

Replay counterfactuals change the battlefield under the original player's commands. They assess responsiveness and survival under a fixed input sequence, rather than a live user's ability to adapt.

### Results

Measured on the Windows x64 Ryzen 7 2700X development machine with Node 24.22.3, the latest playtest rules and seed 1. Cyan is the fixed-input attacker and Amber is the tested opponent.

| Attack | Population | Opponent | Final tick | Cyan survivors | Amber survivors |
|---|---:|---|---:|---:|---:|
| Charge | 5,000 | Patrol | 1,600 | 94 | 340 |
| Charge | 5,000 | Tactical | 807 | 0 | 268 |
| Pursuit | 5,000 | Patrol | 766 | 0 | 796 |
| Pursuit | 5,000 | Tactical | 671 | 0 | 185 |
| Charge | 25,000 | Patrol | 1,916 | 542 | 1,307 |
| Charge | 25,000 | Tactical | 1,916 | 196 | 609 |
| Owner recorded commands | 25,000 | Patrol | 1,916 | 1,913 | 0 |
| Owner recorded commands | 25,000 | Tactical | 1,916 | 1,570 | 328 |

The tactical opponent ended the 5k charge faster and retained more relative strength in the 25k charge at the tick limit. In the 5k pursuit it won sooner with fewer surviving fighters. It survived the recorded player input sequence that defeated the patrol. This is a more reactive opponent, and its competitive strength against a human remains a playtest question.

In the 25k replay counterfactual, the measured per-tick bot computation had p95 0.318 ms and maximum 0.746 ms, including ticks without a new decision. These are desktop observations; physical mobile performance remains unmeasured.
