/**
 * Round R24, slice 3: the Master board's own toolbar (the dock), as plain functions (companion/timmy-app/src/master-dock.js):
 * its buttons and the generic tools it leaves out, the words it draws and puts in the message line, where Tidy puts the
 * nodes, and what its drawing functions draw (read from a recording 2D context: no browser, no tldraw).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ASK_MAX, DOCK, DROPPED_ACTIONS, KEPT_TOOLS, NOTE_MAX, NOTE_SHAPE, TIDY_GAP, askText, brushLabel, drawBrush, drawFrame, drawGhost, drawWire, hintOf, nameOfItem, selectionLabel, tidyPlan,
} from '../companion/timmy-app/src/master-dock.js';
import { openable } from '../companion/timmy-app/src/master-words.js';

type Node = { id: string; role: string; x: number; y: number; w: number; h: number };
const AMBER = '#FFB000';
const LOOK = { zoom: 1, stroke: AMBER, hair: '#FFB0008C', fill: '#FFB00014', ground: '#000000' };

/** A 2D context that records what is drawn on it: [name, ...numbers or text] per call, and the styles set. */
function recorder() {
  const calls: Array<[string, ...unknown[]]> = [];
  const ctx: Record<string, unknown> = { measureText: (t: string) => ({ width: t.length * 6 }) };
  for (const name of ['fillRect', 'strokeRect', 'beginPath', 'moveTo', 'lineTo', 'stroke', 'fill', 'arc', 'fillText', 'setLineDash', 'save', 'restore']) {
    ctx[name] = (...args: unknown[]) => { calls.push([name, ...args.map((a) => (Array.isArray(a) ? a.slice() : a))]); };
  }
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls, of: (name: string) => calls.filter((c) => c[0] === name), style: () => ctx };
}

describe('the dock’s buttons (round R24, slice 3)', () => {
  it('nine buttons of Timmy’s own, between the four and the ten the operator asked for, each with a label and what it does', () => {
    expect(DOCK.map((d) => d.label)).toEqual(['Pick', 'Move', 'Harness', 'Workflow', 'Wire', 'Note', 'Ask', 'Tidy', 'Fit']);
    expect(DOCK.length).toBeGreaterThanOrEqual(4);
    expect(DOCK.length).toBeLessThanOrEqual(10);
    expect(new Set(DOCK.map((d) => d.id)).size).toBe(DOCK.length);
    for (const d of DOCK) expect(d.about.length, d.id).toBeGreaterThan(12);
    // each key is one button's alone
    const keys = DOCK.map((d) => d.key).filter(Boolean);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toEqual(['V', 'H', 'W', 'N', 'A', '⇧1']);
  });

  it('keeps tldraw’s select and hand tools (Pick and Move) and no other generic tool; drops the actions that start one', () => {
    expect([...KEPT_TOOLS]).toEqual(['select', 'hand']);
    for (const generic of ['draw', 'eraser', 'arrow', 'text', 'note', 'asset', 'rectangle', 'laser', 'highlight', 'frame', 'line', 'embed']) expect(KEPT_TOOLS).not.toContain(generic);
    expect([...DROPPED_ACTIONS].sort()).toEqual(['insert-embed', 'insert-media', 'select-geo-tool', 'select-zoom-tool', 'toggle-dark-mode', 'toggle-tool-lock']);
    // every action dropped is one tldraw 5.5.2 really has (a name of none would drop nothing, silently)
    const actions = readFileSync(join(process.cwd(), 'node_modules', 'tldraw', 'dist-cjs', 'lib', 'ui', 'context', 'actions.js'), 'utf8');
    for (const id of DROPPED_ACTIONS) expect(actions, id).toContain(`id: "${id}"`);
    const tools = readFileSync(join(process.cwd(), 'node_modules', 'tldraw', 'dist-cjs', 'lib', 'ui', 'hooks', 'useTools.js'), 'utf8');
    for (const id of KEPT_TOOLS) expect(tools, id).toContain(`id: "${id}"`);
  });

  it('the selection frame is drawn from a reading the installed tldraw has (else tldraw draws its own frame)', () => {
    const source = readFileSync(join(process.cwd(), 'node_modules', 'tldraw', 'dist-cjs', 'lib', 'overlays', 'SelectionForegroundOverlayUtil.js'), 'utf8');
    for (const part of ['static type = "selection_foreground"', '_computeSelectionState()', 'shouldDisplayBox', 'showResizeHandles', 'hideAlternateCornerHandles', 'showOnlyOneHandle', 'expandOffsetX']) expect(source, part).toContain(part);
    expect(readFileSync(join(process.cwd(), 'node_modules', 'tldraw', 'dist-cjs', 'lib', 'overlays', 'BrushOverlayUtil.js'), 'utf8')).toContain('static type = "brush"');
  });

  it('the note’s shape and its size limit', () => {
    expect(NOTE_SHAPE).toBe('timmy-note');
    expect(NOTE_MAX).toBe(2000);
  });
});

