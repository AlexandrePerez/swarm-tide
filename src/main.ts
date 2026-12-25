import './style.css';
import { Simulation } from './simulation/engine.ts';
import { presetConfig, MAX_POPULATION } from './simulation/types.ts';
import type { Config, PlayerId } from './simulation/types.ts';
import { Recorder, Playback } from './replay.ts';
import type { Replay } from './replay.ts';
import { scriptedCommand, TacticalBot } from './bots.ts';
import { StrategicBot } from './ai/strategic-bot.ts';
import { battlefieldFor } from './ai/battlefield.ts';
import { Renderer } from './renderer.ts';
import { Input } from './input.ts';
import { Metrics } from './metrics.ts';
import { LocalTickScheduler } from './local-tick-scheduler.ts';
import { MatchClient } from './online/match-client.ts';
import { SWARM_NAMES, SWARM_COLORS } from './palette.ts';
import { MapEditor } from './map-editor.ts';
import { MAP_SIZES, populationIssue } from './simulation/custom-map.ts';
import type { MapDefinition } from './simulation/custom-map.ts';

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const value = (id: string) => Number(el<HTMLInputElement>(id).value);
const canvas = el<HTMLCanvasElement>('map');
let customMap: MapDefinition | undefined;
let sim = new Simulation(configFromForm());
let recorder = new Recorder(sim);
let tacticalBots = sim.players.map(player => new TacticalBot(player));
let strategicBots = sim.players.map(player => new StrategicBot(player));
let playback: Playback | undefined;
let paused = false;
const scheduler = new LocalTickScheduler();
let metrics = new Metrics(sim.config.playerCount);
let lastFrame = performance.now();
let verification = 0;
const renderer = new Renderer(canvas);
const input = new Input(canvas, () => sim.config, () => value('controlled-player') as PlayerId, () => !playback && !paused && sim.counts[value('controlled-player')] > 0);
const message = (text: string) => { el('replay-message').textContent = text; };
const number = (n: number) => n.toLocaleString('en-US');

