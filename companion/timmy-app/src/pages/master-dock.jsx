// Round R24, slice 3 (the operator's order of 2026-12-09, 17:38): the Master board's own toolbar, "the dock", in place of
// tldraw's generic one. "i only want timmy specific buttons here … and if one tool repeats like a select tool, make that
// custom anyway custom cursor custom selector and dragging bounding box".
//
// Everything here goes through the licensed tldraw SDK's own customization API, the way its documentation gives it:
//
//   components   Toolbar is the dock below; NavigationPanel (tldraw's zoom menu) is null, its job is the dock's Fit and 100 %
//   tools        two tools of Timmy's own in the editor's state chart: timmy-place (the next click puts a node there) and
//                timmy-wire (a drag from one node to another)
//   overrides    the tool list and its keys: tldraw's select and hand stay (Pick and Move), every other generic tool and its
//                key is taken off this board, and W, N and A are the dock's
//   overlayUtils the drag box and the selection frame are drawn by Timmy's own overlay utils in place of tldraw's `brush`
//                and `selection_foreground`, and two more draw where a node will land and a wire being made
//   options      a double click on the empty board no longer makes a text shape
//
// Nothing of tldraw's is hidden with CSS, and its licence notice is never touched: the SDK's licence state stays said in
// words on the page (master.jsx). The cursors are tldraw's own cursor variables, set for this board in master.css.
//
// The nine buttons (master-dock.js: DOCK): Pick, Move · Harness, Workflow, Wire, Note · Ask · Tidy, Fit (and the zoom).
// A session is still opened only as the person's own act through the companion (master-store.js: openSession): the dock
// chooses the harness and the place, the companion and the session service decide, and their words are said in the chat pane.
import { useEffect, useMemo, useState } from 'react';
import { BrushOverlayUtil, OverlayUtil, SelectionForegroundOverlayUtil, StateNode, atom, react, useEditor, useValue } from 'tldraw';
import { MenuButton, MenuGroup, MenuItem, keepOut } from '../menu.jsx';
import {
  DOCK, DOCK_VIEW, DROPPED_ACTIONS, KEPT_TOOLS, NOTE_SHAPE, NOTE_SIZE, askText, brushLabel, drawBrush, drawFrame, drawGhost, drawWire, hintOf, nameOfItem, selectionLabel, tidyPlan,
} from '../master-dock.js';
import { BARK, LEAF, LIMB, chosenHands, drawLens, lineageOf, traceWords } from '../master-limbs.js';
import { filesOf, filesWords, modelsWords, testAskLine, testStateOf } from '../master-tests.js';
import { fillComposer, getMaster, note, openRequestOf, openSession, openable, parsePlus, readControl, useMaster } from '../master-store.js';
import { useApp } from '../store.js';
import { DISPLAY_SHAPE } from './display-node.jsx';
import { OP_SHAPE, addOperationNode, operations } from './op-node.jsx';
import {
  AGENT_SHAPE, LIVE_SHAPE, LOG_SHAPE, MASTER_EDGE, PLAN_SHAPE, SESSION_SHAPE, SESSION_SIZE, TAG_SHAPE, TEST_SHAPE, TOOL_SHAPE, addNote, addOrder, agentNodeOf, allHandsOf, branchNote, ensureSessionNode,
  fitBoard, hands, harvestSession, harvestTest, setHands, wireNodes, faceLimbs,
} from './master-nodes.jsx';

// ── what a shape of the board is, in the dock's words ──────────────────────────────────────────────────────────────────────

/** A node's role, by its shape type (master-dock.js arranges and names nodes by role). */
export const ROLE = Object.freeze({
  [AGENT_SHAPE]: 'agent', [SESSION_SHAPE]: 'session', [PLAN_SHAPE]: 'plan', [TEST_SHAPE]: 'test', [TOOL_SHAPE]: 'tool', [LIVE_SHAPE]: 'live', [TAG_SHAPE]: 'tag', [LOG_SHAPE]: 'log', [NOTE_SHAPE]: 'note', [OP_SHAPE]: 'op', [DISPLAY_SHAPE]: 'display',
});
/** An arrow the page made or a person wired (never an arrow a person drew on an older board). */
const isWire = (s) => s.type === 'arrow' && !!s.meta && (s.meta.edge === MASTER_EDGE || s.meta.edge === 'timmy');
/** One of Timmy's own shapes: a node or a wire. Anything else on the board is a drawing an older board holds. */
export const isOwn = (s) => !!ROLE[s.type] || isWire(s);

function nodeItem(s) {
  const p = s.props || {};
  const role = ROLE[s.type];
  if (role === 'session') {
    const st = getMaster().state;
    const row = st && Array.isArray(st.sessions) ? st.sessions.find((x) => x.id === p.session) : null;
    return { role, session: p.session, title: p.title || (row && (row.harness || row.program)) || '', state: row ? row.state : '', agents: row ? !!row.agents : undefined };
  }
  if (role === 'test') {
    // (a test's run as this page last read it: master-store.js tests; before Start, its plan's state)
    const t = (s.meta && s.meta.test) || {};
    const view = p.run ? getMaster().tests[p.run] || null : null;
    const state = testStateOf({ run: p.run, view, proposal: t.proposal, refusal: t.refusal });
    const files = filesOf(view);
    const title = p.title || p.harness;
    return { role, title, run: p.run, state, line: testAskLine({ title, run: p.run, state, files: files.known ? filesWords(files) : '' }) };
  }
  if (role === 'tag') return { role, kind: p.kind, ref: p.ref, title: p.title };
  if (role === 'note') return { role, text: p.text };
  if (role === 'display') return { role, title: p.title, path: p.path };
  if (role === 'tool') return { role, title: p.tool || p.title };
  if (role === 'live') return { role, title: p.title || p.agentId || p.runId, status: p.status || '' };
  return { role, title: p.title || '' };
}

