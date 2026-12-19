import './style.css';
import { Simulation } from './simulation/engine.ts';
import { presetConfig, MAX_POPULATION } from './simulation/types.ts';
import type { Config, PlayerId } from './simulation/types.ts';
import { Recorder, Playback } from './replay.ts';
import type { Replay } from './replay.ts';
import { scriptedCommand, TacticalBot } from './bots.ts';
import { Renderer } from './renderer.ts';
import { Input } from './input.ts';
import { Metrics } from './metrics.ts';

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const value = (id: string) => Number(el<HTMLInputElement>(id).value);
const canvas = el<HTMLCanvasElement>('map');
let sim = new Simulation(configFromForm());
let recorder = new Recorder(sim);
let tacticalBot = new TacticalBot();
let playback: Playback | undefined;
let paused = false;
let accumulator = 0;
let metrics = new Metrics();
let lastFrame = performance.now();
let verification = 0;
const renderer = new Renderer(canvas);
const input = new Input(canvas, () => sim.config, () => value('controlled-player') as PlayerId, () => !playback && !paused);
const message = (text: string) => { el('replay-message').textContent = text; };
const number = (n: number) => n.toLocaleString('en-US');

function configFromForm(): Config {
  const base = presetConfig(value('population'));
  const cap = Math.max(base.population, Math.min(MAX_POPULATION, base.width * base.height, value('population-cap')));
  el<HTMLInputElement>('population-cap').value = String(cap);
  return { ...base, map: el<HTMLSelectElement>('map-select').value as Config['map'], seed: value('seed'), neighbors: value('neighbors') as 4 | 8,
    lateral: value('lateral'), attackRange: value('attack-range') as 1 | 2 | 3, directional: value('directional') === 1,
    health: value('health'), damage: value('damage'), regeneration: value('regeneration'),
    controlPoints: value('control-mode') === 1, populationCap: cap,
    captureTicks: value('capture-ticks'), productionRate: value('production-rate') };
}
function loadFormConfig(config: Readonly<Config>): void {
  const fields: Record<string, number> = {
    population: config.population, seed: config.seed, neighbors: config.neighbors, lateral: config.lateral,
    'attack-range': config.attackRange, directional: Number(config.directional), health: config.health,
    damage: config.damage, regeneration: config.regeneration, 'control-mode': Number(config.controlPoints),
    'population-cap': config.populationCap, 'capture-ticks': config.captureTicks, 'production-rate': config.productionRate,
  };
  el<HTMLSelectElement>('map-select').value = config.map;
  const population = el<HTMLSelectElement>('population');
  if (![...population.options].some(option => option.value === String(config.population))) {
    population.add(new Option(String(config.population), String(config.population)));
  }
  for (const [id, setting] of Object.entries(fields)) el<HTMLInputElement | HTMLSelectElement>(id).value = String(setting);
}
function setPaused(value: boolean): void {
  paused = value;
  accumulator = 0;
  el('pause').textContent = paused ? 'Resume' : 'Pause';
  el('mode-label').textContent = playback ? (paused ? 'REPLAY PAUSED' : 'REPLAY') : (paused ? 'PAUSED' : 'LIVE');
}
function reset(): void {
  try {
    sim = new Simulation(configFromForm());
    recorder = new Recorder(sim);
    tacticalBot = new TacticalBot();
    playback = undefined;
    metrics = new Metrics();
    verification++;
    input.clear();
    setPaused(false);
    message('New run started.');
    updateDashboard();
  } catch (error) { message(String(error)); }
}
function updateComparison(id: string, label: string, cyan: number, amber: number): void {
  const total = cyan + amber;
  const fill = el(id);
  fill.style.width = `${total ? 100 * cyan / total : 0}%`;
  const bar = fill.parentElement!;
  bar.classList.toggle('empty', total === 0);
  bar.setAttribute('aria-label', `${label}: Cyan ${number(Math.round(cyan))}, Amber ${number(Math.round(amber))}`);
}
function updateDashboard(): void {
  el('cyan-count').textContent = number(sim.counts[0]);
  el('amber-count').textContent = number(sim.counts[1]);
  el('cyan-engaged').textContent = number(sim.engaged[0]);
  el('amber-engaged').textContent = number(sim.engaged[1]);
  el('cyan-dps').textContent = number(Math.round(metrics.damagePerSecond[0]));
  el('amber-dps').textContent = number(Math.round(metrics.damagePerSecond[1]));
  updateComparison('balance-fill', 'Population', ...sim.counts);
  updateComparison('contacts-fill', 'Contacts', ...sim.engaged);
  updateComparison('damage-fill', 'Damage per second', ...metrics.damagePerSecond);
  el('tick-count').textContent = `TICK ${number(sim.tick)}`;
  const summary = el('control-summary');
  summary.hidden = !sim.config.controlPoints;
  if (sim.config.controlPoints) {
    const cyan = sim.controlPoints.filter(point => point.owner === 0).length;
    const amber = sim.controlPoints.filter(point => point.owner === 1).length;
    summary.textContent = `POINTS ${cyan}–${amber} · ${number(sim.counts[0] + sim.counts[1])}/${number(sim.config.populationCap)}`;
  }
  const end = el('end-banner');
  end.hidden = sim.counts[0] > 0 && sim.counts[1] > 0;
  if (!end.hidden) end.textContent = sim.counts[0] === sim.counts[1] ? 'Draw' : sim.counts[0] > 0 ? 'Cyan wins' : 'Amber wins';
  el('hash').textContent = sim.hash();
}
function nextTick(): void {
  if (playback) {
    playback.step();
    if (playback.done) {
      setPaused(true);
      message(playback.verify() ? `Replay matched • ${sim.hash()}` : 'Replay hash mismatch');
    }
    return;
  }
  const { commands, delay } = input.consume(sim.tick);
  if (delay !== undefined) metrics.inputDelay = delay;
  const opponentMode = el<HTMLSelectElement>('opponent').value;
  if (opponentMode !== 'manual') {
    const bot = opponentMode === 'tactical' ? tacticalBot.command(sim) : scriptedCommand(sim.tick, sim.config);
    if (bot && !commands.some(command => command.playerId === 1)) commands.push(bot);
  }
  sim.step(commands);
  recorder.record(commands);
  if (!sim.counts[0] || !sim.counts[1]) setPaused(true);
}
function frame(now: number): void {
  const elapsed = Math.min(now - lastFrame, 250);
  lastFrame = now;
  if (!paused) {
    const interval = 1000 / (value('tick-rate') * value('speed'));
    accumulator = Math.min(accumulator + elapsed, interval * 5);
    while (!paused && accumulator >= interval) {
      accumulator -= interval;
      const start = performance.now();
      nextTick();
      metrics.tick(performance.now() - start, sim.damageDealt[0] / sim.healthScale, sim.damageDealt[1] / sim.healthScale);
    }
  }
  renderer.render(sim);
  if (metrics.frame(now)) {
    el('fps').textContent = metrics.fps.toFixed(0);
    el('tps').textContent = metrics.ticksPerSecond.toFixed(0);
    el('median').textContent = `${metrics.median.toFixed(2)} ms`;
    el('p95').textContent = `${metrics.p95.toFixed(2)} ms`;
    el('input-delay').textContent = metrics.inputDelay === undefined ? '—' : `${metrics.inputDelay.toFixed(1)} ms`;
    const memory = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
    el('memory').textContent = memory ? `${(memory.usedJSHeapSize / 1048576).toFixed(1)} MiB` : '—';
    updateDashboard();
  }
  requestAnimationFrame(frame);
}

