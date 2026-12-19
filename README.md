# Swarm Tide

**Control the swarm. Turn the tide.**

Swarm Tide is a mobile-first real-time strategy game about directing a single swarm and winning through positioning, geometry and local combat. This experimental prototype explores movement and combat on an empty battlefield.

## Development

Use Node.js 24 and npm (or pnpm with the committed lockfile).

```sh
pnpm install --frozen-lockfile
pnpm dev
pnpm test
pnpm build
pnpm bench
pnpm exec playwright install
pnpm test:e2e
```

In the sandbox, drag or tap the map to move the cyan swarm's target. Switch the opponent to manual control to experiment with both sides. Change simulation rules and press Reset to start a fresh run. The replay controls export, import, play and verify runs.

For a phone on the same local network, run `pnpm dev --host 0.0.0.0`, open the network URL printed by Vite and rotate to landscape. For the hosted build, use [GitHub Pages](https://alexandreperez.github.io/swarm-tide/) once deployed.

## Documentation

- [Game design](GAME_DESIGN.md)
- [Architecture](ARCHITECTURE.md)
- [Algorithm research](docs/ALGORITHM_RESEARCH.md)
- [Benchmarks](docs/BENCHMARKS.md)
- [Agent instructions](AGENTS.md)

## Licensing

The project is publicly readable. The owner intends a source-available, non-commercial license with reciprocal source-sharing obligations and separate commercial licensing. The final project license is pending owner approval. Third-party dependencies retain their respective licenses. See the research note for references.