/** The picked shapes as the dock's items (master-dock.js: selectionLabel, askText). */
export function itemsOf(editor, shapes) {
  return shapes.map((s) => {
    if (ROLE[s.type]) return nodeItem(s);
    if (isWire(s)) {
      const a = s.meta.from ? editor.getShape(s.meta.from) : null;
      const b = s.meta.to ? editor.getShape(s.meta.to) : null;
      const kind = s.meta.edge === MASTER_EDGE ? s.meta.kind : s.meta.port === 'output' ? 'output' : 'input';
      return { role: 'wire', kind, from: a && ROLE[a.type] ? nameOfItem(nodeItem(a)) : '', to: b && ROLE[b.type] ? nameOfItem(nodeItem(b)) : '' };
    }
    return { role: 'drawing', title: s.type };
  });
}

// ── the tools' own state (one Master board to a page) ──────────────────────────────────────────────────────────────────────

/** What the next click on the board places: { kind, label, words, w, h, place(at) }, or null. */
const placing = atom('timmy dock: what the next click places', null);
/** Where the pointer is while something waits to be placed (the board's own coordinates), or null. */
const ghostAt = atom('timmy dock: where it would land', null);
/** A wire being made: { from, to, at } (two shape ids, to may be null, and the pointer), or null. */
const wiring = atom('timmy dock: a wire being made', null);

const pointOf = (editor) => { const p = editor.inputs.getCurrentPagePoint(); return { x: p.x, y: p.y }; };
/** The node under a point: any shape but an arrow, the topmost one. */
const nodeAt = (editor, point) => editor.getShapeAtPoint(point, { hitInside: true, margin: 0, filter: (s) => s.type !== 'arrow' && !editor.isShapeOrAncestorLocked(s) }) || null;

/** The next click places what the dock chose (a terminal, a workflow node, a note), centred on the click. Esc cancels. */
export class PlaceTool extends StateNode {
  static id = 'timmy-place';
  onEnter() { ghostAt.set(null); this.editor.setCursor({ type: 'cross', rotation: 0 }); }
  onExit() { ghostAt.set(null); placing.set(null); this.editor.setCursor({ type: 'default', rotation: 0 }); }
  onPointerMove() { ghostAt.set(pointOf(this.editor)); }
  onPointerDown() { ghostAt.set(pointOf(this.editor)); }
  onPointerUp() { this.put(pointOf(this.editor)); }
  onKeyDown(info) { if (info.key === 'Enter') { const c = this.editor.getViewportPageBounds().center; this.put({ x: c.x, y: c.y }); } }
  onCancel() { this.editor.setCurrentTool('select'); }
  put(p) {
    const want = placing.get();
    this.editor.setCurrentTool('select');
    if (want) want.place({ x: p.x - want.w / 2, y: p.y - want.h / 2 });
  }
}

/**
 * A wire between two nodes: a drag from one to the other, or a click on each. It makes the person's own wire (dotted, grey):
 * nothing starts and nothing is opened to anyone by it. Esc drops a wire being made, then goes back to Pick.
 */
export class WireTool extends StateNode {
  static id = 'timmy-wire';
  onEnter() { wiring.set(null); this.editor.setCursor({ type: 'cross', rotation: 0 }); }
  onExit() { wiring.set(null); this.editor.setCursor({ type: 'default', rotation: 0 }); }
  onPointerDown() {
    const at = pointOf(this.editor);
    const hit = nodeAt(this.editor, at);
    const w = wiring.get();
    if (w && hit && hit.id !== w.from) { this.make(w.from, hit.id); return; }
    wiring.set(hit ? { from: hit.id, to: null, at } : null);
  }
  onPointerMove() {
    const w = wiring.get();
    if (!w) return;
    const at = pointOf(this.editor);
    const hit = nodeAt(this.editor, at);
    wiring.set({ from: w.from, to: hit && hit.id !== w.from ? hit.id : null, at });
  }
  onPointerUp() {
    const w = wiring.get();
    if (!w) return;
    const hit = nodeAt(this.editor, pointOf(this.editor));
    // released on another node: the wire is made; on the node it started at: it waits for a click on the other; else dropped
    if (hit && hit.id !== w.from) this.make(w.from, hit.id);
    else if (!hit) wiring.set(null);
  }
  onCancel() { if (wiring.get()) wiring.set(null); else this.editor.setCurrentTool('select'); }
  make(from, to) {
    const editor = this.editor;
    const id = wireNodes(editor, from, to);
    editor.setCurrentTool('select');
    if (id) editor.select(id);
  }
}

export const DOCK_TOOLS = [PlaceTool, WireTool];

// ── the drag box, the selection frame, the landing place and the wire: Timmy's own overlay utils ───────────────────────────

/** The board's colours for the overlays, from tldraw's theme as the page set it (theme.js: the selection is amber, never green). */
function lookOf(editor) {
  const c = editor.getCurrentTheme().colors[editor.getColorMode()];
  return { zoom: editor.getZoomLevel(), stroke: c.selectionStroke, hair: c.brushStroke, fill: c.brushFill, ground: c.background };
}
const boxOf = (editor, id) => { const b = editor.getShapePageBounds(id); return b ? { x: b.x, y: b.y, w: b.w, h: b.h } : null; };

/** The drag box, in place of tldraw's `brush` overlay: Timmy's dashed box with the count of what it holds. */
export class TimmyBrush extends BrushOverlayUtil {
  render(ctx, overlays) {
    const overlay = overlays[0];
    if (!overlay) return;
    const picked = this.editor.getSelectedShapes().filter((s) => s.type !== 'arrow').length;
    drawBrush(ctx, overlay.props, { ...lookOf(this.editor), label: brushLabel(picked), at: pointOf(this.editor) });
  }
}

/**
 * The selection frame, in place of tldraw's `selection_foreground` overlay: Timmy's brackets, grips and label. What may be
 * dragged, and where (the grips' and the rotate corners' hit areas and cursors), stays tldraw's own, inherited unchanged; only
 * the drawing is Timmy's. The parts only a drawing of tldraw's own has (an image's crop, a touch screen's rotate grip, a text's
 * side grips) are drawn by tldraw's own methods, and if this version of tldraw has not the reading this frame is drawn from,
 * tldraw draws the whole frame itself.
 */
