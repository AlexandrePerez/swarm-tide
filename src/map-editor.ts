import { SWARM_COLORS, SWARM_NAMES } from './palette.ts';
import { createTerrain } from './simulation/terrain.ts';
import { POPULATIONS } from './simulation/types.ts';
import type { PlayerCount, Point } from './simulation/types.ts';
import { EDITOR_HEIGHT, EDITOR_WIDTH, MAP_SIZES, MAX_MAP_BYTES, MAX_MAP_POINTS, mapIssue, newMap, parseMap, populationIssue } from './simulation/custom-map.ts';
import type { MapDefinition, MapIssue, MapSize, SpawnZone } from './simulation/custom-map.ts';

const element = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById('editor-' + id) as T;
const cellOf = ({ x, y }: Point) => y * EDITOR_WIDTH + x;
const rectangle = (a: Point, b: Point): SpawnZone => ({
  x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x) + 1, height: Math.abs(a.y - b.y) + 1,
});
const HISTORY_LIMIT = 60;

interface Stroke {
  pointer: number;
  tool: string;
  start: Point;
  end: Point;
  walls: Set<number>;
  erased: Set<number>;
}

export class MapEditor {
  private readonly dialog = document.getElementById('map-editor') as HTMLDialogElement;
  private readonly canvas = element<HTMLCanvasElement>('canvas');
  private readonly context = this.canvas.getContext('2d')!;
  private readonly name = element<HTMLInputElement>('name');
  private readonly size = element<HTMLSelectElement>('size');
  private readonly players = element<HTMLSelectElement>('players');
  private readonly tool = element<HTMLSelectElement>('tool');
  private readonly population = element<HTMLSelectElement>('population');
  private readonly file = element<HTMLInputElement>('file');
  private draft = newMap();
  private stroke?: Stroke;
  private issue?: MapIssue;
  private readonly undo: MapDefinition[] = [];
  private readonly redo: MapDefinition[] = [];
  private importRequest = 0;
  private renaming = false;

  constructor(private readonly play: (map: MapDefinition, population: number) => void,
    private readonly leave: (played: boolean) => void) {
    this.size.replaceChildren(...Object.entries(MAP_SIZES).map(([key, { label, width, height }]) =>
      new Option(`${label} · ${width} × ${height}`, key)));
    this.population.replaceChildren(...POPULATIONS.map(value => new Option(value.toLocaleString('en-US'), String(value))));
    this.setPopulation(MAP_SIZES.standard.population);
    this.name.oninput = () => {
      if (!this.renaming) this.remember();
      this.renaming = true;
      this.draft = { ...this.draft, name: this.name.value };
      this.refresh();
    };
    this.name.onblur = () => { this.renaming = false; };
    this.size.onchange = () => this.commit({ ...this.draft, size: this.size.value as MapSize });
    this.players.onchange = () => {
      const playerCount = Number(this.players.value) as PlayerCount;
      this.commit({ ...this.draft, playerCount,
        spawns: Array.from({ length: playerCount }, (_, player) => this.draft.spawns[player] ?? null) });
    };
    this.population.onchange = () => this.refresh();
    element('undo').onclick = () => this.restore(this.undo, this.redo);
    element('redo').onclick = () => this.restore(this.redo, this.undo);
    element('close').onclick = () => this.close(false);
    this.dialog.oncancel = event => { event.preventDefault(); this.close(false); };
    element('new').onclick = () => this.commit({ ...newMap(this.draft.playerCount), size: this.draft.size });
    element('template').onclick = () => {
      const terrain = createTerrain({ width: EDITOR_WIDTH, height: EDITOR_HEIGHT, map: 'obstacles' });
      this.commit({ ...newMap(this.draft.playerCount), name: 'Three gates remix', size: this.draft.size,
        walls: Array.from(terrain.keys()).filter(cell => terrain[cell]) });
    };
    element('play').onclick = () => {
      try {
        this.play(parseMap(this.draft), Number(this.population.value));
        this.close(true);
      } catch (error) { this.report(messageOf(error), true); }
    };
    element('export').onclick = () => this.export();
    element('import').onclick = () => this.file.click();
    this.file.onchange = () => void this.import();
    this.canvas.onpointerdown = event => this.beginStroke(event);
    this.canvas.onpointermove = event => this.moveStroke(event);
    this.canvas.onpointerup = event => this.endStroke(event);
    this.canvas.onpointercancel = event => this.cancelStroke(event);
    this.canvas.onlostpointercapture = event => this.cancelStroke(event);
    this.sync();
  }