function currentReplay(): Replay { return playback?.replay ?? recorder.finish(sim); }
function openSettings(open: boolean): void {
  el('settings').classList.toggle('open', open);
  el('settings-toggle').setAttribute('aria-expanded', String(open));
}
el('settings-toggle').onclick = () => openSettings(!el('settings').classList.contains('open'));
el('close-settings').onclick = () => openSettings(false);
el('pause').onclick = () => {
  if (playback?.done) { message('Choose Play replay to restart.'); return; }
  setPaused(!paused);
};
el('reset').onclick = reset;
el('apply').onclick = reset;
const opponent = el<HTMLSelectElement>('opponent');
function syncOpponent(): void {
  const control = el<HTMLSelectElement>('controlled-player');
  if (opponent.value !== 'manual') control.value = '0';
  control.disabled = opponent.value !== 'manual';
  tacticalBot = new TacticalBot();
  input.clear();
}
opponent.onchange = syncOpponent;
syncOpponent();
el('export').onclick = () => {
  const blob = new Blob([JSON.stringify(currentReplay())], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = `swarm-tide-${sim.tick}.json`; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  message('Replay exported.');
};
const file = el<HTMLInputElement>('replay-file');
el('import').onclick = () => file.click();
file.onchange = async () => {
  try {
    if (!file.files?.[0]) return;
    const candidate = JSON.parse(await file.files[0].text()) as Replay;
    playback = new Playback(candidate);
    verification++;
    sim = playback.sim;
    loadFormConfig(sim.config);
    metrics = new Metrics();
    input.clear();
    setPaused(true);
    message(`Imported replay • ${candidate.endTick} ticks. Settings copied for a new run.`);
    updateDashboard();
  } catch (error) { message(`Import failed: ${String(error)}`); }
  finally { file.value = ''; }
};
el('replay').onclick = () => {
  try {
    playback = new Playback(currentReplay());
    verification++;
    sim = playback.sim;
    metrics = new Metrics();
    input.clear();
    setPaused(playback.done);
    if (playback.done) message(playback.verify() ? 'Replay matched.' : 'Replay hash mismatch.');
    else message('Playing recorded commands.');
    updateDashboard();
  } catch (error) { message(String(error)); }
};
el('verify').onclick = () => {
  try {
    const run = new Playback(currentReplay());
    const token = ++verification;
    setPaused(true);
    message('Verifying replay...');
    const batch = () => {
      if (token !== verification) return;
      const start = performance.now();
      while (!run.done && performance.now() - start < 12) run.step();
      if (run.done) message(run.verify() ? `Verified • ${run.sim.hash()}` : `Mismatch • ${run.sim.hash()}`);
      else { message(`Verifying tick ${run.sim.tick} / ${run.replay.endTick}`); setTimeout(batch, 0); }
    };
    setTimeout(batch, 0);
  } catch (error) { message(String(error)); }
};

updateDashboard();
requestAnimationFrame(frame);