export class TimmyFrame extends SelectionForegroundOverlayUtil {
  render(ctx, overlays) {
    if (typeof this._computeSelectionState !== 'function') { super.render(ctx, overlays); return; }
    const state = this._computeSelectionState();
    if (!state) return;
    const editor = this.editor;
    ctx.save();
    ctx.translate(state.bounds.x, state.bounds.y);
    ctx.rotate(state.rotation);
    ctx.translate(state.expandOffsetX, state.expandOffsetY);
    drawFrame(ctx, { width: state.width, height: state.height }, {
      ...lookOf(editor), box: !!state.shouldDisplayBox, grips: !!state.showResizeHandles, alternate: !state.hideAlternateCornerHandles, one: !!state.showOnlyOneHandle,
      // (while a drag box is being drawn its own count says what is picked: the frame's label waits for the release)
      label: state.shouldDisplayBox && !editor.isIn('select.brushing') ? selectionLabel(itemsOf(editor, editor.getSelectedShapes())) : '',
    });
    const colors = typeof this._getThemeColors === 'function' ? this._getThemeColors() : null;
    if (colors) {
      if (typeof this._renderCropHandles === 'function') this._renderCropHandles(ctx, state, colors);
      if (typeof this._renderMobileRotateHandle === 'function') this._renderMobileRotateHandle(ctx, state, colors);
      if (typeof this._renderTextResizeHandles === 'function') this._renderTextResizeHandles(ctx, state, colors);
    }
    ctx.restore();
  }
}

/** Where the node the dock chose will land, under the pointer, while timmy-place waits for the click. */
export class TimmyGhost extends OverlayUtil {
  static type = 'timmy_ghost';
  options = { zIndex: 320 };
  isActive() { return !!placing.get() && !!ghostAt.get(); }
  getOverlays() {
    const want = placing.get();
    const at = ghostAt.get();
    return want && at ? [{ id: 'timmy_ghost', type: 'timmy_ghost', props: { x: at.x - want.w / 2, y: at.y - want.h / 2, w: want.w, h: want.h, label: want.label } }] : [];
  }
  render(ctx, overlays) {
    const o = overlays[0];
    if (o) drawGhost(ctx, o.props, { ...lookOf(this.editor), label: o.props.label });
  }
}

/** A wire being made with timmy-wire: its start, the line to the pointer, and the node it would reach. */
export class TimmyWire extends OverlayUtil {
  static type = 'timmy_wire';
  options = { zIndex: 320 };
  isActive() { return !!wiring.get(); }
  getOverlays() {
    const w = wiring.get();
    const from = w ? boxOf(this.editor, w.from) : null;
    return w && from ? [{ id: 'timmy_wire', type: 'timmy_wire', props: { from, to: w.to ? boxOf(this.editor, w.to) : null, at: w.at } }] : [];
  }
  render(ctx, overlays) {
    const o = overlays[0];
    if (o) drawWire(ctx, o.props, lookOf(this.editor));
  }
}

/** Trace (round R24, slice 4): the nodes whose lineage is lit, as they were picked when Trace was pressed; null when off. */
const lens = atom('timmy dock: the lineage that is lit', null);

/** The page's own arrows as the lineage reads them: { id, from, to, kind }. */
const edgesOf = (editor) => editor.getCurrentPageShapes().filter((x) => x.type === 'arrow' && x.meta && x.meta.edge === MASTER_EDGE && x.meta.from && x.meta.to).map((x) => ({ id: x.id, from: x.meta.from, to: x.meta.to, kind: x.meta.kind }));
const LIMB_COLOR = { 'timmy-bark': BARK, 'timmy-leaf': LEAF };

/** The lineage of the traced nodes on the board now (master-limbs.js: lineageOf; the agent's node is the trunk). */
function lineageNow(editor) {
  const picked = (lens.get() || []).filter((id) => !!editor.getShape(id));
  if (!picked.length) return null;
  const agent = agentNodeOf(editor);
  return lineageOf(edgesOf(editor), picked, agent ? agent.id : null);
}

/** Trace: everything outside one lineage dimmed, its nodes ringed, its arrows drawn again in their colours. */
export class TimmyLens extends OverlayUtil {
  static type = 'timmy_lens';
  options = { zIndex: 60 };
  isActive() { return !!lens.get(); }
  getOverlays() {
    const editor = this.editor;
    const line = lineageNow(editor);
    if (!line) return [];
    const boxes = [...line.nodes].map((id) => boxOf(editor, id)).filter(Boolean);
    const paths = [];
    for (const id of line.edges) {
      const arrow = editor.getShape(id);
      if (!arrow) continue;
      // (the arrow's own outline, in the board's coordinates: its bend and its ends are tldraw's)
      const points = editor.getShapePageTransform(id).applyToPoints(editor.getShapeGeometry(id).vertices).map((v) => ({ x: v.x, y: v.y }));
      paths.push({ points, color: LIMB_COLOR[arrow.props.color] || '' });
    }
    const v = editor.getViewportPageBounds();
    return [{ id: 'timmy_lens', type: 'timmy_lens', props: { view: { x: v.x, y: v.y, w: v.w, h: v.h }, boxes, paths } }];
  }
  render(ctx, overlays) {
    const o = overlays[0];
    if (!o) return;
    const look = lookOf(this.editor);
    drawLens(ctx, o.props.view, o.props.boxes, o.props.paths, { zoom: look.zoom, shade: 'rgba(0, 0, 0, 0.72)', line: look.stroke });
  }
}

export const DOCK_OVERLAYS = [TimmyBrush, TimmyFrame, TimmyGhost, TimmyWire, TimmyLens];

// ── what the buttons do ───────────────────────────────────────────────────────────────────────────────────────────────────