  get isOpen(): boolean { return this.dialog.open; }

  open(): void {
    this.refresh();
    this.dialog.showModal();
  }

  load(map: MapDefinition, population: number): void {
    this.setPopulation(population);
    this.commit(map);
  }

  private close(played: boolean): void {
    this.importRequest++;
    this.stroke = undefined;
    this.dialog.close();
    this.leave(played);
  }

  private setPopulation(population: number): void {
    const value = String(population);
    if (![...this.population.options].some(option => option.value === value)) this.population.add(new Option(value, value));
    this.population.value = value;
  }

  private remember(): void {
    this.undo.push(this.draft);
    if (this.undo.length > HISTORY_LIMIT) this.undo.shift();
    this.redo.length = 0;
  }

  private commit(map: MapDefinition): void {
    this.remember();
    this.draft = map;
    this.sync();
  }

  private restore(history: MapDefinition[], other: MapDefinition[]): void {
    const previous = history.pop();
    if (!previous) return;
    other.push(this.draft);
    this.draft = previous;
    this.sync();
  }

  private sync(): void {
    this.renaming = false;
    this.name.value = this.draft.name;
    this.size.value = this.draft.size;
    this.players.value = String(this.draft.playerCount);
    const previousTool = this.tool.value;
    this.tool.options.length = 3;
    this.draft.spawns.forEach((_, player) => this.tool.add(new Option(`Draw ${SWARM_NAMES[player]} spawn`, String(player))));
    this.tool.value = [...this.tool.options].some(option => option.value === previousTool) ? previousTool : 'wall';
    this.refresh();
  }

  private refresh(): void {
    element<HTMLButtonElement>('undo').disabled = this.undo.length === 0;
    element<HTMLButtonElement>('redo').disabled = this.redo.length === 0;
    const layoutIssue = mapIssue(this.draft);
    const issue = layoutIssue ?? populationIssue(this.draft, Number(this.population.value));
    this.issue = issue;
    element<HTMLButtonElement>('play').disabled = Boolean(issue);
    element<HTMLButtonElement>('export').disabled = Boolean(layoutIssue);
    const recommended = MAP_SIZES[this.draft.size].population.toLocaleString('en-US');
    this.report(issue?.message ?? `Ready to play · ${recommended} particles suggested for this size.`, Boolean(issue));
    this.draw();
  }

  private report(text: string, error = false): void {
    const status = element('status');
    status.textContent = text;
    status.toggleAttribute('data-error', error);
  }