describe('the dock’s words', () => {
  it('the frame’s label: one node by its kind and name, several by their count', () => {
    expect(selectionLabel([])).toBe('');
    expect(selectionLabel([{ role: 'session', title: 'rig', session: 's_abc' }])).toBe('TERMINAL · rig');
    expect(selectionLabel([{ role: 'agent', title: 'Timmy' }])).toBe('AGENT · Timmy');
    expect(selectionLabel([{ role: 'tag', kind: 'integration', title: 'Slack' }])).toBe('INTEGRATION · Slack');
    expect(selectionLabel([{ role: 'tag', kind: 'skill', title: 'Release notes' }])).toBe('SKILL · Release notes');
    expect(selectionLabel([{ role: 'note', text: 'have the rig refactor the parser; keep the tests green' }])).toBe('NOTE · have the rig refactor the p…');
    expect(selectionLabel([{ role: 'note', text: '   ' }])).toBe('NOTE');
    expect(selectionLabel([{ role: 'wire', kind: 'wired' }])).toBe('WIRE');
    expect(selectionLabel([{ role: 'drawing', title: 'geo' }])).toBe('DRAWING');
    expect(selectionLabel([{ role: 'agent' }, { role: 'log' }])).toBe('2 NODES');
    expect(selectionLabel([{ role: 'agent' }, { role: 'session' }, { role: 'wire' }, { role: 'drawing' }])).toBe('2 NODES · 1 WIRE · 1 DRAWING');
    expect(selectionLabel([{ role: 'wire' }, { role: 'wire' }])).toBe('2 WIRES');
  });

  it('the drag box’s count', () => {
    expect([brushLabel(0), brushLabel(1), brushLabel(7)]).toEqual(['', '1 NODE', '7 NODES']);
  });

  it('Ask: one line a node, in the person’s message, then a line to write on; nothing for a drawing or an empty note', () => {
    expect(askText([])).toBe('');
    expect(askText([{ role: 'drawing', title: 'geo' }, { role: 'note', text: '  ' }])).toBe('');
    expect(askText([{ role: 'note', text: 'keep the tests green' }])).toBe('About this on the board:\n- note: “keep the tests green”\n\n');
    expect(askText([
      { role: 'agent', title: 'Timmy' },
      { role: 'session', session: 's_abc12345', title: 'rig', state: 'open', agents: true },
      { role: 'session', session: 's_def67890', title: 'sh', state: 'ended', agents: false },
      { role: 'plan', title: 'opencode' },
      { role: 'tool', title: 'mcp__files__read' },
      { role: 'tag', kind: 'skill', ref: 'release-notes', title: 'Release notes' },
      { role: 'tag', kind: 'integration', ref: 'slack', title: 'Slack' },
      { role: 'log', title: 'Session receipts' },
      { role: 'op', title: 'Animate an image' },
      { role: 'display', title: 'part.step', path: 'out/part.step' },
      { role: 'wire', kind: 'wired', from: 'a note', to: 'session s_abc12345' },
      { role: 'wire', kind: 'may-use', from: 'the agent', to: 'session s_abc12345' },
      { role: 'wire', kind: 'wired', from: '', to: 'session s_abc12345' },
    ])).toBe([
      'About these on the board:',
      '- the agent’s own node',
      '- session s_abc12345 (rig), open, open to the agent',
      '- session s_def67890 (sh), ended, not open to the agent',
      '- a session the agent asked for (opencode), not opened',
      '- tool mcp__files__read',
      '- skill release-notes',
      '- integration Slack',
      '- the session receipts',
      '- workflow node Animate an image',
      '- file out/part.step',
      '- wire: a note is wired to session s_abc12345',
      '- wire: the agent may use session s_abc12345',
      '', '',
    ].join('\n'));
  });

  it('Ask keeps a note to one line without control or invisible characters, and the whole within the message line’s room', () => {
    const odd = `first line\nsecond\tline\u0007 with a bell, a zero\u200bwidth space and a right\u202eto-left mark`;
    expect(askText([{ role: 'note', text: odd }])).toBe('About this on the board:\n- note: “first line second line with a bell, a zero width space and a right to-left mark”\n\n');
    const long = askText([{ role: 'note', text: 'x'.repeat(5000) }]);
    expect(long.length).toBeLessThan(700);
    expect(long).toMatch(/x…”\n\n$/);
    const many = askText(Array.from({ length: 400 }, (_, i) => ({ role: 'tool', title: `tool_number_${i}_with_a_long_name` })));
    expect(many.length).toBeLessThanOrEqual(ASK_MAX);
    expect(many).toMatch(/- \(and \d+ more picked nodes, not listed\)\n\n$/);
  });

  it('a node’s short name, for a wire’s two ends', () => {
    expect(nameOfItem({ role: 'agent' })).toBe('the agent');
    expect(nameOfItem({ role: 'session', session: 's_abc', title: 'rig' })).toBe('session s_abc');
    expect(nameOfItem({ role: 'note', text: 'anything' })).toBe('a note');
    expect(nameOfItem({ role: 'tag', kind: 'skill', ref: 'release-notes' })).toBe('skill release-notes');
    expect(nameOfItem({ role: 'display', title: 'part.step' })).toBe('file part.step');
    expect(nameOfItem(null)).toBe('');
  });

  it('what the dock says while a tool waits for the board', () => {
    expect(hintOf({ tool: 'select', placing: null, wiring: null })).toBe('');
    expect(hintOf({ tool: 'hand', placing: null, wiring: null })).toBe('');
    expect(hintOf({ tool: 'timmy-place', placing: { words: 'rig’s terminal' }, wiring: null })).toBe('Click the board where rig’s terminal goes. Enter puts it in the middle of the view. Esc cancels.');
    expect(hintOf({ tool: 'timmy-place', placing: null, wiring: null })).toBe('');
    expect(hintOf({ tool: 'timmy-wire', placing: null, wiring: null })).toBe('Drag from one node to another. Esc goes back to Pick.');
    expect(hintOf({ tool: 'timmy-wire', placing: null, wiring: { from: 'shape:a', to: null } })).toBe('Now the node this wire goes to (release on it, or click it). Esc cancels.');
  });

  it('whether a session can be opened from this page, and why not, from the companion’s own state', () => {
    const tmux = { id: 'tmux', available: true };
    expect(openable(null)).toEqual({ ok: false, why: 'Reading…' });
    expect(openable({ operator: false, sessionsRefused: 'Only the operator opens sessions.', here: true, engines: [tmux] })).toEqual({ ok: false, why: 'Only the operator opens sessions.' });
    expect(openable({ operator: true, here: false, engines: [tmux] })).toEqual({ ok: false, why: 'Sessions are opened only from a page on the computer Timmy runs on.' });
    expect(openable({ operator: true, here: true, engines: [{ id: 'tmux', available: false, why: 'tmux was not found on the PATH.' }] })).toEqual({ ok: false, why: 'tmux was not found on the PATH.' });
    expect(openable({ operator: true, here: true, engines: [] }).ok).toBe(false);
    expect(openable({ operator: true, here: true, engines: [tmux] })).toEqual({ ok: true, why: '' });
  });
});