function arm(editor, want) {
  // (the tool first: leaving another tool clears what was waiting; choosing again while it waits only changes what waits)
  editor.setCurrentTool('timmy-place');
  placing.set(want);
  // the board takes the keyboard (a list this was chosen from is outside it and closes): Enter places, Esc cancels
  editor.focus();
  try { editor.getContainer().focus({ preventScroll: true }); } catch { /* the focus stays */ }
}

/** Note: the next click puts a note there. */
export function armNote(editor) { arm(editor, { kind: 'note', label: 'NOTE', words: 'the note', w: NOTE_SIZE.w, h: NOTE_SIZE.h, place: (at) => { addNote(editor, at); } }); }

/**
 * Opens a session on a harness (or a shell) as the person's own act, and puts its terminal where the person clicked. The
 * request is the message line's own `+ <harness> [agents]` (master-words.js: parsePlus), so the dock and the line agree.
 */
async function openAt(editor, id, agents, at) {
  const p = parsePlus(`+ ${id}${agents ? ' agents' : ''}`);
  if (p.error) { note('failed', p.error); return; }
  const before = new Set(editor.getCurrentPageShapes().filter((s) => s.type === SESSION_SHAPE).map((s) => s.id));
  const r = await openSession(openRequestOf(p));
  if (!r.ok) return; // (openSession said the companion's own words in the chat pane)
  const st = getMaster().state;
  const row = (st && Array.isArray(st.sessions) && st.sessions.find((s) => s.id === r.id)) || { id: r.id, harness: p.harness || null, program: p.program ? p.program[0].split('/').pop() : null, agents: !!p.agents, state: 'open' };
  const node = ensureSessionNode(editor, row, true);
  if (node && !before.has(node.id)) editor.run(() => { editor.updateShape({ id: node.id, type: SESSION_SHAPE, x: at.x, y: at.y }); }, { history: 'ignore' });
}

/** Ask: the picked nodes, one line each, in the message line (nothing is sent). Answers whether there was anything to say. */
export function askPicked(editor) {
  const text = askText(itemsOf(editor, editor.getSelectedShapes()));
  if (!text) return false;
  fillComposer(text);
  return true;
}

/** Tidy: the nodes around the agent (master-dock.js: tidyPlan), moved in one step an undo takes back; then all in view. */
export function tidyBoard(editor) {
  const page = editor.getCurrentPageId();
  const nodes = [];
  for (const s of editor.getCurrentPageShapes()) {
    if (!ROLE[s.type] || s.parentId !== page || editor.isShapeOrAncestorLocked(s)) continue;
    const b = editor.getShapePageBounds(s.id);
    // (a test stands where a terminal stands: beyond the note it was branched from)
    if (b) nodes.push({ id: s.id, type: s.type, role: ROLE[s.type] === 'test' ? 'session' : ROLE[s.type], x: b.x, y: b.y, w: b.w, h: b.h });
  }
  // (what a note grew stands beyond it: the board's branch and harvest limbs, master-dock.js tidyPlan)
  const moves = tidyPlan(nodes, undefined, edgesOf(editor).filter((e) => e.kind === 'branch' || e.kind === 'harvest'));
  if (moves.length) {
    const typeOf = new Map(nodes.map((n) => [n.id, n.type]));
    editor.markHistoryStoppingPoint('timmy tidy');
    // (each limb by the sides that will face each other where the nodes are about to stand)
    faceLimbs(editor, new Map(moves.map((m) => [m.id, m])));
    editor.animateShapes(moves.map((m) => ({ id: m.id, type: typeOf.get(m.id), x: m.x, y: m.y })), { animation: { duration: 220 } });
  }
  setTimeout(() => fitBoard(editor), moves.length ? 260 : 0);
  return moves.length;
}

const pickedOf = (editor, type) => editor.getSelectedShapes().filter((x) => x.type === type);

/** Branch: every picked note, forked to the chosen hands (pages/master-nodes.jsx: branchNote). Answers how many terminals started. */
export async function branchPicked(editor, ids = null, agents = false) {
  const notes = pickedOf(editor, NOTE_SHAPE);
  if (!notes.length) { note('note', 'Branch forks a note: pick one or more notes first.'); return 0; }
  let n = 0;
  for (const x of notes) n += await branchNote(editor, x.id, ids, agents);
  return n;
}

/** Add: every picked note becomes an order of the main workflow, in the order they stand on the board (top to bottom). */
export function addPicked(editor) {
  const notes = pickedOf(editor, NOTE_SHAPE).sort((a, b) => a.y - b.y || a.x - b.x);
  if (!notes.length) { note('note', 'Add sends a note into the workflow: pick one or more notes first.'); return 0; }
  return notes.filter((x) => addOrder(editor, x.id)).length;
}

/** Harvest: every picked terminal's last screen, and every picked test's result, each as a note beside it. */
export async function harvestPicked(editor) {
  const terms = pickedOf(editor, SESSION_SHAPE);
  const tests = pickedOf(editor, TEST_SHAPE);
  if (!terms.length && !tests.length) { note('note', 'Harvest reads a terminal or a test: pick one or more first.'); return 0; }
  let n = 0;
  for (const x of terms) if (await harvestSession(editor, x.id)) n += 1;
  for (const x of tests) if (await harvestTest(editor, x.id)) n += 1;
  return n;
}

/** Trace: lights the lineage of what is picked; pressed again (or with nothing picked) it ends. Answers whether it is on. */
export function traceBoard(editor) {
  if (lens.get()) { lens.set(null); return false; }
  const picked = editor.getSelectedShapes().filter((x) => !!ROLE[x.type]).map((x) => x.id);
  if (!picked.length) { note('note', 'Trace lights one lineage: pick a node first.'); return false; }
  lens.set(picked);
  return true;
}

/**
 * tldraw's tool list and actions for this board (its `overrides` prop): Pick and Move are tldraw's own select and hand tools
 * with their keys (V, H); every other generic tool is left out, with its key; W, N and A are the dock's. ⇧1 fits the board the
 * dock's way (never closer than 100 %).
 */