function configFromForm(map?: MapDefinition, population = value('population')): Config {
  const selected = el<HTMLSelectElement>('map-select').value as Config['map'];
  const definition = map ?? (selected === 'custom' ? customMap : undefined);
  const base = presetConfig(population);
  if (definition) {
    const { width, height } = MAP_SIZES[definition.size];
    Object.assign(base, { width, height });
  }
  const cap = Math.max(base.population, Math.min(MAX_POPULATION, base.width * base.height, value('population-cap')));
  return { ...base, playerCount: definition?.playerCount ?? value('player-count') as Config['playerCount'],
    map: definition ? 'custom' : selected, ...(definition ? { customMap: definition } : {}),
    seed: value('seed'), neighbors: value('neighbors') as 4 | 8,
    lateral: value('lateral'), overflow: value('overflow'), attackRange: value('attack-range') as 1 | 2 | 3, directional: value('directional') === 1,
    flankVulnerability: value('flank-vulnerability') === 1,
    health: value('health'), damage: value('damage'), regeneration: value('regeneration'),
    controlPoints: value('control-mode') === 1 && (!definition || definition.points.length > 0), populationCap: cap,
    captureTicks: value('capture-ticks'), productionRate: value('production-rate') };
}
function loadFormConfig(config: Readonly<Config>): void {
  const fields: Record<string, number> = {
    population: config.population, 'player-count': config.playerCount, seed: config.seed, neighbors: config.neighbors, lateral: config.lateral, overflow: config.overflow,
    'attack-range': config.attackRange, directional: Number(config.directional), 'flank-vulnerability': Number(config.flankVulnerability), health: config.health,
    damage: config.damage, regeneration: config.regeneration, 'control-mode': Number(config.controlPoints),
    'population-cap': config.populationCap, 'capture-ticks': config.captureTicks, 'production-rate': config.productionRate,
  };
  const mapSelect = el<HTMLSelectElement>('map-select');
  if (config.customMap) {
    customMap = config.customMap;
    mapSelect.querySelector('option[value="custom"]')?.remove();
    mapSelect.add(new Option(customMap.name, 'custom'));
  }
  mapSelect.value = config.map;
  const population = el<HTMLSelectElement>('population');
  if (![...population.options].some(option => option.value === String(config.population))) {
    population.add(new Option(String(config.population), String(config.population)));
  }
  for (const [id, setting] of Object.entries(fields)) el<HTMLInputElement | HTMLSelectElement>(id).value = String(setting);
  syncMapControls();
}
function syncMapControls(): void {
  const definition = el<HTMLSelectElement>('map-select').value === 'custom' ? customMap : undefined;
  const players = el<HTMLSelectElement>('player-count');
  players.disabled = Boolean(definition);
  if (definition) players.value = String(definition.playerCount);
  const control = el<HTMLSelectElement>('control-mode');
  control.disabled = definition?.points.length === 0;
  if (control.disabled) control.value = '0';
  for (const option of el<HTMLSelectElement>('population').options) {
    option.disabled = Boolean(definition && populationIssue(definition, Number(option.value)));
  }
  el('open-map-editor').textContent = definition ? 'Edit map' : 'Map editor';
}
function setPaused(value: boolean): void {
  paused = value;
  scheduler.reset();
  el('pause').textContent = paused ? 'Resume' : 'Pause';
  el('mode-label').textContent = playback ? (paused ? 'REPLAY PAUSED' : 'REPLAY') : (paused ? 'PAUSED' : 'LIVE');
}
function startBattle(config: Config): void {
  sim = new Simulation(config);
  recorder = new Recorder(sim);
  playback = undefined;
  metrics = new Metrics(sim.config.playerCount);
  verification++;
  loadFormConfig(sim.config);
  syncOpponent();
  setPaused(false);
  message('New run started.');
  updateDashboard();
}
function reset(): void {
  try { startBattle(configFromForm()); }
  catch (error) { message(String(error)); }
}
function updateComparison(id: string, label: string, cyan: number, amber: number): void {
  const total = cyan + amber;
  const fill = el(id);
  fill.style.width = `${total ? 100 * cyan / total : 0}%`;
  const bar = fill.parentElement!;
  bar.classList.toggle('empty', total === 0);
  bar.setAttribute('aria-label', `${label}: Cyan ${number(Math.round(cyan))}, Amber ${number(Math.round(amber))}`);
}
function updateMultiScoreboard(): void {
  const panel = el('multi-scoreboard');
  if (!panel.children.length) {
    panel.append(document.createElement('span'));
    for (const player of sim.players) {
      const label = document.createElement('span');
      label.className = 'team-heading';
      label.style.color = SWARM_COLORS[player];
      label.textContent = SWARM_NAMES[player].toUpperCase();
      panel.append(label);
    }
    for (const [id, label] of [['population', 'Population'], ['contacts', 'Contacts'], ['damage', 'Damage/s']]) {
      const heading = document.createElement('span');
      heading.className = 'multi-label';
      heading.textContent = label;
      panel.append(heading);
      for (const player of sim.players) {
        const metric = document.createElement('strong');
        metric.id = 'multi-' + id + '-' + player;
        metric.style.color = SWARM_COLORS[player];
        panel.append(metric);
      }
      const bar = document.createElement('div');
      bar.className = 'multi-bar';
      bar.id = 'multi-' + id + '-bar';
      bar.setAttribute('role', 'img');
      for (const player of sim.players) {
        const segment = document.createElement('span');
        segment.style.background = SWARM_COLORS[player];
        bar.append(segment);
      }
      panel.append(bar);
    }
  }
  for (const [id, values] of [['population', sim.counts], ['contacts', sim.engaged], ['damage', metrics.damagePerSecond]] as const) {
    const total = values.reduce((sum, count) => sum + count, 0);
    const bar = el('multi-' + id + '-bar');
    for (const player of sim.players) {
      el('multi-' + id + '-' + player).textContent = number(Math.round(values[player]));
      (bar.children[player] as HTMLElement).style.width = (total ? 100 * values[player] / total : 0) + '%';
    }
    bar.setAttribute('aria-label', id + ': ' + sim.players.map(player => SWARM_NAMES[player] + ' ' + number(Math.round(values[player]))).join(', '));
  }
}
function updateDashboard(): void {
  const multi = sim.config.playerCount === 4;
  el('duel-scoreboard').hidden = multi;
  el('multi-scoreboard').hidden = !multi;
  if (multi) updateMultiScoreboard();
  else {
    el('cyan-count').textContent = number(sim.counts[0]);
    el('amber-count').textContent = number(sim.counts[1]);
    el('cyan-engaged').textContent = number(sim.engaged[0]);
    el('amber-engaged').textContent = number(sim.engaged[1]);
    el('cyan-dps').textContent = number(Math.round(metrics.damagePerSecond[0]));
    el('amber-dps').textContent = number(Math.round(metrics.damagePerSecond[1]));
    updateComparison('balance-fill', 'Population', sim.counts[0], sim.counts[1]);
    updateComparison('contacts-fill', 'Contacts', sim.engaged[0], sim.engaged[1]);
    updateComparison('damage-fill', 'Damage per second', metrics.damagePerSecond[0], metrics.damagePerSecond[1]);
  }
  el('tick-count').textContent = `TICK ${number(sim.tick)}`;
  const summary = el('control-summary');
  summary.hidden = !sim.config.controlPoints;
  if (sim.config.controlPoints) {
    const owned = sim.players.map(player => sim.controlPoints.filter(point => point.owner === player).length);
    summary.textContent = 'POINTS ' + owned.join('–') + ' · ' + number(sim.population) + '/' + number(sim.config.populationCap);
  }
  const end = el('end-banner');
  end.hidden = !sim.finished;
  if (!end.hidden) end.textContent = sim.alivePlayers.length === 0 ? 'Draw' : SWARM_NAMES[sim.alivePlayers[0]] + ' wins';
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
    for (const player of sim.players) {
      if (player === 0 || !sim.counts[player]) continue;
      const bot = opponentMode === 'strategic' ? strategicBots[player].command(sim)
        : opponentMode === 'tactical' ? tacticalBots[player].command(sim) : scriptedCommand(sim.tick, sim.config, player);
      if (bot && !commands.some(command => command.playerId === player)) commands.push(bot);
    }
  }
  sim.step(commands);
  recorder.record(commands);
  if (sim.finished) setPaused(true);
}
function advanceLocalTick(): boolean {
  const start = performance.now();
  nextTick();
  metrics.tick(performance.now() - start, sim.damageDealt.map(damage => damage / sim.healthScale));
  return !paused;
}

