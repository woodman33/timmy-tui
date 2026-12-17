// Round R24, slice 3 (the operator's order of 2026-12-09, 17:38: "the tldraw ui and buttons on the bottom … i only want timmy
// specific buttons here … custom cursor custom selector and dragging bounding box"): the words, the arrangement and the drawing
// of the Master board's own toolbar ("the dock"), kept apart from tldraw so that Node's tests run them. pages/master-dock.jsx
// hands these to the licensed tldraw SDK through its own customization API (its `components`, `tools`, `overrides` and
// `overlayUtils` props): nothing of tldraw's is hidden with CSS.
//
// This module imports nothing. A drawing function takes a 2D canvas context that is already in the board's own coordinates
// (tldraw's overlay canvas), so a length that should read as N pixels on the screen is N / zoom.

/** The note node's shape type (pages/master-nodes.jsx makes the shape). */
export const NOTE_SHAPE = 'timmy-note';
/** The most characters a note keeps (what Ask carries of one note is cut shorter: ASK_NOTE_MAX). */
export const NOTE_MAX = 2000;
export const NOTE_SIZE = Object.freeze({ w: 320, h: 210 });

/**
 * The dock's buttons, in their order. `key` is the key that presses it while the board has the keyboard; `tool` is the tldraw
 * tool it selects (a button with none acts at once or opens a list).
 */
export const DOCK = Object.freeze([
  { id: 'pick', label: 'Pick', key: 'V', tool: 'select', group: 'hands', about: 'Pick nodes, move them, resize them. Drag on the empty board to pick several.' },
  { id: 'move', label: 'Move', key: 'H', tool: 'hand', group: 'hands', about: 'Drag the board itself.' },
  { id: 'node', label: 'Node', key: '', tool: 'timmy-place', group: 'place', about: 'Place a node where you click: a harness or a shell in a terminal of its own, or a workflow node.' },
  { id: 'note', label: 'Note', key: 'N', tool: 'timmy-place', group: 'place', about: 'Write a note on the board, where you click. A note can be branched to a hand or added to the workflow.' },
  { id: 'wire', label: 'Wire', key: 'W', tool: 'timmy-wire', group: 'place', about: 'Connect two nodes: drag from one to the other.' },
  { id: 'branch', label: 'Branch', key: 'B', tool: '', group: 'grow', about: 'Fork the picked notes to a hand outside the main workflow: a real terminal with the note as its task, or a test on a copy of the project.' },
  { id: 'add', label: 'Add', key: 'G', tool: '', group: 'grow', about: 'Add the picked notes to the main workflow as orders: each is sent to the agent in turn.' },
  { id: 'harvest', label: 'Harvest', key: 'R', tool: '', group: 'grow', about: 'Bring the picked terminals’ last screens, and the picked tests’ results, back to the board as notes you can add.' },
  { id: 'ask', label: 'Ask', key: 'A', tool: '', group: 'ask', about: 'Put the picked nodes and notes into your next message to the agent.' },
  { id: 'trace', label: 'Trace', key: 'T', tool: '', group: 'ask', about: 'Light only the lineage of what is picked: what it grew from and what grew from it.' },
]);

/** The dock's view controls, beside its tools (they change what is shown, never the board's content or a program). */
export const DOCK_VIEW = Object.freeze([
  { id: 'tidy', label: 'Tidy', key: '', tool: '', group: 'view', about: 'Arrange the nodes around the agent.' },
  { id: 'fit', label: 'Fit', key: '⇧1', tool: '', group: 'view', about: 'Show every node.' },
]);

/** tldraw's own tools this board keeps (Pick is its select tool, Move its hand tool); every other one is taken off the board. */
export const KEPT_TOOLS = Object.freeze(['select', 'hand']);
/**
 * tldraw's own actions taken off this board: each one starts a generic tool or inserts generic content (a link embed, a media
 * file, the zoom tool, the shapes tool, the "keep this tool" lock), or changes the theme (the board is dark only).
 */
export const DROPPED_ACTIONS = Object.freeze(['insert-embed', 'insert-media', 'select-zoom-tool', 'select-geo-tool', 'toggle-tool-lock', 'toggle-dark-mode']);