export const DOCK_OVERRIDES = {
  actions(editor, actions) {
    const kept = { ...actions };
    for (const id of DROPPED_ACTIONS) delete kept[id];
    if (kept['zoom-to-fit']) kept['zoom-to-fit'] = { ...kept['zoom-to-fit'], onSelect() { fitBoard(editor); } };
    return kept;
  },
  tools(editor, tools) {
    const kept = {};
    for (const id of KEPT_TOOLS) if (tools[id]) kept[id] = tools[id];
    kept['timmy-wire'] = { id: 'timmy-wire', label: 'tool.timmy-wire', icon: 'tool-arrow', kbd: 'w', onSelect() { editor.setCurrentTool('timmy-wire'); } };
    kept['timmy-note'] = { id: 'timmy-note', label: 'tool.timmy-note', icon: 'tool-note', kbd: 'n', onSelect() { armNote(editor); } };
    kept['timmy-ask'] = { id: 'timmy-ask', label: 'tool.timmy-ask', icon: 'tool-text', kbd: 'a', onSelect() { askPicked(editor); } };
    // round R24, slice 4: the four that act on what is picked (B, G, R, T)
    kept['timmy-branch'] = { id: 'timmy-branch', label: 'tool.timmy-branch', icon: 'tool-arrow', kbd: 'b', onSelect() { branchPicked(editor); } };
    kept['timmy-add'] = { id: 'timmy-add', label: 'tool.timmy-add', icon: 'tool-arrow', kbd: 'g', onSelect() { addPicked(editor); } };
    kept['timmy-harvest'] = { id: 'timmy-harvest', label: 'tool.timmy-harvest', icon: 'tool-note', kbd: 'r', onSelect() { harvestPicked(editor); } };
    kept['timmy-trace'] = { id: 'timmy-trace', label: 'tool.timmy-trace', icon: 'tool-text', kbd: 't', onSelect() { traceBoard(editor); } };
    return kept;
  },
  translations: { en: { 'tool.timmy-wire': 'Wire', 'tool.timmy-note': 'Note', 'tool.timmy-ask': 'Ask', 'tool.timmy-branch': 'Branch', 'tool.timmy-add': 'Add', 'tool.timmy-harvest': 'Harvest', 'tool.timmy-trace': 'Trace' } },
};

/** tldraw's options for this board: a double click on the empty board makes nothing (it made a generic text shape). */
export const DOCK_OPTIONS = { createTextOnCanvasDoubleClick: false };

const BOARD_TOOLS = new Set([...KEPT_TOOLS, PlaceTool.id, WireTool.id]);

/**
 * The board's own behaviour around the dock, set once the editor is there; answers how to stop it.
 *   - the board's element says the tool and the cursor (data-tool, data-cursor), for the board's sheet (master.css): the
 *     nodes let the pointer through while a node is being placed or wired, and an unturned resize takes Timmy's cursor;
 *   - a tool that is not the board's cannot stay selected (no key or button of this page selects one; this holds it);
 *   - text pasted onto the board becomes a note of the person's, where it was pasted;
 *   - a node taken off the board takes the page's arrows and the person's wires that ended at it with it (an undo brings
 *     the node back with them).
 */
export function watchBoard(editor) {
  const el = editor.getContainer().closest('.tx-master-board');
  const stopAttrs = react('timmy dock: the board’s tool and cursor', () => {
    const tool = editor.getCurrentToolId();
    const cursor = editor.getInstanceState().cursor;
    if (el) { el.dataset.tool = tool; el.dataset.cursor = cursor.rotation ? 'turned' : cursor.type; }
  });
  const stopTools = react('timmy dock: only the board’s tools', () => {
    if (!BOARD_TOOLS.has(editor.getCurrentToolId())) queueMicrotask(() => { if (!BOARD_TOOLS.has(editor.getCurrentToolId())) editor.setCurrentTool('select'); });
  });
  editor.registerExternalContentHandler('text', async ({ point, text }) => {
    const p = point || editor.getViewportPageBounds().center;
    const t = String(text || '').trim();
    if (t) addNote(editor, { x: p.x - NOTE_SIZE.w / 2, y: p.y - NOTE_SIZE.h / 2 }, t);
  });
  // Esc ends a trace (the board keeps the keyboard; tldraw's own Esc still does what it does)
  const onKey = (e) => { if (e.key === 'Escape' && lens.get()) lens.set(null); };
  const box = editor.getContainer();
  box.addEventListener('keydown', onKey, true);
  const stopEdges = editor.sideEffects.registerAfterDeleteHandler('shape', (shape) => {
    if (shape.type === 'arrow') return;
    const ends = editor.getCurrentPageShapes().filter((s) => s.type === 'arrow' && s.meta && s.meta.edge === MASTER_EDGE && (s.meta.from === shape.id || s.meta.to === shape.id));
    if (ends.length) editor.deleteShapes(ends.map((s) => s.id));
  });
  return () => { stopAttrs(); stopTools(); stopEdges(); box.removeEventListener('keydown', onKey, true); lens.set(null); placing.set(null); ghostAt.set(null); wiring.set(null); if (el) { delete el.dataset.tool; delete el.dataset.cursor; } };
}

// ── the dock ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