  private pointAt(event: PointerEvent): Point {
    const bounds = this.canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(EDITOR_WIDTH - 1, Math.floor((event.clientX - bounds.left) * EDITOR_WIDTH / bounds.width))),
      y: Math.max(0, Math.min(EDITOR_HEIGHT - 1, Math.floor((event.clientY - bounds.top) * EDITOR_HEIGHT / bounds.height))),
    };
  }

  private beginStroke(event: PointerEvent): void {
    if (event.button !== 0 || this.stroke) return;
    const point = this.pointAt(event);
    this.canvas.setPointerCapture(event.pointerId);
    this.stroke = { pointer: event.pointerId, tool: this.tool.value, start: point, end: point,
      walls: new Set(this.draft.walls), erased: new Set() };
    this.moveStroke(event);
  }

  private moveStroke(event: PointerEvent): void {
    const stroke = this.stroke;
    if (!stroke || stroke.pointer !== event.pointerId) return;
    const point = this.pointAt(event);
    if (stroke.tool === 'wall' || stroke.tool === 'erase') {
      const start = stroke.end;
      const dx = point.x - start.x, dy = point.y - start.y;
      const steps = Math.max(1, Math.abs(dx), Math.abs(dy));
      for (let step = 0; step <= steps; step++) {
        const cell = cellOf({ x: Math.round(start.x + dx * step / steps), y: Math.round(start.y + dy * step / steps) });
        if (stroke.tool === 'wall') stroke.walls.add(cell);
        else { stroke.walls.delete(cell); stroke.erased.add(cell); }
      }
    }
    stroke.end = point;
    this.draw();
  }

  private endStroke(event: PointerEvent): void {
    const stroke = this.stroke;
    if (!stroke || stroke.pointer !== event.pointerId) return;
    this.moveStroke(event);
    this.stroke = undefined;
    const { tool, end } = stroke;
    if (tool === 'wall' || tool === 'erase') {
      this.commit({ ...this.draft, walls: [...stroke.walls],
        points: this.draft.points.filter(point => !stroke.erased.has(cellOf(point))) });
    } else if (tool === 'point') {
      this.draw();
      if (this.draft.points.some(point => cellOf(point) === cellOf(end))) return;
      if (this.draft.points.length >= MAX_MAP_POINTS) { this.report('A map can have up to eight control points.', true); return; }
      this.commit({ ...this.draft, points: [...this.draft.points, end] });
    } else {
      this.commit({ ...this.draft, spawns: this.draft.spawns.map((zone, player) =>
        player === Number(tool) ? rectangle(stroke.start, end) : zone) });
    }
  }

  private cancelStroke(event: PointerEvent): void {
    if (this.stroke?.pointer !== event.pointerId) return;
    this.stroke = undefined;
    this.draw();
  }

  private draw(): void {
    const ctx = this.context;
    const scale = this.canvas.width / EDITOR_WIDTH;
    const stroke = this.stroke;
    ctx.fillStyle = '#09131d';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.fillStyle = '#597383';
    for (const cell of stroke?.walls ?? this.draft.walls) {
      ctx.fillRect(cell % EDITOR_WIDTH * scale, Math.floor(cell / EDITOR_WIDTH) * scale, scale, scale);
    }
    ctx.strokeStyle = '#ffffff10';
    ctx.beginPath();
    for (let x = 1; x < EDITOR_WIDTH; x++) { ctx.moveTo(x * scale, 0); ctx.lineTo(x * scale, this.canvas.height); }
    for (let y = 1; y < EDITOR_HEIGHT; y++) { ctx.moveTo(0, y * scale); ctx.lineTo(this.canvas.width, y * scale); }
    ctx.stroke();
    this.draft.spawns.forEach((zone, player) => {
      const preview = stroke?.tool === String(player) ? rectangle(stroke.start, stroke.end) : zone;
      if (!preview) return;
      const { x, y, width, height } = preview;
      ctx.fillStyle = SWARM_COLORS[player] + '44';
      ctx.strokeStyle = SWARM_COLORS[player];
      ctx.fillRect(x * scale, y * scale, width * scale, height * scale);
      ctx.strokeRect(x * scale + 1, y * scale + 1, width * scale - 2, height * scale - 2);
    });
    for (const point of this.draft.points) {
      if (stroke?.erased.has(cellOf(point))) continue;
      ctx.fillStyle = '#e0edff';
      ctx.beginPath();
      ctx.arc((point.x + .5) * scale, (point.y + .5) * scale, scale * .45, 0, 2 * Math.PI);
      ctx.fill();
    }
    if (!stroke && this.issue?.cell !== undefined) {
      const cell = this.issue.cell;
      ctx.strokeStyle = '#ffba88';
      ctx.strokeRect(cell % EDITOR_WIDTH * scale - 2, Math.floor(cell / EDITOR_WIDTH) * scale - 2, scale + 4, scale + 4);
    }
  }

  private export(): void {
    try {
      const map = parseMap(this.draft);
      const url = URL.createObjectURL(new Blob([JSON.stringify(map, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      const slug = map.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      link.download = `${slug || 'swarm-tide'}.map.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.report('Map exported.');
    } catch (error) { this.report(messageOf(error), true); }
  }

  private async import(): Promise<void> {
    const file = this.file.files?.[0];
    this.file.value = '';
    if (!file) return;
    const request = ++this.importRequest;
    const before = this.draft;
    try {
      if (file.size > MAX_MAP_BYTES) throw new Error('Map files must be 64 KB or smaller.');
      const map = parseMap(JSON.parse(await file.text()));
      if (request !== this.importRequest || before !== this.draft || this.stroke) return;
      this.commit(map);
      if (!this.issue) this.report('Map imported.');
    } catch (error) {
      if (request === this.importRequest) this.report(`Import failed: ${messageOf(error)}`, true);
    }
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