describe('Tidy: the nodes around the agent', () => {
  const apart = (list: Node[]) => list.every((a, i) => list.slice(i + 1).every((b) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y));
  const apply = (nodes: Node[]) => { const moves = tidyPlan(nodes); const at = new Map(moves.map((m: { id: string; x: number; y: number }) => [m.id, m])); return nodes.map((n) => (at.has(n.id) ? { ...n, x: at.get(n.id)!.x, y: at.get(n.id)!.y } : n)); };
  const heap: Node[] = [
    { id: 'agent', role: 'agent', x: 100, y: 50, w: 340, h: 500 },
    { id: 'log', role: 'log', x: 90, y: 60, w: 340, h: 220 },
    ...Array.from({ length: 8 }, (_, i) => ({ id: `tool${i}`, role: 'tool', x: 120 + i * 13, y: 70 + (i % 3) * 9, w: 280, h: 190 })),
    ...Array.from({ length: 3 }, (_, i) => ({ id: `s${i}`, role: 'session', x: 130 + i * 31, y: 80, w: 520, h: 420 })),
    { id: 'plan', role: 'plan', x: 400, y: 90, w: 440, h: 330 },
    ...Array.from({ length: 2 }, (_, i) => ({ id: `tag${i}`, role: 'tag', x: 95, y: 55 + i * 20, w: 300, h: 96 })),
    ...Array.from({ length: 9 }, (_, i) => ({ id: `note${i}`, role: 'note', x: 110, y: 100 + i * 7, w: 280, h: 180 })),
    ...Array.from({ length: 2 }, (_, i) => ({ id: `op${i}`, role: 'op', x: 140 + i * 5, y: 110, w: 380, h: 420 })),
    ...Array.from({ length: 2 }, (_, i) => ({ id: `file${i}`, role: 'display', x: 150 + i * 5, y: 120, w: 320, h: 220 })),
  ];

  it('a heap of nodes of every kind ends with none over another, the agent where it was', () => {
    expect(apart(heap)).toBe(false);
    const tidy = apply(heap);
    expect(apart(tidy)).toBe(true);
    const of = (id: string) => tidy.find((n) => n.id === id)!;
    expect([of('agent').x, of('agent').y]).toEqual([100, 50]);
    // the receipts under the agent; tools above it, six to a row; terminals to its right, two to a column
    expect([of('log').x, of('log').y]).toEqual([100, 50 + 500 + TIDY_GAP]);
    const tools = tidy.filter((n) => n.role === 'tool');
    expect(tools.every((n) => n.y + n.h <= 50 - TIDY_GAP * 2)).toBe(true);
    expect(new Set(tools.map((n) => n.y)).size).toBe(2);
    expect(tools.filter((n) => n.y === 50 - TIDY_GAP * 2 - 190)).toHaveLength(6);
    const terminals = tidy.filter((n) => n.role === 'session' || n.role === 'plan');
    expect(terminals.every((n) => n.x >= 100 + 340 + TIDY_GAP * 2)).toBe(true);
    expect(terminals.filter((n) => n.y === 50)).toHaveLength(2);
    // the workflow nodes under the terminals, the files under those; what a person brought to the agent's left
    const under = Math.max(...terminals.map((n) => n.y + n.h));
    expect(tidy.filter((n) => n.role === 'op').every((n) => n.y === under + TIDY_GAP * 2)).toBe(true);
    expect(tidy.filter((n) => n.role === 'display').every((n) => n.y === under + TIDY_GAP * 2 + 420 + TIDY_GAP)).toBe(true);
    const left = tidy.filter((n) => n.role === 'tag' || n.role === 'note');
    expect(left.every((n) => n.x + n.w <= 100 - TIDY_GAP * 2)).toBe(true);
    // (two tags and nine notes do not fit one column of 1,100: a second and a third are started further left)
    expect([...new Set(left.map((n) => n.x + n.w))].sort((a, b) => b - a)).toEqual([20, 20 - 300 - TIDY_GAP, 20 - 300 - TIDY_GAP - 280 - TIDY_GAP]);
  });

  it('Tidy twice is Tidy once, and a tidy board moves nothing', () => {
    const once = apply(heap);
    expect(tidyPlan(once)).toEqual([]);
    expect(apply(once)).toEqual(once);
    // … also with nodes of different sizes in one row and one column (a person resized them)
    const sized = apply(heap.map((n, i) => ({ ...n, w: n.w + (i % 3) * 30, h: n.h + (i % 4) * 25 })));
    expect(apart(sized)).toBe(true);
    expect(tidyPlan(sized)).toEqual([]);
  });

  it('with no agent the board’s top left corner stands in; shapes with no role and bad numbers are left alone', () => {
    const nodes: Node[] = [{ id: 'n1', role: 'note', x: 500, y: 300, w: 280, h: 180 }, { id: 's1', role: 'session', x: 400, y: 200, w: 520, h: 420 }];
    const tidy = apply(nodes);
    expect(apart(tidy)).toBe(true);
    expect(tidyPlan([])).toEqual([]);
    expect(tidyPlan([{ id: 'x', role: '', x: 0, y: 0, w: 10, h: 10 }, { id: 'y', role: 'note', x: Number.NaN, y: 0, w: 10, h: 10 }])).toEqual([]);
    expect(tidyPlan(null as unknown as Node[])).toEqual([]);
  });
});

