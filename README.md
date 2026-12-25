# Swarm Tide

**Control the swarm. Turn the tide.**

Swarm Tide is a mobile-first real-time strategy game about directing a single swarm and winning through positioning, geometry and local combat. This experimental prototype explores movement and combat on open and obstructed battlefields.

## Development

Use Node.js 24 and pnpm 11.25.0 (the version declared in package.json).

Install pnpm with `npm install --global pnpm@11.25.0` if it is missing.

```sh
pnpm install --frozen-lockfile
pnpm dev
pnpm test
pnpm build
pnpm bench
pnpm bench:combat
pnpm bench:bot
pnpm bench:ai
pnpm bench:profile
pnpm bench:overflow
pnpm exec playwright install
pnpm test:e2e
pnpm bench:browser
```

In the sandbox, drag or tap the map to move the cyan swarm's target. Switch the opponent to manual control to experiment with each swarm. Change simulation rules and press Reset to start a fresh run. The replay controls export, import, play and verify runs.

Version 0.2 adds independently configurable attack range (1–3 cells), directional combat and wide lateral detours. The HUD shows the latest engaged attacker counts and actual damage per real second. Imported replays continue with their original engine version; their rule settings are copied into the settings form for experiments in new runs.

Version 0.3 starts with Tactical AI and the directional-combat playtest configuration. The opponent reacts to swarm positions, attempts flanks, evaluates local attack directions and can briefly disengage when heavily outnumbered. Patrol (easy) and manual control remain available. Population, contacts and damage per second use separate comparison bars.

For a phone on the same local network, run `pnpm dev --host 0.0.0.0`, open the network URL printed by Vite and rotate to landscape. For the hosted build, use [GitHub Pages](https://alexandreperez.github.io/swarm-tide/) once deployed.

Version 0.4 adds the **Three gates** map. Select it in Battle setup and reset. Symmetric obstacles block movement and attacks; the swarms navigate around the walls. Empty arena remains the default. Older replays remain supported.

Version 0.5 adds optional **Control points** on both maps, with configurable capture ticks, production per 60 logical ticks and a separate global population cap. Three gates and control points are selected by default. The other modes remain available in Battle setup.

Version 0.6 adds a four-player free-for-all in Battle setup. Total population and cap are shared across all swarms; one human controls Cyan and three opponents use the selected bot policy. Manual control permits switching among all active players. The last surviving swarm wins. Four-player maps use four mirrored control points. Replays from earlier versions remain supported.

Version 0.7 adds **Overflow** in Movement & combat, with Off, Low, Medium and High settings. Crowded fighters can prefer open space or step temporarily away from their goal. Medium is the experimental sandbox default; the other movement settings remain independent. Compare the same seed with different pressure levels and reset between runs.

Version 0.8 enables **Flank vulnerability** by default. A fighter receives 100%, 150% or 200% of the selected attack's damage when the hit comes from its front, side or rear. The setting is independent of directional attack strength and can be disabled. Imported version 1–6 replays retain their original rules.

Version 0.9 selects **Strategic AI** by default. It plans routes and territorial objectives using terrain connectivity and local swarm influence, and evaluates both sides of directional combat. The earlier Tactical AI, Patrol and Manual modes remain selectable. See the [AI roadmap](docs/AI_ROADMAP.md) for benchmark results and limitations.

Version 0.10 adds the local **Map editor** in Battle setup. Choose a size and swarm count, draw a spawn rectangle for each color, then paint walls and place control points. **Playtest** uses the current battle rules. Open **Edit map** from the settings to continue editing. **Export map** downloads the JSON file for backup and sharing, and **Import map** opens it. Drafts are kept in memory until the page closes. Custom replays contain the map and still use the normal replay controls.

| Map size | Simulation grid | Suggested starting population |
|---|---:|---:|
| Compact | 224 × 126 | 5,000 |
| Standard (default) | 320 × 180 | 10,000 |
| Large | 480 × 270 | 25,000 |
| XL (experimental) | 672 × 378 | 25,000 |

Map size stays fixed when changing the particle count. On a phone, use landscape and start with Standard. The suggestions are playtest starting points, pending sustained measurements on physical phones.

On short landscape screens, scores, battle controls and diagnostics sit beside the battlefield. The full 16:9 map fits the available space, and opening settings keeps its size.

Solo play defaults to 30 Hz at 2× speed, targeting 60 ticks per second. During a heavy match, the browser may yield to rendering before processing the next tick. **Ticks/s** shows the actual simulation cadence.

The online prototype matches two players and verifies a WebRTC data channel. To try it locally, run `pnpm dev:matchmaking` alongside `pnpm dev`, open the game in two browser windows and click **Play online** in each. See the [matchmaking setup](docs/MATCHMAKING.md) for deployment and mobile testing.

## Deployment

The small label below the title shows the package version and GitHub Actions build number and attempt (for example, `v0.9.0 · build 10.1`). The deployment workflow assigns the build number automatically. Development servers display `dev`; production builds outside GitHub Actions display `local build`.

In the repository's settings, open **Pages**, set the publishing source to **GitHub Actions**, and allow the default branch to deploy to the `github-pages` environment. The workflow tests and builds the site on pushes to `main`; it can also be started manually. Pull requests run the separate validation workflow.

## Documentation

- [Game design](GAME_DESIGN.md)
- [Architecture](ARCHITECTURE.md)
- [Algorithm research](docs/ALGORITHM_RESEARCH.md)
- [Benchmarks](docs/BENCHMARKS.md)
- [Combat experiments](docs/COMBAT_EXPERIMENTS.md)
- [Tactical opponent](docs/TACTICAL_OPPONENT.md)
- [Control points](docs/CONTROL_POINTS.md)
- [AI roadmap](docs/AI_ROADMAP.md)
- [Overflow movement experiment](docs/OVERFLOW_EXPERIMENT.md)
- [Agent instructions](AGENTS.md)

## Licensing

The project is publicly readable. The owner intends a source-available, non-commercial license with reciprocal source-sharing obligations and separate commercial licensing. The final project license is pending owner approval. Third-party dependencies retain their respective licenses. See the research note for references.