// ── words ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const KIND_WORD = Object.freeze({ agent: 'AGENT', session: 'TERMINAL', plan: 'ASKED', test: 'TEST', tool: 'TOOL', live: 'LIVE', skill: 'SKILL', integration: 'INTEGRATION', log: 'LOG', note: 'NOTE', op: 'WORKFLOW', display: 'FILE', wire: 'WIRE', drawing: 'DRAWING' });
/** What a wire says, by its kind (the page's own arrows; `wired` is the one a person makes with Wire). */
const WIRE_WORD = Object.freeze({ 'may-use': 'may use', called: 'called', spawned: 'spawned', asked: 'asked for', attached: 'is attached to', wired: 'is wired to', input: 'feeds', output: 'made' });

const oneLine = (v, max) => {
  const t = String(v ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, Math.max(0, max - 1))}…` : t;
};
const kindOf = (item) => (item.role === 'tag' ? (item.kind === 'integration' ? 'integration' : 'skill') : item.role);

/**
 * The label of the selection frame. One node: its kind and its name ("TERMINAL · rig"). Several: how many nodes (and wires),
 * so a person sees what a drag has picked before letting go. Nothing picked: no label.
 */
export function selectionLabel(items) {
  const list = Array.isArray(items) ? items : [];
  if (!list.length) return '';
  if (list.length === 1) {
    const it = list[0];
    const kind = KIND_WORD[kindOf(it)] || 'NODE';
    const name = it.role === 'note' ? oneLine(it.text, 28) : oneLine(it.title, 28);
    return name && it.role !== 'drawing' ? `${kind} · ${name}` : kind;
  }
  const wires = list.filter((x) => x.role === 'wire').length;
  const drawings = list.filter((x) => x.role === 'drawing').length;
  const nodes = list.length - wires - drawings;
  const parts = [];
  if (nodes) parts.push(`${nodes} ${nodes === 1 ? 'NODE' : 'NODES'}`);
  if (wires) parts.push(`${wires} ${wires === 1 ? 'WIRE' : 'WIRES'}`);
  if (drawings) parts.push(`${drawings} ${drawings === 1 ? 'DRAWING' : 'DRAWINGS'}`);
  return parts.join(' · ');
}

/** A node's short name, for the two ends of a wire in Ask's line. */
export function nameOfItem(it) {
  if (!it) return '';
  switch (kindOf(it)) {
    case 'agent': return 'the agent';
    case 'log': return 'the session receipts';
    case 'note': return 'a note';
    case 'session': return `session ${oneLine(it.session, 40) || oneLine(it.title, 40)}`;
    case 'plan': return `the asked session (${oneLine(it.title, 40)})`;
    case 'test': return `the test of ${oneLine(it.title, 40) || 'a harness'}`;
    case 'op': return `workflow node ${oneLine(it.title, 50)}`;
    case 'display': return `file ${oneLine(it.title || it.path, 50)}`;
    case 'skill': return `skill ${oneLine(it.ref || it.title, 50)}`;
    case 'integration': return `integration ${oneLine(it.title || it.ref, 50)}`;
    case 'tool': return `tool ${oneLine(it.title, 50)}`;
    case 'live': return `live agent ${oneLine(it.title, 50)}`;
    default: return 'a drawing';
  }
}

/** The count beside the drag box: what the drag holds now. */
export const brushLabel = (n) => (n > 0 ? `${n} ${n === 1 ? 'NODE' : 'NODES'}` : '');

/** The most a message line takes from Ask, and from one note in it. */
export const ASK_MAX = 4000;
export const ASK_NOTE_MAX = 600;

function askLine(it) {
  switch (kindOf(it)) {
    case 'note': { const t = oneLine(it.text, ASK_NOTE_MAX); return t ? `note: “${t}”` : ''; }
    case 'session': return `session ${oneLine(it.session, 40) || '(no id)'} (${oneLine(it.title, 60) || 'a program'})${it.state ? `, ${oneLine(it.state, 20)}` : ''}${it.agents === true ? ', open to the agent' : it.agents === false ? ', not open to the agent' : ''}`;
    case 'plan': return `a session the agent asked for (${oneLine(it.title, 60) || 'a program'}), not opened`;
    // (a test's line is made where its run is known: pages/master-dock.jsx, master-tests.js testAskLine)
    case 'test': return oneLine(it.line || `a test of ${it.title || 'a harness'} on a copy of the project`, 400);
    case 'tool': return `tool ${oneLine(it.title, 80)}`;
    case 'live': return `live agent ${oneLine(it.title, 80)}${it.status ? ` (${oneLine(it.status, 24)})` : ''}`;
    case 'skill': return `skill ${oneLine(it.ref || it.title, 80)}`;
    case 'integration': return `integration ${oneLine(it.title || it.ref, 80)}`;
    case 'agent': return 'the agent’s own node';
    case 'log': return 'the session receipts';
    case 'op': return `workflow node ${oneLine(it.title, 80)}`;
    case 'display': return `file ${oneLine(it.path || it.title, 160)}`;
    case 'wire': return it.from && it.to ? `wire: ${oneLine(it.from, 60)} ${WIRE_WORD[it.kind] || 'is wired to'} ${oneLine(it.to, 60)}` : '';
    default: return '';
  }
}

/**
 * What Ask puts in the message line for the picked nodes: one line each, in the person's own message, then an empty line to
 * write the question on. Nothing is sent by it. A drawing (a shape that is not one of Timmy's nodes) and an empty note say
 * nothing; with nothing to say the answer is ''.
 */
export function askText(items) {
  const lines = (Array.isArray(items) ? items : []).map(askLine).filter(Boolean);
  if (!lines.length) return '';
  let body = '';
  let kept = 0;
  for (const l of lines) { const next = `${body}- ${l}\n`; if (next.length > ASK_MAX - 80) break; body = next; kept += 1; }
  const more = lines.length - kept;
  return `About ${kept === 1 && !more ? 'this' : 'these'} on the board:\n${body}${more ? `- (and ${more} more picked ${more === 1 ? 'node' : 'nodes'}, not listed)\n` : ''}\n`;
}

/** What the dock says while a tool waits for the board: plain words, one line. */
export function hintOf({ tool, placing, wiring, trace = '' }) {
  if (trace) return trace;
  if (tool === 'timmy-place' && placing) return `Click the board where ${placing.words || 'it'} goes. Enter puts it in the middle of the view. Esc cancels.`;
  if (tool === 'timmy-wire') return wiring && wiring.from ? 'Now the node this wire goes to (release on it, or click it). Esc cancels.' : 'Drag from one node to another. Esc goes back to Pick.';
  return '';
}

// ── Tidy: the nodes around the agent ──────────────────────────────────────────────────────────────────────────────────────

export const TIDY_GAP = 40;
const TOOLS_PER_ROW = 6;
const RIGHT_ROWS = 2;
const LEFT_COLUMN_MAX = 1100;
// The order a place reads its nodes in is the order it lays them out in, so a tidy board is left as it is:
const byX = (a, b) => a.x - b.x || a.y - b.y; // columns left to right (each column's nodes share their left edge), or one row
const byY = (a, b) => a.y - b.y || a.x - b.x; // one column, top to bottom
const rowsUp = (a, b) => (b.y + b.h) - (a.y + a.h) || a.x - b.x; // rows from the nearest up (a row's nodes share their bottom edge)
const columnsLeft = (a, b) => (b.x + b.w) - (a.x + a.w) || a.y - b.y; // columns from the nearest leftwards (they share their right edge)

/**
 * Where Tidy puts each node: `nodes` are { id, role, x, y, w, h } (the board's own coordinates); the answer lists
 * { id, x, y } for the nodes that move. The agent stays where it is (with none, the board's top left corner stands in):
 *
 *   above it      the tools the agent called, in rows of six
 *   under it      the session receipts
 *   to its right  the terminals (sessions and the ones the agent asked for), two to a column
 *   under those   the workflow nodes, then the files
 *   to its left   what a person brought: skills and integrations, then notes, and beyond each note what it GREW
 *
 * What a note grew (R24 slice 4) is a tree that grows away from the agent: `limbs` are the board's { from, to, kind } limbs,
 * of which `branch` (a note's terminal) and `harvest` (a terminal's note) count. The notes stand in the column beside the
 * agent, the terminals they were branched to in the next column out, the notes harvested from those in the column beyond,
 * and so on: one column a generation, each filled from the top, a node never above what it grew from. A limb so joins two
 * neighbouring columns, and between two columns is a strip two gaps wide that holds no node: the limbs' room. A terminal a
 * note grew is therefore NOT among the terminals to the agent's right. A node that hangs from nothing a person wrote
 * (limbs in a ring) is laid out as if it had no limb. When the notes' column is full (1,100, or as tall as the columns
 * beside it already are), the next notes start a block of columns of their own, beyond the last one.
 *
 * Within a place the nodes keep the order they are in now, so Tidy twice is Tidy once. A shape with no role (a person's own
 * drawing, an arrow) is not in `nodes` and is never moved; arrows follow the nodes they are bound to.
 */
export function tidyPlan(nodes, gap = TIDY_GAP, limbs = []) {
  const all = (Array.isArray(nodes) ? nodes : []).filter((n) => n && n.role && [n.x, n.y, n.w, n.h].every(Number.isFinite));
  if (!all.length) return [];
  const of = (...roles) => all.filter((n) => roles.includes(n.role));
  // what grew from what: a branch grows a terminal from a note, a harvest grows a note from a terminal; one parent each
  const byId = new Map(all.map((n) => [n.id, n]));
  const kids = new Map();
  const hasParent = new Set();
  for (const l of Array.isArray(limbs) ? limbs : []) {
    const from = l && byId.get(l.from); const to = l && byId.get(l.to);
    if (!from || !to || from === to || hasParent.has(to.id)) continue;
    const grows = l.kind === 'branch' ? from.role === 'note' && (to.role === 'session' || to.role === 'plan') : l.kind === 'harvest' ? (from.role === 'session' || from.role === 'plan') && to.role === 'note' : false;
    if (!grows) continue;
    hasParent.add(to.id);
    if (!kids.has(from.id)) kids.set(from.id, []);
    kids.get(from.id).push(to);
  }
  // (in a tree: reached from a note that grew from nothing)
  const inTree = new Set();
  const reach = (n) => { for (const k of kids.get(n.id) || []) if (!inTree.has(k.id)) { inTree.add(k.id); reach(k); } };
  for (const n of of('note')) if (!hasParent.has(n.id)) reach(n);
  const grewOf = (n) => (inTree.has(n.id) || !hasParent.has(n.id) ? (kids.get(n.id) || []).filter((k) => inTree.has(k.id)).sort(byY) : []);
  /** The generations a node's tree fills, counted from its own (`d`). */
  const depthsOf = (n, d = 0, out = []) => { if (!out.includes(d)) out.push(d); for (const k of grewOf(n)) depthsOf(k, d + 1, out); return out; };
  const agent = of('agent').sort(byY)[0] || null;
  const origin = agent || { x: Math.min(...all.map((n) => n.x)), y: Math.min(...all.map((n) => n.y)), w: 0, h: 0 };
  const at = new Map();
  const put = (n, x, y) => at.set(n.id, { x, y });

  // under the agent: the receipts (and any other agent node a board somehow holds)
  let underY = origin.y + origin.h + (agent ? gap : 0);
  const under = [...of('agent').filter((n) => n !== agent), ...of('log').sort(byY)];
  for (const n of under) { put(n, origin.x, underY); underY += n.h + gap; }
  const centreW = Math.max(origin.w, ...under.map((n) => n.w), 0);

  // above: the tools, rows of six, the first row nearest the agent
  const tools = of('tool').sort(rowsUp);
  let rowBottom = origin.y - gap * 2;
  for (let i = 0; i < tools.length; i += TOOLS_PER_ROW) {
    const row = tools.slice(i, i + TOOLS_PER_ROW);
    const h = Math.max(...row.map((n) => n.h));
    let x = origin.x;
    for (const n of row) { put(n, x, rowBottom - n.h); x += n.w + gap; }
    rowBottom -= h + gap;
  }

  // to the right: the terminals, two to a column
  const rightX = origin.x + centreW + gap * 2;
  const terminals = of('session', 'plan').filter((n) => !inTree.has(n.id)).sort(byX);
  let x = rightX;
  let rightBottom = origin.y;
  for (let i = 0; i < terminals.length; i += RIGHT_ROWS) {
    const col = terminals.slice(i, i + RIGHT_ROWS);
    let y = origin.y;
    for (const n of col) { put(n, x, y); y += n.h + gap; }
    rightBottom = Math.max(rightBottom, y - gap);
    x += Math.max(...col.map((n) => n.w)) + gap;
  }

  // under the terminals: the workflow nodes in a row, then the files in a row
  let bandY = (terminals.length ? rightBottom : origin.y - gap * 2) + gap * 2;
  for (const row of [of('op').sort(byX), of('display').sort(byX)]) {
    if (!row.length) continue;
    let rx = rightX;
    for (const n of row) { put(n, rx, bandY); rx += n.w + gap; }
    bandY += Math.max(...row.map((n) => n.h)) + gap;
  }

  // to the left: skills and integrations, then notes, in columns that end beside the agent. What a note grew stands in the
  // columns beyond it, one a generation. A BLOCK is a column of those with the columns of what they grew; when its first
  // column is full the next block starts beyond its last one. (With nothing grown, a block is one column: as before slice 4.)
  const left = [...of('tag').sort(columnsLeft), ...of('note').filter((n) => !inTree.has(n.id)).sort(columnsLeft)];
  let blockRight = origin.x - gap * 2;
  let floors = []; // per generation: where its column is free from
  let widths = []; // per generation: its column's widest node
  let block = []; // [{ n, d, y }]
  const freeFrom = (d) => (floors[d] === undefined ? origin.y : floors[d]);
  const stand = (n, d, top) => {
    block.push({ n, d, y: top });
    widths[d] = Math.max(widths[d] || 0, n.w);
    floors[d] = top + n.h + gap;
    // (what it grew: level with it where the columns beyond are free that far up, else as high as they are free)
    for (const k of grewOf(n)) stand(k, d + 1, Math.max(top, ...depthsOf(k, d + 1).map(freeFrom)));
  };
  const close = () => {
    let right = blockRight;
    const rights = [];
    for (let d = 0; d < widths.length; d++) { rights.push(right); right -= widths[d] + gap * 2; }
    for (const b of block) put(b.n, rights[b.d] - b.n.w, b.y);
    blockRight = right + gap;
    floors = []; widths = []; block = [];
  };
  for (const n of left) {
    let top = Math.max(...depthsOf(n).map(freeFrom));
    // (a column holds 1,100, or as much as the block's tallest column already holds: a note fits beside terminals that are there)
    const room = Math.max(LEFT_COLUMN_MAX, ...floors.filter((f) => f !== undefined).map((f) => f - gap - origin.y));
    if (top > origin.y && top + n.h - origin.y > room) { close(); top = origin.y; }
    stand(n, 0, top);
  }
  if (block.length) close();

  return all.filter((n) => at.has(n.id) && (Math.abs(at.get(n.id).x - n.x) > 0.5 || Math.abs(at.get(n.id).y - n.y) > 0.5)).map((n) => ({ id: n.id, ...at.get(n.id) }));
}

// ── drawing: the drag box, the selection frame, the place a node will land, a wire being made ──────────────────────────────

/** The type the board's labels are drawn in (Timmy's own, where the computer has it). */
export const DOCK_FONT = '"Monaspace Argon", ui-monospace, "SF Mono", Menlo, Consolas, monospace';

/** Four corner brackets around the box, each arm `arm` long, the line `line` wide, set `out` outside the box. */
function brackets(ctx, x, y, w, h, arm, line, out = 0) {
  const l = x - out; const t = y - out; const r = x + w + out; const b = y + h + out;
  ctx.lineWidth = line;
  ctx.setLineDash([]);
  ctx.lineCap = 'square';
  ctx.beginPath();
  ctx.moveTo(l, t + arm); ctx.lineTo(l, t); ctx.lineTo(l + arm, t);
  ctx.moveTo(r - arm, t); ctx.lineTo(r, t); ctx.lineTo(r, t + arm);
  ctx.moveTo(r, b - arm); ctx.lineTo(r, b); ctx.lineTo(r - arm, b);
  ctx.moveTo(l + arm, b); ctx.lineTo(l, b); ctx.lineTo(l, b - arm);
  ctx.stroke();
}

/** A label on a small plate: its `anchor` corner sits at (x, y). Answers the plate's box. */
function plate(ctx, text, x, y, { zoom, ink, ground, edge, anchor = 'bottom-left' }) {
  const px = 1 / zoom;
  const size = 10.5 * px;
  ctx.font = `600 ${size}px ${DOCK_FONT}`;
  const tw = ctx.measureText(text).width;
  const padX = 6 * px; const h = 17 * px; const w = tw + padX * 2;
  const left = anchor.endsWith('right') ? x - w : x;
  const top = anchor.startsWith('bottom') ? y - h : y;
  ctx.setLineDash([]);
  ctx.fillStyle = ground;
  ctx.fillRect(left, top, w, h);
  ctx.strokeStyle = edge;
  ctx.lineWidth = px;
  ctx.strokeRect(left, top, w, h);
  ctx.fillStyle = ink;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(text, left + padX, top + h / 2 + 0.5 * px);
  return { x: left, y: top, w, h };
}

/**
 * The drag box (a drag on the empty board with Pick): a dashed line, a faint fill, solid corners, and the count of what it
 * holds now, up and to the left of the pointer (Timmy's dart points up and left, so the count is never under it); with no
 * pointer given, under the box's lower right corner. `look`: { zoom, stroke, fill, ground, label, at }.
 */
export function drawBrush(ctx, box, look) {
  const { x, y, w, h } = box;
  const px = 1 / (look.zoom || 1);
  ctx.fillStyle = look.fill;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = look.stroke;
  ctx.lineWidth = px;
  ctx.setLineDash([5 * px, 4 * px]);
  ctx.strokeRect(x, y, w, h);
  brackets(ctx, x, y, w, h, Math.min(10 * px, w / 2, h / 2), 2 * px);
  if (!look.label) return;
  const to = { zoom: look.zoom || 1, ink: look.stroke, ground: look.ground, edge: look.stroke };
  if (look.at) plate(ctx, look.label, look.at.x - 8 * px, look.at.y - 8 * px, { ...to, anchor: 'bottom-right' });
  else plate(ctx, look.label, x + w, y + h + 6 * px, { ...to, anchor: 'top-right' });
}

/**
 * The selection frame, drawn at (0, 0) of a context already moved (and turned) to the selection: corner brackets set just
 * outside the picked nodes, a hairline between them, a grip in each corner that can be dragged to resize, and the label above
 * the top left corner. `look`: { zoom, stroke, hair, ground, label, box, grips, alternate, one } where `box` is whether the
 * frame is shown now (it is not while a node is being dragged), `grips` whether the corners resize, `alternate` false for a
 * selection too small for four grips, `one` true for one too small for more than one.
 */
export function drawFrame(ctx, size, look) {
  const { width: w, height: h } = size;
  const px = 1 / (look.zoom || 1);
  if (look.box) {
    ctx.strokeStyle = look.hair;
    ctx.lineWidth = px;
    ctx.setLineDash([2 * px, 3 * px]);
    ctx.strokeRect(0, 0, w, h);
    ctx.strokeStyle = look.stroke;
    brackets(ctx, 0, 0, w, h, Math.max(4 * px, Math.min(14 * px, w / 3, h / 3)), 2 * px, 4 * px);
    if (look.label) plate(ctx, look.label, -4 * px, -10 * px, { zoom: look.zoom || 1, ink: look.stroke, ground: look.ground, edge: look.stroke, anchor: 'bottom-left' });
  }
  if (look.grips) {
    const g = 7 * px;
    ctx.setLineDash([]);
    ctx.lineWidth = 1.5 * px;
    ctx.fillStyle = look.ground;
    ctx.strokeStyle = look.stroke;
    const grip = (cx, cy, shown) => { if (!shown) return; ctx.fillRect(cx - g / 2, cy - g / 2, g, g); ctx.strokeRect(cx - g / 2, cy - g / 2, g, g); };
    grip(0, 0, true);
    grip(w, 0, look.alternate !== false);
    grip(w, h, !look.one);
    grip(0, h, look.alternate !== false);
  }
}

/** Where a node will land while Harness, Workflow or Note waits for a click: its outline, and what it is. */
export function drawGhost(ctx, box, look) {
  const { x, y, w, h } = box;
  const px = 1 / (look.zoom || 1);
  ctx.fillStyle = look.fill;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = look.stroke;
  ctx.lineWidth = px;
  ctx.setLineDash([6 * px, 5 * px]);
  ctx.strokeRect(x, y, w, h);
  brackets(ctx, x, y, w, h, Math.min(16 * px, w / 3, h / 3), 2 * px);
  if (look.label) plate(ctx, look.label, x, y - 6 * px, { zoom: look.zoom || 1, ink: look.stroke, ground: look.ground, edge: look.stroke, anchor: 'bottom-left' });
}

/**
 * A wire being made: the node it starts at is outlined, a dotted line runs from its centre to the pointer, and the node under
 * the pointer (when it can take the wire) is outlined too, with the line ending at its centre. `wire`: { from, to, at } where
 * from and to are boxes (to may be null) and at is the pointer.
 */
export function drawWire(ctx, wire, look) {
  const px = 1 / (look.zoom || 1);
  const mid = (b) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
  ctx.strokeStyle = look.stroke;
  ctx.setLineDash([]);
  ctx.lineWidth = 2 * px;
  ctx.strokeRect(wire.from.x, wire.from.y, wire.from.w, wire.from.h);
  if (wire.to) ctx.strokeRect(wire.to.x, wire.to.y, wire.to.w, wire.to.h);
  const a = mid(wire.from);
  const b = wire.to ? mid(wire.to) : wire.at;
  if (!b) return;
  ctx.lineWidth = 1.5 * px;
  ctx.setLineDash([2 * px, 5 * px]);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = wire.to ? look.stroke : look.ground;
  ctx.beginPath();
  ctx.arc(b.x, b.y, 4 * px, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}