describe('the dock’s drawing (a recording context)', () => {
  it('the drag box: a faint fill, a dashed line, solid corners, and the count up and to the left of the pointer', () => {
    const r = recorder();
    drawBrush(r.ctx, { x: 100, y: 50, w: 300, h: 200 }, { ...LOOK, label: '2 NODES', at: { x: 400, y: 250 } });
    expect(r.of('fillRect')[0]).toEqual(['fillRect', 100, 50, 300, 200]);
    expect(r.of('setLineDash')[0]).toEqual(['setLineDash', [5, 4]]);
    expect(r.of('strokeRect')[0]).toEqual(['strokeRect', 100, 50, 300, 200]);
    // four corners, each two arms
    expect(r.of('moveTo')).toHaveLength(4);
    expect(r.of('lineTo')).toHaveLength(8);
    const text = r.of('fillText')[0];
    expect(text[1]).toBe('2 NODES');
    // the plate ends 8 px up and left of the pointer
    const plate = r.of('strokeRect')[1] as [string, number, number, number, number];
    expect([plate[1] + plate[3], plate[2] + plate[4]]).toEqual([392, 242]);
  });

  it('the drag box holds nothing: no count is drawn; lengths keep their size on the screen at any zoom', () => {
    const r = recorder();
    drawBrush(r.ctx, { x: 0, y: 0, w: 100, h: 100 }, { ...LOOK, zoom: 0.5, label: '' });
    expect(r.of('fillText')).toHaveLength(0);
    expect(r.of('setLineDash')[0]).toEqual(['setLineDash', [10, 8]]);
  });

  it('the selection frame: brackets set outside the box, a grip in each corner that resizes, the label above the top left', () => {
    const r = recorder();
    drawFrame(r.ctx, { width: 340, height: 500 }, { ...LOOK, box: true, grips: true, alternate: true, one: false, label: 'AGENT · Timmy' });
    expect(r.of('strokeRect')[0]).toEqual(['strokeRect', 0, 0, 340, 500]);
    // the brackets start 4 px outside the box
    expect(r.of('moveTo')[0]).toEqual(['moveTo', -4, -4 + 14]);
    expect(r.of('fillText')[0][1]).toBe('AGENT · Timmy');
    // four grips: a filled square and its line, centred on each corner
    const grips = r.of('fillRect').slice(1).map((c) => [c[1], c[2]]);
    expect(grips).toEqual([[-3.5, -3.5], [336.5, -3.5], [336.5, 496.5], [-3.5, 496.5]]);
  });

  it('the selection frame while a node is dragged, and on a tiny selection: no box, fewer grips', () => {
    const dragged = recorder();
    drawFrame(dragged.ctx, { width: 340, height: 500 }, { ...LOOK, box: false, grips: false, label: 'AGENT · Timmy' });
    expect(dragged.calls).toEqual([]);
    const tiny = recorder();
    drawFrame(tiny.ctx, { width: 6, height: 6 }, { ...LOOK, box: true, grips: true, alternate: false, one: true, label: '' });
    expect(tiny.of('fillRect')).toHaveLength(1);
    expect(tiny.of('fillText')).toHaveLength(0);
  });

  it('the landing place: the node’s outline where it will go, and what it is', () => {
    const r = recorder();
    drawGhost(r.ctx, { x: 10, y: 20, w: 520, h: 420 }, { ...LOOK, label: 'TERMINAL · rig' });
    expect(r.of('strokeRect')[0]).toEqual(['strokeRect', 10, 20, 520, 420]);
    expect(r.of('setLineDash')[0]).toEqual(['setLineDash', [6, 5]]);
    expect(r.of('fillText')[0][1]).toBe('TERMINAL · rig');
  });

  it('a wire being made: its start outlined, a dotted line to the pointer; over a node, that node outlined and the line to its centre', () => {
    const open = recorder();
    drawWire(open.ctx, { from: { x: 0, y: 0, w: 100, h: 100 }, to: null, at: { x: 300, y: 200 } }, LOOK);
    expect(open.of('strokeRect')).toEqual([['strokeRect', 0, 0, 100, 100]]);
    expect(open.of('moveTo')[0]).toEqual(['moveTo', 50, 50]);
    expect(open.of('lineTo')[0]).toEqual(['lineTo', 300, 200]);
    const reached = recorder();
    drawWire(reached.ctx, { from: { x: 0, y: 0, w: 100, h: 100 }, to: { x: 400, y: 100, w: 200, h: 100 }, at: { x: 410, y: 110 } }, LOOK);
    expect(reached.of('strokeRect')).toHaveLength(2);
    expect(reached.of('lineTo')[0]).toEqual(['lineTo', 500, 150]);
    expect(reached.style().fillStyle).toBe(AMBER);
    expect(open.style().fillStyle).toBe('#000000');
  });
});

