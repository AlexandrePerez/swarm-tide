import { Session } from 'node:inspector/promises';
import { StrategicBot } from '../src/ai/strategic-bot.ts';
import { battlefieldFor } from '../src/ai/battlefield.ts';
import { percentile } from '../src/metrics.ts';
import { customMapScenario } from './scenario.ts';
import type { TargetCommand } from '../src/simulation/types.ts';

async function measure(size: 'large' | 'xl', population: number, sampling: boolean) {
  const sim = customMapScenario(size, population);
  battlefieldFor(sim);
  const bots = sim.players.slice(1).map(player => new StrategicBot(player));
  const simulation: number[] = [], ai: number[] = [], total: number[] = [];
  const session = sampling ? new Session() : undefined;
  session?.connect();
  for (let tick = 0; tick < 360; tick++) {
    if (tick === 120 && session) {
      await session.post('Profiler.enable');
      await session.post('Profiler.setSamplingInterval', { interval: 1000 });
      await session.post('Profiler.start');
    }
    const start = performance.now();
    const commands: TargetCommand[] = bots.flatMap(bot => bot.command(sim) ?? []);
    if (tick % 60 === 0) commands.push({ tick, playerId: 0, x: Math.floor(sim.config.width * 2 / 3),
      y: Math.floor(sim.config.height * (tick % 120 === 0 ? 1 : 2) / 3) });
    const afterAI = performance.now();
    sim.step(commands);
    const end = performance.now();
    if (tick >= 120) {
      ai.push(afterAI - start);
      simulation.push(end - afterAI);
      total.push(end - start);
    }
  }
  if (session) {
    const { profile } = await session.post('Profiler.stop');
    session.disconnect();
    const nodes = new Map(profile.nodes.map(node => [node.id, node.callFrame]));
    const counts = new Map<string, number>();
    for (const id of profile.samples ?? []) {
      const frame = nodes.get(id);
      const file = frame?.url.split('/').pop();
      const name = `${frame?.functionName || '(anonymous)'}${file ? ' · ' + file : ''}`;
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    const samples = profile.samples?.length ?? 0;
    console.log(JSON.stringify({ size, population, samples, hottest: [...counts].sort((a, b) => b[1] - a[1]).slice(0, 10)
      .map(([name, count]) => ({ name, percent: +(100 * count / samples).toFixed(1) })) }));
  } else {
    console.log(JSON.stringify({ size, population, hash: sim.hash(), survivors: sim.population,
      simulationP95: percentile(simulation, .95), aiP95: percentile(ai, .95),
      totalMedian: percentile(total, .5), totalP95: percentile(total, .95) }));
  }
}

for (const [size, population] of [['large', 25000], ['xl', 50000]] as const) {
  await measure(size, population, process.argv.includes('--sample'));
}