const svg = (children) => <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{children}</svg>;
/** The dock's own glyphs, drawn for it (no icon of tldraw's is used). */
const GLYPH = {
  pick: svg(<><path d="M3.5 2.5l12 5.2-5.4 1.7-1.8 5.4z" /><rect x="13" y="13" width="4.5" height="4.5" rx="1" fill="currentColor" stroke="none" /></>),
  move: svg(<path d="M10 2.5v15M2.5 10h15M7.6 5L10 2.5 12.4 5M7.6 15l2.4 2.5 2.4-2.5M5 7.6L2.5 10 5 12.4M15 7.6l2.5 2.4-2.5 2.4" />),
  harness: svg(<><rect x="2.5" y="4" width="15" height="12" rx="2" /><path d="M5.8 8.2l2.6 2-2.6 2M10.4 12.4h3.6" /></>),
  workflow: svg(<><rect x="2.5" y="3" width="5.5" height="4.5" rx="1" /><rect x="12" y="3" width="5.5" height="4.5" rx="1" /><rect x="7.2" y="12.5" width="5.5" height="4.5" rx="1" /><path d="M5.2 7.5v2.4h9.6V7.5M10 9.9v2.6" /></>),
  wire: svg(<><circle cx="4.5" cy="14.5" r="2" /><circle cx="15.5" cy="5.5" r="2" /><path d="M6.4 13.5C10.4 12.2 9.6 7.8 13.6 6.5" strokeDasharray="1.2 2.6" /></>),
  note: svg(<><path d="M4.5 3h8l3 3v11h-11z" /><path d="M12.5 3v3h3M7 10h6M7 13h4" /></>),
  ask: svg(<><path d="M3 4h14v9.5H9.6L6 16.6v-3.1H3z" /><path d="M8 7l2.6 1.8L8 10.6" /></>),
  tidy: svg(<><rect x="3" y="3" width="6" height="6" rx="1" /><rect x="11" y="3" width="6" height="3.5" rx="1" /><rect x="11" y="8.5" width="6" height="8.5" rx="1" /><rect x="3" y="11" width="6" height="6" rx="1" /></>),
  fit: svg(<><path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4" /><rect x="7.5" y="7.5" width="5" height="5" rx="1" /></>),
  // round R24, slice 4. Branch: a limb leaving a trunk; Add: a shoot joining it; Harvest: a screen coming back as a note;
  // Trace: one path lit among others.
  branch: svg(<><path d="M5 17.5V2.5" /><path d="M5 12c0-3.4 2.6-3.6 5.2-4.2 2.4-.6 3.8-1.6 4.3-4" /><circle cx="14.6" cy="3.6" r="1.6" fill="currentColor" stroke="none" /></>),
  add: svg(<><path d="M15 17.5V2.5" /><path d="M3 9.5h8.4M8.4 6.4l3.2 3.1-3.2 3.1" /></>),
  harvest: svg(<><rect x="2.5" y="3" width="9.5" height="7.5" rx="1.4" /><path d="M5 6l1.7 1.3L5 8.6" /><path d="M9.5 13.5h8v4h-8zM13.5 10.5v3M12 12l1.5 1.5L15 12" /></>),
  trace: svg(<><circle cx="4" cy="15.5" r="1.8" /><circle cx="10" cy="9.5" r="1.8" fill="currentColor" /><circle cx="16" cy="4" r="1.8" /><path d="M5.3 14.2l3.4-3.4M11.3 8.3l3.4-3.1" /><path d="M16 9.5v7M12.5 16.5h7" strokeDasharray="1 2.4" /></>),
};
GLYPH.node = GLYPH.harness;
const SPEC = Object.fromEntries([...DOCK, ...DOCK_VIEW].map((d) => [d.id, d]));
const titleOf = (id, why) => `${why || SPEC[id].about}${!why && SPEC[id].key ? ` (${SPEC[id].key})` : ''}`;

/** One button of the dock: a real button, its word under its glyph, pressed while its tool is the board's. */
function DockButton({ id, on, toggle = false, disabled = false, why = '', onPress, primary = false, tone = '' }) {
  const spec = SPEC[id];
  return (
    <button type="button" className={`tx-dock-btn${on ? ' is-on' : ''}${primary ? ' is-primary' : ''}${tone ? ` is-${tone}` : ''}`} data-dock={id} disabled={disabled} title={titleOf(id, disabled ? why : '')}
      aria-pressed={toggle ? !!on : undefined} aria-keyshortcuts={spec.key && spec.key.length === 1 ? spec.key : undefined} onClick={onPress}>
      <span className="tx-dock-glyph" aria-hidden="true">{GLYPH[id]}</span>
      <span className="tx-dock-label">{spec.label}</span>
    </button>
  );
}

/** The dock: tldraw's `Toolbar` component for the Master board. */
/**
 * Round R25: whether tldraw draws something of its own in the board's bottom corner (its notice, or its watermark). Read
 * from the page as it is (the SDK decides what it draws and when: not on a board under 700 px, for one), never assumed
 * from a state. The dock uses it only to keep out of that corner: nothing of the SDK's is moved, covered or hidden.
 */
function useSdkCorner(editor) {
  const [taken, setTaken] = useState(false);
  useEffect(() => {
    const container = editor.getContainer();
    const read = () => {
      const el = container.querySelector('[class*="tl-watermark"]');
      const drawn = el ? (el.querySelector('button, img, a') || el).getBoundingClientRect() : null;
      setTaken(!!drawn && drawn.width > 0 && drawn.height > 0);
    };
    read();
    // (the SDK adds its element beside the canvas, and changes it when the board's width crosses its own "mobile" line;
    // however often the board's own nodes change, the corner is read at most once a frame)
    let frame = 0;
    const soon = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; read(); }); };
    const added = new MutationObserver(soon);
    added.observe(container, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-mobile', 'data-unlicensed'] });
    const resized = new ResizeObserver(soon);
    resized.observe(container);
    return () => { added.disconnect(); resized.disconnect(); if (frame) cancelAnimationFrame(frame); };
  }, [editor]);
  return taken;
}