describe('the board’s sheet (master.css)', () => {
  const css = readFileSync(join(process.cwd(), 'companion', 'timmy-app', 'src', 'pages', 'master.css'), 'utf8');

  it('sets tldraw’s own cursor variables to Timmy’s images on this board, each with a system cursor behind it', () => {
    for (const [variable, mark, fallback] of [['default', 'pick', 'default'], ['pointer', 'press', 'pointer'], ['cross', 'place', 'crosshair'], ['grab', 'move', 'grab'], ['grabbing', 'moving', 'grabbing']] as const) {
      const m = new RegExp(`--tl-cursor-${variable}: url\\("data:image/svg\\+xml,<svg [^"]*data-timmy='${mark}'[^"]*"\\) \\d+ \\d+, ${fallback};`).exec(css);
      expect(m, variable).not.toBeNull();
    }
    for (const kind of ['ew', 'ns', 'nwse', 'nesw']) expect(css, kind).toMatch(new RegExp(`\\[data-cursor="${kind}-resize"\\] \\.tl-canvas \\{ cursor: url\\("data:image/svg\\+xml,[^"]*data-timmy='resize-${kind}'[^"]*"\\) 14 14, ${kind}-resize; \\}`));
  });

  it('hides nothing of tldraw’s: no rule of the sheet takes a tldraw element off the page', () => {
    const rules = css.split('}').filter((r) => /\.tl(ui)?-/.test(r.split('{')[0] || ''));
    for (const rule of rules) expect(rule, rule.slice(0, 80)).not.toMatch(/display:\s*none|visibility:\s*hidden|opacity:\s*0[;\s]/);
    expect(css).not.toMatch(/tl-watermark|licen[cs]e/i);
  });

  it('the dock’s colours: amber for where to act, never green', () => {
    const dock = css.split('\n').filter((l) => /^\.tx-dock|^\s+box-shadow|\.tx-dock/.test(l)).join('\n');
    expect(dock).toMatch(/--tx-master-amber/);
    expect(dock).not.toMatch(/--tx-master-green/);
  });
});