function frame(now: number): void {
  const elapsed = Math.min(now - lastFrame, 250);
  lastFrame = now;
  if (editor.isOpen) { requestAnimationFrame(frame); return; }
  if (!paused) {
    const interval = 1000 / (value('tick-rate') * value('speed'));
    scheduler.advanceFrame(elapsed, interval, advanceLocalTick);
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
let pausedBeforeEditor = false;
const editor = new MapEditor((map, population) => {
  const config = configFromForm(map, population);
  // Restore normal control points when the previous map had none and disabled the setting.
  if (el<HTMLSelectElement>('control-mode').disabled && map.points.length > 0) config.controlPoints = true;
  startBattle(config);
  openSettings(false);
}, played => {
  if (!played) setPaused(pausedBeforeEditor);
});
el('open-map-editor').onclick = () => {
  pausedBeforeEditor = paused;
  setPaused(true);
  input.clear();
  editor.open();
};
el<HTMLSelectElement>('map-select').onchange = syncMapControls;
el('settings-toggle').onclick = () => openSettings(!el('settings').classList.contains('open'));
el('close-settings').onclick = () => openSettings(false);
const matchUrl = import.meta.env.VITE_MATCHMAKING_URL ||
  (import.meta.env.DEV ? `ws://${location.hostname}:8787/match` : undefined);
if (matchUrl) {
  const button = el<HTMLButtonElement>('play-online');
  const dialog = el<HTMLDialogElement>('online-dialog');
  const online = new MatchClient(matchUrl, text => { el('online-status').textContent = text; },
    import.meta.env.DEV && import.meta.env.VITE_MATCH_RELAY_ONLY === '1' ? 'relay' : 'all');
  let wasPaused = false;
  button.hidden = false;
  button.onclick = () => {
    wasPaused = paused;
    setPaused(true);
    input.clear();
    dialog.showModal();
    online.start();
  };
  el('close-online').onclick = () => dialog.close();
  dialog.onclose = () => { online.stop(); setPaused(wasPaused); };
  window.addEventListener('pagehide', () => { if (dialog.open) dialog.close(); online.stop(); });
}
el('pause').onclick = () => {
  if (playback?.done) { message('Choose Play replay to restart.'); return; }
  if (!playback && sim.finished) { message('Reset to start a new battle.'); return; }
  setPaused(!paused);
};
el('reset').onclick = reset;
el('apply').onclick = reset;
el('tick-rate').onchange = el('speed').onchange = () => scheduler.reset();
const opponent = el<HTMLSelectElement>('opponent');
function syncOpponent(): void {
  const control = el<HTMLSelectElement>('controlled-player');
  const previous = value('controlled-player');
  control.replaceChildren(...sim.players.map(player => new Option(SWARM_NAMES[player] + ' swarm', String(player))));
  control.value = String(opponent.value === 'manual' && sim.players.includes(previous as PlayerId) ? previous : 0);
  control.disabled = opponent.value !== 'manual';
  tacticalBots = sim.players.map(player => new TacticalBot(player));
  strategicBots = sim.players.map(player => new StrategicBot(player));
  if (opponent.value === 'strategic' && !playback) battlefieldFor(sim);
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
    if (sim.config.customMap) editor.load(sim.config.customMap, sim.config.population);
    syncOpponent();
    metrics = new Metrics(sim.config.playerCount);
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
    metrics = new Metrics(sim.config.playerCount);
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