export function MasterDock() {
  const editor = useEditor();
  const sdkCorner = useSdkCorner(editor);
  const tool = useValue('timmy dock: tool', () => editor.getCurrentToolId(), [editor]);
  const zoom = useValue('timmy dock: zoom', () => Math.round(editor.getZoomLevel() * 100), [editor]);
  const askable = useValue('timmy dock: something to ask about', () => editor.getSelectedShapes().some((s) => isOwn(s)), [editor]);
  const want = useValue(placing);
  const wire = useValue(wiring);
  const master = useMaster((s) => s.state);
  const [agents, setAgents] = useState(false);
  const [busy, setBusy] = useState('');
  const picked = useValue('timmy dock: what is picked, by kind', () => { const sel = editor.getSelectedShapes(); return `${sel.filter((x) => x.type === NOTE_SHAPE).length}:${sel.filter((x) => x.type === SESSION_SHAPE || x.type === TEST_SHAPE).length}:${sel.filter((x) => !!ROLE[x.type]).length}`; }, [editor]);
  const [notes, terms, nodes] = picked.split(':').map(Number);
  const traced = useValue('timmy dock: the lineage that is lit', () => { const line = lens.get() ? lineageNow(editor) : null; return lens.get() ? (line ? line.nodes.size : 0) : -1; }, [editor]);
  const chosen = useValue(hands);
  const [ops, setOps] = useState(null);
  useEffect(() => { let gone = false; operations().then((x) => { if (!gone) setOps(Array.isArray(x) ? x : []); }); return () => { gone = true; }; }, []);
  const can = openable(master);
  const harnesses = master && Array.isArray(master.harnesses) ? master.harnesses : [];
  const here = harnesses.filter((h) => h.found);
  const away = harnesses.filter((h) => !h.found);
  // (the test hands: the Control Room's harnesses, each on a copy of the project; read when the dock is shown and when the
  // Branch menu is opened)
  const control = useMaster((s) => s.control);
  const mayLook = useApp((s) => s.localPermission);
  useEffect(() => { readControl(); }, [mayLook]);
  const allHands = useMemo(() => allHandsOf(harnesses, control), [harnesses, control]);
  const testHands = allHands.filter((h) => h.way === 'copy');
  const to = useMemo(() => chosenHands(allHands, chosen), [allHands, chosen]);
  const hint = hintOf({ tool, placing: want, wiring: wire, trace: traced >= 0 ? traceWords(traced) : '' });
  const toggleHand = (id) => setHands(to.includes(id) ? to.filter((x) => x !== id) : [...to, id]);
  const doing = (what, fn) => async () => { if (busy) return; setBusy(what); try { await fn(); } finally { setBusy(''); } };
  const terminal = (id, close) => {
    close(false);
    arm(editor, { kind: 'harness', id, label: `TERMINAL · ${id}`, words: id === 'shell' ? 'the shell’s terminal' : `${id}’s terminal`, w: SESSION_SIZE.w, h: SESSION_SIZE.h, place: (at) => { openAt(editor, id, agents, at); } });
  };
  const workflow = (op, close) => {
    close(false);
    arm(editor, { kind: 'workflow', id: op.id, label: `WORKFLOW · ${op.label}`, words: `the ${op.label} node`, w: 380, h: 420,
      place: (at) => { const made = addOperationNode(editor, op, at); if (made) editor.select(made); note('ok', `Added a workflow node: ${op.label}. Connect its inputs and run it from the node.`); } });
  };
  const waits = (kind) => tool === 'timmy-place' && !!want && want.kind === kind;
  return (
    <div className="tx-dock-wrap" data-corner={sdkCorner ? 'taken' : undefined} {...keepOut}>
      {hint ? <p className="tx-dock-hint" role="status">{hint}</p> : null}
      <div className="tx-dock" role="group" aria-label="The board’s tools" data-tool={tool} data-waits={want ? want.kind : ''}>
        <DockButton id="pick" toggle on={tool === 'select'} onPress={() => editor.setCurrentTool('select')} />
        <DockButton id="move" toggle on={tool === 'hand'} onPress={() => editor.setCurrentTool('hand')} />
        <span className="tx-dock-sep" aria-hidden="true" />
        <MenuButton label="Node" glyph={GLYPH.node} title={titleOf('node')} menuLabel="Place a node where you click" className={`tx-dock-menu${waits('harness') || waits('workflow') ? ' is-on' : ''}`} buttonClass="tx-dock-btn" data={{ 'data-dock': 'node' }}>
          {(close) => (
            <>
              <MenuGroup label="Harnesses on this computer">
                {!can.ok ? <MenuItem disabled>{can.why}</MenuItem>
                  : here.length ? here.map((h) => <MenuItem key={h.id} onSelect={() => terminal(h.id, close)} hint={h.label} data={{ 'data-harness': h.id }}>{h.id}</MenuItem>)
                    : <MenuItem disabled>None of this build’s harnesses is on the PATH.</MenuItem>}
              </MenuGroup>
              <MenuGroup label="A program">
                <MenuItem disabled={!can.ok} onSelect={() => terminal('shell', close)} hint="/bin/sh in a terminal of its own" data={{ 'data-harness': 'shell' }}>shell</MenuItem>
                <MenuItem disabled={!can.ok} onSelect={() => { close(false); fillComposer('+ -- '); }} hint="Any program, given as its words in the message line" data={{ 'data-harness': 'other' }}>another program…</MenuItem>
              </MenuGroup>
              <MenuGroup label="Who may use it">
                <button type="button" role="menuitemcheckbox" aria-checked={agents} className="ta-menu-item" data-dock-agents={agents ? 'yes' : 'no'} onClick={(e) => { e.stopPropagation(); setAgents((v) => !v); }}>
                  <span className="ta-menu-check" aria-hidden="true">{agents ? '✓' : ''}</span>
                  <span className="ta-menu-words">The agent may use it<small className="ta-menu-hint">{agents ? 'On: it is opened with “agents”, so the agent may use it.' : 'Off: the terminal is yours alone.'}</small></span>
                </button>
              </MenuGroup>
              <MenuGroup label="Workflow nodes">
                {ops && ops.length ? ops.map((o) => <MenuItem key={o.id} onSelect={() => workflow(o, close)} hint={o.what || o.lead || o.app || ''} data={{ 'data-op': o.id }}>{o.label}</MenuItem>)
                  : <MenuItem disabled>{ops ? 'This Timmy offers no operation.' : 'Reading the operations…'}</MenuItem>}
              </MenuGroup>
              {away.length ? (
                <MenuGroup label="Not on this computer">
                  <MenuItem disabled hint={away.map((h) => h.id).join(' · ')} data={{ 'data-harness-away': String(away.length) }}>{away.length} more of Timmy’s table, not found on the PATH</MenuItem>
                </MenuGroup>
              ) : null}
            </>
          )}
        </MenuButton>
        <DockButton id="note" toggle on={waits('note')} onPress={() => (waits('note') ? editor.setCurrentTool('select') : armNote(editor))} />
        <DockButton id="wire" toggle on={tool === 'timmy-wire'} onPress={() => editor.setCurrentTool(tool === 'timmy-wire' ? 'select' : 'timmy-wire')} />
        <span className="tx-dock-sep" aria-hidden="true" />
        <MenuButton label="Branch" glyph={GLYPH.branch} title={titleOf('branch', can.ok ? '' : can.why)} disabled={!can.ok} menuLabel="Fork the picked notes to these hands" className="tx-dock-menu is-branch" buttonClass="tx-dock-btn" data={{ 'data-dock': 'branch' }} onOpen={() => { readControl(); }}>
          {(close) => (
            <>
              <MenuGroup label="Hands on this computer">
                {allHands.filter((h) => h.found && h.way !== 'copy').map((h) => (
                  <button key={h.id} type="button" role="menuitemcheckbox" aria-checked={to.includes(h.id)} className="ta-menu-item" data-hand={h.id} data-way={h.way} onClick={(e) => { e.stopPropagation(); toggleHand(h.id); }}>
                    <span className="ta-menu-check" aria-hidden="true">{to.includes(h.id) ? '✓' : ''}</span>
                    <span className="ta-menu-words">{h.id}<small className="ta-menu-hint">{h.way === 'task' ? `one task, then it ends: ${h.form}` : `stays open: ${h.form}`}</small></span>
                  </button>
                ))}
              </MenuGroup>
              <MenuGroup label="Test on a copy of the project">
                {testHands.map((h) => (
                  <button key={h.id} type="button" role="menuitemcheckbox" aria-checked={to.includes(h.id)} aria-disabled={!h.found} className="ta-menu-item" data-hand={h.id} data-way={h.way} data-found={h.found ? 'yes' : 'no'}
                    onClick={(e) => { e.stopPropagation(); if (h.found) toggleHand(h.id); }}>
                    <span className="ta-menu-check" aria-hidden="true">{to.includes(h.id) ? '✓' : ''}</span>
                    <span className="ta-menu-words">{h.label}<small className="ta-menu-hint">{h.found ? 'its plan waits on a TEST node; you start it there. The project is not changed' : `needs setup: ${h.needs}`}</small></span>
                  </button>
                ))}
                <MenuItem disabled hint={modelsWords(control)} data={{ 'data-test-models': String(control && control.ok && Array.isArray(control.models) ? control.models.length : 0), 'data-test-permission': control && control.permission ? control.permission : '' }}>{testHands.length ? 'A test runs on a local model, never a paid one' : control && !control.ok ? 'No test can be planned from here now' : control ? 'The Control Room lists no test harness here' : 'Reading the Control Room’s harnesses…'}</MenuItem>
              </MenuGroup>
              <MenuGroup label={notes ? `Fork ${notes === 1 ? 'the picked note' : `the ${notes} picked notes`}` : 'Pick a note first'}>
                <MenuItem disabled={!notes || !to.length || !!busy} onSelect={() => { close(false); doing('branch', () => branchPicked(editor, to, agents))(); }} data={{ 'data-branch-go': String(to.length) }}
                  hint={to.length ? `${to.map((id) => { const h = allHands.find((x) => x.id === id); return h && h.way === 'copy' ? `a test with ${h.label}` : id; }).join(', ')}: each in a node of its own beside the note, outside the main workflow` : 'Tick at least one hand above'}>
                  {to.length > 1 ? `Branch to ${to.length} hands` : (() => { const h = allHands.find((x) => x.id === to[0]); return h && h.way === 'copy' ? `Plan a test with ${h.label}` : `Branch to ${to[0] || 'a hand'}`; })()}</MenuItem>
              </MenuGroup>
              {away.length ? (
                <MenuGroup label="Not on this computer">
                  <MenuItem disabled hint={away.map((h) => h.id).join(' · ')} data={{ 'data-hands-away': String(away.length) }}>{away.length} more of Timmy’s table, not found on the PATH</MenuItem>
                </MenuGroup>
              ) : null}
            </>
          )}
        </MenuButton>
        <DockButton id="add" tone="add" disabled={!notes} why="Pick one or more notes first: Add sends each into the main workflow as an order." onPress={() => addPicked(editor)} />
        <DockButton id="harvest" tone="branch" disabled={!terms || !!busy} why="Pick one or more terminals or tests first: Harvest brings a terminal’s last screen, or a test’s result, back as a note." onPress={doing('harvest', () => harvestPicked(editor))} />
        <span className="tx-dock-sep" aria-hidden="true" />
        <DockButton id="ask" primary disabled={!askable} why="Pick one or more nodes first: Ask puts them in your next message." onPress={() => askPicked(editor)} />
        <DockButton id="trace" toggle on={traced >= 0} disabled={traced < 0 && !nodes} why="Pick a node first: Trace lights its lineage." onPress={() => traceBoard(editor)} />
        <span className="tx-dock-sep is-view" aria-hidden="true" />
        <DockButton id="tidy" onPress={() => tidyBoard(editor)} />
        <DockButton id="fit" onPress={() => fitBoard(editor)} />
        <button type="button" className="tx-dock-zoom" data-dock="zoom" title="Show the board at 100 % (⇧0)" aria-label={`Zoom ${zoom} %: show the board at 100 %`}
          onClick={() => editor.resetZoom(editor.getViewportScreenCenter(), { animation: { duration: 160 } })}>{zoom}%</button>
      </div>
    </div>
  );
}
