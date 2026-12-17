// Round R23 (the operator's order of 2026-12-09): the Master page, a dual screen. LEFT: the project's agent chat as a REPL
// (the Chat's own real turn: POST /api/chat/turn, its NEEDS YOU, its Stop, its receipts; nothing here is a second chat).
// RIGHT: a licensed tldraw canvas of what that chat is driving: the agent's node, one terminal node per session
// (src/session, round R22: a harness or any program in a terminal of its own), the session receipts, and what was attached.
//
// The composer's three commands (each is said in the conversation as what the companion answered, never assumed):
//   /   the project's skills (skills/, .agents/skills/, .claude/skills/; skills-lock.json): one is attached to the next
//       message, its text between two marked lines; plus the page's own /new /stop /model /sessions /fit /help
//   @   an integration from the one catalog (GET /api/catalog): attached to the next message as one line that says its
//       state in the catalog's own word (installed is not callable; callable is not verified)
//   +   adds a node: + <harness> [<endpoint>:<model>] [agents] opens a session on that harness; + shell; + -- <program> for
//       any program as its argv; + workflow adds an executable operation node (the Workspace's own)
//
// Round R24, slice 2: the board also adds nodes BY ITSELF as the chat runs, from what the companion recorded (never from a
// guess): a node for each tool the agent called (the project's log lists the call), and a node for each session the agent
// asks for (the session service keeps the plan; nothing starts until a person presses Open on that node). Every node lists
// its own lines of the project's log (master-nodes.jsx).
//
// A session is opened as the person's own, through the companion (src/companion/master.ts), only from a page on the
// computer Timmy runs on. The agent may read and type into a session only when it was opened with "agents": its tools
// (session_list / session_read / session_send / session_wait) are the session service called as an agent, and its
// session_propose (round R24, slice 2) only asks for one: the plan is a node here, and a person's press on it opens it.
//
// Round R24, slice 3: the board's toolbar is Timmy's own (master-dock.jsx: the dock), in place of tldraw's generic one: Pick,
// Move, Harness, Workflow, Wire, Note, Ask, Tidy and Fit, with Timmy's cursors, drag box and selection frame, all through the
// SDK's own customization API. The dock adds what the `+` command adds, at the place the person clicks.
//
// Round R25 (the operator's order of 2026-12-10, after the first real run on macOS): the page is lean. Its summary is one
// line (the five facts, then the board's saved state, the tldraw licence state in the SDK's own word, Records and
// Receipts); nothing sits under the two panes (the frame draws no footer here, and its records bar only while the records
// are open); the chat takes 32 % by default. The board's fit rule is unchanged: it opens closer because it has the room.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_THEME, DefaultStylePanel, Tldraw, loadSnapshot, react, useEditor, useValue } from 'tldraw';
import { getAssetUrls } from '@tldraw/assets/selfHosted';
import 'tldraw/tldraw.css';
import { createLicenseReadout } from '../../../studio-canvas/src/license-state.js';
import { timmyThemes } from '../../../studio-canvas/src/theme.js';
import { getJson, postJson } from '../api.js';
import { useCatalog } from '../catalog.jsx';
import { Markdown } from '../md.jsx';
import { whereOf } from '../models-parts.jsx';
import { Page, Tool, useRequestsNotOk } from '../shell.jsx';
import { activityOf, getState, goTo, newConversation, projectQuery, say, send, setDock, setLicense, stop, useApp } from '../store.js';
import {
  agentUsed, attach, clearAttached, composeMessage, connectMasterLogStream, detach, forgetRunLog, getMaster, liveAgentState, loadSkill, note, openRequestOf, openSession, parsePlus, planWords,
  readRunLog, refreshMaster, sessionName, sessionWord, splitMessage, toolCalls, useMaster,
} from '../master-store.js';
import { Button, StateWord, clock } from '../ui.jsx';
import { deskQuery, keepDesk } from './canvas.jsx';
import { LiveTurn, Turn } from './chat.jsx';
import { DISPLAY_SHAPE, createDisplayUtil } from './display-node.jsx';
import { OP_SHAPE, addOperationNode, createOpUtil, operations } from './op-node.jsx';
import { DOCK_OPTIONS, DOCK_OVERLAYS, DOCK_OVERRIDES, DOCK_TOOLS, MasterDock, isOwn, watchBoard } from './master-dock.jsx';
import {
  LIVE_SHAPE, MASTER_UTILS, SESSION_SHAPE, TOOL_SHAPE, createLiveSpawnQueue, ensurePlanNode, ensureSessionNode, ensureTagNode, ensureToolNode,
  firstNodes, fitBoard, placeNear, planNodeOf, planNodes, removePlanNode, runOrders, sessionNodeOf, showNode, toolNodeOf,
} from './master-nodes.jsx';
import { BARK, LEAF } from '../master-limbs.js';
import './master.css';

/** The board this page keeps in the project's storage (one of the project's boards, made the first time the page opens). */
export const MASTER_BOARD = 'master-run';
export const MASTER_BOARD_NAME = 'Master run';
const STATE_EVERY_MS = 3000;
/** How often the nodes' log is asked for (the companion answers "same" while the store has not changed). */
const LOG_EVERY_MS = 1200;
const TURN_MAX = 64_000;
const CATALOG_ORDER = ['researched', 'installed', 'configured', 'discovered', 'callable', 'verified'];

// ── tldraw's parts, made once ────────────────────────────────────────────────────────────────────────────────────────────

let current = null;
const license = createLicenseReadout({ react });
const DisplayUtil = createDisplayUtil(() => current);
const OpUtil = createOpUtil(() => current, () => MASTER_BOARD, (editor, id) => { try { editor.select(id); editor.zoomToSelection({ animation: { duration: 160 } }); } catch { /* the node is gone */ } });
const SHAPE_UTILS = [...MASTER_UTILS, DisplayUtil, OpUtil];
const cssVar = (name, fallback) => { try { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback; } catch { return fallback; } };
/**
 * tldraw's style panel only for a drawing an older board holds (a shape made with the generic tools this board no longer
 * offers): a Timmy node and a wire have no style of their own to change.
 */
function StylePanel(props) {
  const editor = useEditor();
  const shown = useValue('timmy master: style panel', () => editor.getSelectedShapes().some((x) => !isOwn(x)), [editor]);
  return shown ? <DefaultStylePanel {...props} /> : null;
}
// (round R24, slice 3) the board's toolbar is Timmy's own dock, and its Fit and 100 % stand in for tldraw's zoom menu; the
// menus of a document app are not on this board
const COMPONENTS = { Toolbar: MasterDock, NavigationPanel: null, StylePanel, PageMenu: null, MainMenu: null, HelpMenu: null, ActionsMenu: null, QuickActions: null, DebugMenu: null, DebugPanel: null, MenuPanel: null, SharePanel: null, TopPanel: null };
let assetUrls = null;
let themes = null;

export { fitBoard, showNode };

/**
 * The board's theme: the app's own (theme.js), with two colours added to the palette of what is drawn, for this board's
 * limbs (round R24, slice 4: a branch is brown, an add is green). They are tldraw theme colours like its own (its Themes
 * guide: a colour entry of the theme is registered as a colour), so a limb is an arrow of tldraw's in that colour. Each is
 * a copy of one of tldraw's colours with its line colour changed; nothing of tldraw's palette is altered.
 */
function boardThemes() {
  const base = timmyThemes(DEFAULT_THEME, cssVar);
  const withLimbs = (colors) => ({ ...colors, 'timmy-bark': { ...colors.orange, solid: BARK }, 'timmy-leaf': { ...colors.green, solid: LEAF } });
  return { ...base, default: { ...base.default, colors: { ...base.default.colors, light: withLimbs(base.default.colors.light), dark: withLimbs(base.default.colors.dark) } } };
}

const Board = memo(function Board({ licenseKey, start, onKept, onEditor }) {
  return (
    <Tldraw
      licenseKey={licenseKey || undefined}
      shapeUtils={SHAPE_UTILS}
      assetUrls={assetUrls || (assetUrls = getAssetUrls({ baseUrl: `${location.origin}/app/dist/assets/` }))}
      themes={themes || (themes = boardThemes())}
      colorScheme="dark"
      overrides={DOCK_OVERRIDES}
      components={COMPONENTS}
      tools={DOCK_TOOLS}
      overlayUtils={DOCK_OVERLAYS}
      options={DOCK_OPTIONS}
      onMount={(editor) => {
        current = editor;
        editor.user.updateUserPreferences({ colorScheme: 'dark' });
        let opened = true;
        if (start && start.ok && start.snapshot) {
          try { loadSnapshot(editor.store, { document: start.snapshot }); } catch (e) {
            opened = false;
            say(`The project’s saved master board could not be opened here (${e instanceof Error ? e.message : String(e)}): this board is not saved, so the saved one is left as it is.`);
          }
        }
        firstNodes(editor);
        fitBoard(editor, false);
        const keeper = start && start.ok && opened ? keepDesk(editor, start, onKept, MASTER_BOARD) : null;
        if (keeper && !start.revision) keeper.now();
        if (start && !start.ok) onKept({ phase: 'failed', words: start.error || 'the companion did not answer.' });
        const stopLicense = license.watch(editor, (r) => setLicense(r));
        const stopDock = watchBoard(editor);
        onEditor(editor);
        return () => { stopDock(); stopLicense(); if (keeper) keeper.stop(); if (current === editor) current = null; onEditor(null); };
      }}
    />
  );
});

/** The project's master board: found among its boards, or made; then its saved document. */
async function openBoard() {
  const q = projectQuery();
  const list = await getJson(`/api/app/boards${q}`);
  if (!list.ok) return { ok: false, error: list.error || 'The companion did not list this project’s boards.' };
  if (!list.boards.some((b) => b.id === MASTER_BOARD)) {
    const made = await postJson(`/api/app/boards${q}`, { name: MASTER_BOARD_NAME });
    if (!made.ok || !made.board || made.board.id !== MASTER_BOARD) return { ok: false, error: made.error || 'The project’s master board could not be made.' };
  }
  return getJson(`/api/app/desk${deskQuery(MASTER_BOARD)}`);
}

// ── the conversation, as a REPL ──────────────────────────────────────────────────────────────────────────────────────────

function YouLine({ t, live = false }) {
  const { attached, message, cut } = useMemo(() => splitMessage(t.text), [t.text]);
  return (
    <li className={`tx-master-line is-you${live ? ' is-live' : ''}`}>
      <span className="tx-master-prompt" aria-hidden="true">›</span>
      <div className="tx-master-line-body">
        {attached.length ? <p className="tx-master-chips">{attached.map((a) => <span key={`${a.kind}:${a.id}`} className={`tx-master-chip is-${a.kind}`} title={a.note}>{a.kind === 'skill' ? '/' : '@'}{a.id}</span>)}</p> : null}
        <p className="tx-master-you-text">{cut ? <span className="ta-muted">(this view shows a long message cut: the turn was sent whole)</span> : message}</p>
      </div>
      {t.at ? <span className="tx-master-when">{clock(t.at)}</span> : null}
    </li>
  );
}

function NoteLine({ n }) {
  return (
    <li className={`tx-master-line is-note is-${n.kind}`}>
      <span className="tx-master-prompt" aria-hidden="true">{n.kind === 'failed' ? '✕' : n.kind === 'ok' ? '+' : '·'}</span>
      <pre className="tx-master-note-text">{n.words}</pre>
      <span className="tx-master-when">{clock(n.at)}</span>
    </li>
  );
}

// ── the composer's palette ───────────────────────────────────────────────────────────────────────────────────────────────

const PAGE_COMMANDS = [
  { id: 'new', title: '/new', about: 'Start a new conversation; the last one stays saved.' },
  { id: 'stop', title: '/stop', about: 'Stop the turn this page runs.' },
  { id: 'model', title: '/model', about: 'Choose the model the next turn uses (Models & accounts).' },
  { id: 'sessions', title: '/sessions', about: 'List this project’s sessions here.' },
  { id: 'logs', title: '/logs', about: 'Open the live log: every step of this project as it happens.' },
  { id: 'fit', title: '/fit', about: 'Fit every node of the board in view.' },
  { id: 'help', title: '/help', about: 'What /, @ and + do.' },
];
const HELP = [
  'Type a message and press Enter: the turn is the project’s real agent turn.',
  '/  attaches one of the project’s skills to the next message, or runs /new /stop /model /sessions /fit.',
  '@  attaches an integration from the catalog to the next message, with its state.',
  '+  adds a node: + <harness> [<endpoint>:<model>] [agents] [sends=<n>] [minutes=<n>] · + shell · + workflow · + -- <program> [words…]',
  'A session is typed into from its node. The agent may use a session only when it was opened with "agents".',
  'The board adds nodes by itself: a tool the agent called, and a session the agent asks for (Open or Dismiss on its node: nothing starts before you open it).',
  'Under the board, its own tools: Pick (V) · Move (H) · Node · Note (N) · Wire (W) · Branch (B) · Add (G) · Harvest (R) · Ask (A) · Trace (T), then Tidy and Fit (⇧1). A node or a note goes where you click next.',
  'Branch forks a note to a hand outside the workflow: a terminal of its own with the note as its task (rig -p, pydantic-deep run, pi -p …; the shell runs it as a command). The Branch menu chooses the hands.',
  'Add sends a note into the workflow as an order: one turn each, in the order added. An order added while a turn runs waits on the board, and the line goes on by itself only after a turn that was answered: after a stop or a failure, Add (G) on the waiting order sends it.',
  'A test: the Branch menu also lists OpenHands and Qwen Code “on a copy of the project”. Branch then makes a TEST node with the Control Room’s plan and starts nothing; Start on the node is your approval. The run works on a copy, on a local model: the project is not changed.',
  'Harvest brings a terminal’s last screen, or a test’s result, back as a note (the shell does not run a harvested note). Trace lights one lineage: what a node grew from and what grew from it.',
  'Ask puts the picked nodes and notes in this line, one line each; nothing is sent until you press Enter.',
  'Every node has its own LOG: its lines of the project’s log. /logs opens all of it.',
].join('\n');

const catalogState = (e) => { let top = null; for (const s of CATALOG_ORDER) if (e.states && e.states[s] && e.states[s].ok === true) top = s; return top || 'named only'; };
const has = (hay, needle) => String(hay || '').toLowerCase().includes(needle);

/** What the palette offers for the draft: { mode, rows, query } or null when the draft asks for none. */
function paletteOf(draft, master, catalog, ops) {
  if (draft.startsWith('/') && !/\s/.test(draft)) {
    const q = draft.slice(1).toLowerCase();
    const skills = (master && Array.isArray(master.skills) ? master.skills : []).filter((s) => has(s.id, q) || has(s.title, q))
      .map((s) => ({ key: `skill:${s.id}`, kind: 'skill', id: s.id, title: `/${s.id}`, about: s.about || s.title, side: s.present ? (s.source ? `from ${s.source}` : s.where) : 'not on this computer', disabled: !s.present }));
    const page = PAGE_COMMANDS.filter((c) => c.id.startsWith(q)).map((c) => ({ key: `page:${c.id}`, kind: 'page', id: c.id, title: c.title, about: c.about, side: 'this page' }));
    return { mode: '/', label: 'Skills', rows: [...skills, ...page], empty: 'No skill in this project by that name. A skill is a folder with a SKILL.md under skills/, .agents/skills/ or .claude/skills/.', start: 0 };
  }
  if (draft.startsWith('+')) {
    const q = draft.slice(1).trim().toLowerCase();
    const word = q.split(/\s+/)[0] || '';
    if (word === 'workflow') {
      const rest = q.slice(8).trim();
      const rows = (ops || []).filter((o) => has(o.label, rest) || has(o.id, rest)).map((o) => ({ key: `op:${o.id}`, kind: 'op', id: o.id, op: o, title: o.label, about: o.what || o.lead || '', side: o.app || 'operation' }));
      return { mode: '+', label: 'Workflow nodes', rows, empty: ops ? 'This companion offers no operation by that name.' : 'Reading the operations…', start: 0 };
    }
    const hs = (master && Array.isArray(master.harnesses) ? master.harnesses : []).filter((h) => !word || h.id.startsWith(word) || has(h.label, word))
      .map((h) => ({ key: `h:${h.id}`, kind: 'harness', id: h.id, title: `+ ${h.id}`, about: h.label, side: h.found ? 'on this computer' : `${h.program} not found on the PATH` }));
    const extra = [
      { key: 'shell', kind: 'fill', id: 'shell', title: '+ shell', about: 'A shell (/bin/sh) in a terminal of its own.', side: 'program' },
      { key: 'workflow', kind: 'fill', id: 'workflow ', title: '+ workflow', about: 'An executable operation node (the Workspace’s own).', side: 'node' },
      { key: 'custom', kind: 'fill', id: '-- ', title: '+ -- <program>', about: 'Any program, given as its words (never a shell line).', side: 'program' },
    ].filter((x) => !word || x.title.slice(2).startsWith(word));
    return { mode: '+', label: 'Add a node', rows: [...hs, ...extra], empty: 'No harness in this build by that name: any program can be given after --.', start: -1 };
  }
  const at = /(?:^|\s)@([A-Za-z0-9._:-]*)$/.exec(draft);
  if (at) {
    const q = at[1].toLowerCase();
    const entries = catalog && catalog.ok && catalog.catalog ? catalog.catalog.entries : null;
    const rows = (entries || []).filter((e) => has(e.name, q) || has(e.id, q)).slice(0, 40)
      .map((e) => ({ key: `int:${e.id}`, kind: 'integration', id: e.id, entry: e, title: `@${e.name}`, about: e.setup || (e.operations[0] ? e.operations[0].how : '') || e.kind, side: `${e.kind} · ${catalogState(e)}` }));
    return { mode: '@', label: 'Integrations', rows, empty: entries ? 'No integration in the catalog by that name.' : 'Reading the catalog…', start: 0, token: at[1] };
  }
  return null;
}

// (round R26: the operator's order of 2026-12-17, "have the agent prompt text box be malleable and draggable – it's way too
// small for any prompts over 2 sentences") the prompt box grows with what is typed, is made taller or shorter by its top edge,
// and can float: dragged anywhere over the page by its bar and resized from its corner. What a person set is kept in this
// browser; a double-click on the edge gives the height back to the box.
const COMPOSER = 'timmy-app:master-composer';
const px = (v) => (Number.isFinite(v) && v > 0 ? Math.round(v) : null);
const readComposer = () => {
  try { const v = JSON.parse(localStorage.getItem(COMPOSER) || 'null') || {}; return { h: px(v.h), float: v.float === true, x: Number.isFinite(v.x) ? Math.round(v.x) : null, y: Number.isFinite(v.y) ? Math.round(v.y) : null, w: px(v.w), fh: px(v.fh) }; }
  catch { return { h: null, float: false, x: null, y: null, w: null, fh: null }; }
};
const keepComposer = (v) => { try { localStorage.setItem(COMPOSER, JSON.stringify(v)); } catch { /* this visit only */ } };
const within = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));
/** The least and the most a typed-in box is given by itself, and by hand. */
const INPUT_MIN = 44;
const autoCap = (floating) => Math.max(140, Math.round(window.innerHeight * (floating ? 0.6 : 0.42)));
const FLOAT_MIN_W = 320;
/** Where a floated box stands, kept on the page: at least its bar and 96px of it stay in reach. */
const floatSpot = (x, y, w) => ({ x: within(x, 96 - w, window.innerWidth - 96), y: within(y, 0, window.innerHeight - 44) });
const floatStart = () => { const w = Math.min(720, window.innerWidth - 48); return { w, fh: null, ...floatSpot(Math.round((window.innerWidth - w) / 2), Math.round(window.innerHeight - 320), w) }; };

/** From a press on a handle: runs `move(event)` for each pointer move until the pointer is let go, then `done()` once. */
function dragWith(press, move, done) {
  // (the handle keeps the pointer, so the drag goes on over the board and outside the window)
  try { press.currentTarget.setPointerCapture(press.pointerId); } catch { /* the window's own listeners follow it */ }
  let over = false;
  const up = () => {
    if (over) return;
    over = true;
    window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
    done();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

function Repl({ editor, inject }) {
  const theme = useApp((s) => s.theme);
  const view = useApp((s) => s.view);
  const turn = useApp((s) => s.turn);
  const master = useMaster((s) => s.state);
  const log = useMaster((s) => s.log);
  const attached = useMaster((s) => s.attached);
  const { answer: catalog } = useCatalog();
  const [ops, setOps] = useState(null);
  const [draft, setDraft] = useState('');
  // the palette's selected row belongs to the draft it was chosen in: a key that changes the draft starts it again
  const [chosen, setChosen] = useState({ key: '', index: 0 });
  const [busy, setBusy] = useState(false);
  const list = useRef(null);
  const input = useRef(null);
  const form = useRef(null);
  const [shape, setShape] = useState(readComposer);
  const [inputWidth, setInputWidth] = useState(0);
  /** A change a person finished (a press, a key, the end of a drag): made, and kept in this browser. */
  const settle = (patch) => setShape((s) => { const n = { ...s, ...patch }; keepComposer(n); return n; });
  const keepShape = () => setShape((s) => { keepComposer(s); return s; });
  const running = turn && ['running', 'stopping'].includes(turn.phase);
  const route = view ? view.route : null;
  const ready = !!(route && route.ready);
  const saved = view && view.conversation && Array.isArray(view.conversation.turns) ? view.conversation.turns : [];
  const palette = useMemo(() => paletteOf(draft, master, catalog, ops), [draft, master, catalog, ops]);
  const paletteKey = palette ? `${palette.mode}\u0000${draft}` : '';
  const sel = palette ? (chosen.key === paletteKey ? Math.min(chosen.index, palette.rows.length - 1) : palette.start) : -1;
  const move = (by) => { if (palette) setChosen({ key: paletteKey, index: Math.max(palette.start, Math.min(palette.rows.length - 1, sel + by)) }); };
  useEffect(() => { if (draft.startsWith('+') && ops === null) operations().then((x) => setOps(Array.isArray(x) ? x : [])); }, [draft, ops]);
  // a line the board put in the composer (the dock's Ask, a note's Ask, "another program…"): shown, focused with the caret at
  // its end, never sent by itself
  useEffect(() => {
    if (!inject || !inject.n) return;
    setDraft(inject.text);
    const el = input.current;
    if (el) { el.focus(); requestAnimationFrame(() => { try { el.setSelectionRange(el.value.length, el.value.length); el.scrollTop = el.scrollHeight; } catch { /* the caret stays */ } }); }
  }, [inject && inject.n]);
  // the box is as tall as what is typed, up to a share of the window; a height set by hand is kept instead
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    const byHand = shape.float ? shape.fh : shape.h;
    if (byHand) { el.style.height = `${byHand}px`; return; }
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, autoCap(shape.float))}px`;
  }, [draft, shape.float, shape.h, shape.fh, shape.w, inputWidth]);
  // (the same words wrap onto more or fewer lines when the pane or the floated box changes width)
  useEffect(() => {
    const el = input.current;
    if (!el || typeof ResizeObserver !== 'function') return undefined;
    const seen = new ResizeObserver(() => setInputWidth(el.clientWidth));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  // a floated box stays on the page when the window changes size
  useEffect(() => {
    if (!shape.float) return undefined;
    const fit = () => setShape((s) => {
      if (!s.float) return s;
      const w = within(s.w || FLOAT_MIN_W, FLOAT_MIN_W, window.innerWidth - 16);
      const at = floatSpot(s.x ?? 24, s.y ?? 24, w);
      return at.x === s.x && at.y === s.y && w === s.w ? s : { ...s, w, ...at };
    });
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [shape.float]);
  const focusInput = () => requestAnimationFrame(() => { const el = input.current; if (el) el.focus(); });
  const tallest = () => { const el = input.current; const pane = el && el.closest('.tx-master-repl'); return pane ? Math.max(140, pane.clientHeight - 170) : 140; };
  const resizeDocked = (e) => {
    const el = input.current;
    if (!el || e.button !== 0) return;
    e.preventDefault();
    const y0 = e.clientY; const h0 = el.offsetHeight; const most = tallest();
    dragWith(e, (ev) => setShape((s) => ({ ...s, h: within(Math.round(h0 + (y0 - ev.clientY)), INPUT_MIN, most) })), keepShape);
  };
  const gripKeys = (e) => {
    const el = input.current;
    if (!el) return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); settle({ h: within(el.offsetHeight + (e.key === 'ArrowUp' ? 24 : -24), INPUT_MIN, tallest()) }); }
    else if (e.key === 'Home' || e.key === 'Escape') { e.preventDefault(); settle({ h: null }); }
  };
  const floatBox = () => { settle({ float: true, ...(shape.w && shape.x !== null && shape.y !== null ? {} : floatStart()) }); focusInput(); };
  const dockBox = () => { settle({ float: false }); focusInput(); };
  const onButton = (e) => !!(e.target && e.target.closest && e.target.closest('button'));
  const moveFloat = (e) => {
    const box = form.current;
    if (!box || e.button !== 0 || onButton(e)) return;
    e.preventDefault();
    const r = box.getBoundingClientRect(); const dx = e.clientX - r.left; const dy = e.clientY - r.top;
    dragWith(e, (ev) => setShape((s) => ({ ...s, ...floatSpot(Math.round(ev.clientX - dx), Math.round(ev.clientY - dy), r.width) })), keepShape);
  };
  const barKeys = (e) => {
    if (e.target !== e.currentTarget) return;
    const by = e.shiftKey ? 96 : 24;
    const d = e.key === 'ArrowLeft' ? [-by, 0] : e.key === 'ArrowRight' ? [by, 0] : e.key === 'ArrowUp' ? [0, -by] : e.key === 'ArrowDown' ? [0, by] : null;
    if (!d) return;
    e.preventDefault();
    settle(floatSpot((shape.x ?? 24) + d[0], (shape.y ?? 24) + d[1], shape.w || FLOAT_MIN_W));
  };
  const resizeFloat = (e) => {
    const el = input.current; const box = form.current;
    if (!el || !box || e.button !== 0) return;
    e.preventDefault();
    const x0 = e.clientX; const y0 = e.clientY; const w0 = box.offsetWidth; const h0 = el.offsetHeight;
    dragWith(e, (ev) => setShape((s) => ({ ...s, w: within(Math.round(w0 + (ev.clientX - x0)), FLOAT_MIN_W, window.innerWidth - 16), fh: within(Math.round(h0 + (ev.clientY - y0)), INPUT_MIN, Math.round(window.innerHeight * 0.8)) })), keepShape);
  };
  // the conversation and this page's own lines, in the order they happened
  const lines = useMemo(() => {
    const merged = [...saved.slice(-60).map((t, i) => ({ at: Date.parse(t.at) || 0, i, t })), ...log.map((n, i) => ({ at: Date.parse(n.at) || 0, i: 1000 + i, n }))];
    return merged.sort((a, b) => a.at - b.at || a.i - b.i);
  }, [saved, log]);
  useEffect(() => { const el = list.current; if (el) el.scrollTop = el.scrollHeight; }, [lines.length, turn && turn.text, turn && turn.tools.length, turn && turn.needsYou]);
  const savedAt = (kind, text) => turn && saved.some((x) => x.kind === kind && (text === undefined || x.text === text) && Date.parse(x.at) >= Date.parse(turn.startedAt) - 5000);
  const messageSaved = !!(turn && savedAt('you', turn.message));
  const live = turn && !(turn.phase === 'done' && messageSaved && savedAt('timmy'));
  // a line this page said while its turn runs (a session the agent asks for, what a press on a node answered) is shown under
  // the message that started the turn, which is listed last until the conversation is saved with it
  const started = live && !messageSaved && turn.startedAt ? Date.parse(turn.startedAt) : NaN;
  const during = Number.isFinite(started) ? lines.filter((x) => x.n && x.at >= started) : [];
  const earlier = during.length ? lines.filter((x) => !during.includes(x)) : lines;

  const plus = async (line) => {
    const p = parsePlus(line);
    if (p.error) { note('failed', p.error); return; }
    if (p.kind === 'workflow') { setDraft(`+ workflow ${p.words}`.trimEnd() + ' '); return; }
    setBusy(true);
    const r = await openSession(openRequestOf(p));
    setBusy(false);
    if (r.ok && editor) {
      const row = (getMaster().state && getMaster().state.sessions.find((s) => s.id === r.id)) || { id: r.id, harness: p.harness || null, program: p.program ? p.program[0].split('/').pop() : null, agents: !!p.agents, state: 'open' };
      const node = ensureSessionNode(editor, row, true);
      if (node) showNode(editor, node.id);
    }
  };
  const pageCommand = async (id) => {
    if (id === 'new') { clearAttached(); await newConversation(); note('note', getState().note || 'A new conversation.'); }
    else if (id === 'stop') { if (running) await stop(); else note('note', 'No turn of this page is running.'); }
    else if (id === 'model') goTo('models');
    else if (id === 'logs') goTo('logs');
    else if (id === 'fit') { if (editor) fitBoard(editor); }
    else if (id === 'help') note('note', HELP);
    else if (id === 'sessions') {
      const s = getMaster().state;
      const rows = s && Array.isArray(s.sessions) ? s.sessions : [];
      note('note', rows.length ? rows.map((x) => `${x.id}  ${x.state.padEnd(6)}  ${x.engine}  ${sessionName(x)}${x.route ? `  ${x.route.endpoint}:${x.route.model}` : ''}  ${x.agents ? 'agents may use it' : 'yours alone'}`).join('\n') : 'No sessions in this project. + <harness> opens one.');
    }
  };
  const pick = async (row) => {
    if (!row || row.disabled) return;
    if (row.kind === 'page') { setDraft(''); await pageCommand(row.id); return; }
    if (row.kind === 'skill') {
      setDraft('');
      const r = await loadSkill(row.id);
      if (!r.ok) { note('failed', r.error || `The skill ${row.id} could not be read.`); return; }
      attach({ kind: 'skill', id: r.id, title: r.title, text: r.text, sha256: r.sha256, truncated: r.truncated });
      if (editor) { const tag = ensureTagNode(editor, { kind: 'skill', id: r.id, title: r.title, note: `${r.where}/SKILL.md · ${r.bytes} bytes${r.truncated ? ', cut for the message' : ''} · sha256 ${r.sha256.slice(0, 12)}` }); if (tag) fitBoard(editor); }
      return;
    }
    if (row.kind === 'integration') {
      const e = row.entry;
      const state = catalogState(e);
      attach({ kind: 'integration', id: e.id, title: e.name, state, how: `${e.name} (${e.kind}; in Timmy’s catalog it is ${state}${e.adapter ? `, routed by ${e.adapter}` : ', with no adapter in this Timmy'})${e.operations[0] ? `: ${e.operations[0].how}` : ''}` });
      if (editor) { const tag = ensureTagNode(editor, { kind: 'integration', id: e.id, title: e.name, note: `${e.kind} · ${state}${e.setup ? ` · ${e.setup}` : ''}` }); if (tag) fitBoard(editor); }
      setDraft((d) => d.replace(/(^|\s)@[A-Za-z0-9._:-]*$/, `$1${e.name} `));
      return;
    }
    if (row.kind === 'op') {
      setDraft('');
      if (!editor) { note('failed', 'The board is not open yet.'); return; }
      const at = placeNear(editor, 380, 420, { x: 0, y: 0 });
      const made = addOperationNode(editor, row.op, at);
      showNode(editor, made);
      note('ok', `Added a workflow node: ${row.op.label}. Connect its inputs and run it from the node.`);
      return;
    }
    if (row.kind === 'harness') { setDraft(`+ ${row.id} `); return; }
    if (row.kind === 'fill') { setDraft(`+ ${row.id}`); }
  };
  const submit = async () => {
    const t = draft.trim();
    if (!t || busy) return;
    if (t.startsWith('+')) { setDraft(''); await plus(t); return; }
    if (t.startsWith('/') && !/\s/.test(t)) {
      const cmd = PAGE_COMMANDS.find((c) => c.id === t.slice(1));
      if (cmd) { setDraft(''); await pageCommand(cmd.id); return; }
      const first = palette && palette.rows.find((r) => !r.disabled);
      if (first) { await pick(first); return; }
      note('failed', `No skill or command ${t}.`);
      return;
    }
    if (running) { note('note', 'A turn is running: /stop stops it, then send.'); return; }
    if (!ready) { note('failed', 'Not sent: no model is chosen for this project. /model opens the chooser.'); return; }
    const whole = composeMessage(t, attached);
    // (POST /api/chat/turn takes a message of at most 64,000 characters)
    if (whole.length > TURN_MAX) { note('failed', `Not sent: with what is attached this message is ${whole.length.toLocaleString('en-US')} characters, and a turn takes ${TURN_MAX.toLocaleString('en-US')}. Remove an attachment (click its chip) or shorten the message.`); return; }
    setDraft('');
    clearAttached();
    await send(whole);
  };
  const onKey = (e) => {
    if (e.nativeEvent.isComposing) return;
    if (palette && palette.rows.length) {
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); return; }
      // Tab completes with the selected row (the first when none is); Enter takes a selected row, else runs the line as typed
      if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); pick(palette.rows[Math.max(0, sel)]); return; }
      if (e.key === 'Enter' && sel >= 0 && palette.rows[sel] && !e.shiftKey) { e.preventDefault(); pick(palette.rows[sel]); return; }
    }
    if (e.key === 'Escape' && palette) { e.preventDefault(); setDraft(''); return; }
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); }
  };
  return (
    <section className="tx-master-repl" aria-label="The agent’s chat" data-ready={ready ? 'yes' : 'no'}>
      <ol className="tx-master-lines" ref={list} aria-label="The conversation">
        {!lines.length && !turn ? (
          <li className="tx-master-line is-hello">
            <span className="tx-master-prompt" aria-hidden="true">T</span>
            <div className="tx-master-line-body">
              <p className="tx-master-hello">{ready ? 'What are we working on?' : 'No model is chosen for this project yet.'}</p>
              {/* (round R26, less on the page) the three signs are said once, in the prompt box under this; and with no model
                  chosen the way on is a button, not a command to remember */}
              {ready ? <p className="tx-master-hello-sub">Every turn is the real agent’s.</p>
                : <p className="tx-master-hello-sub"><button type="button" className="tx-master-go" data-master="choose-model" title="Open Models & accounts to choose where the model runs. Typing /model does the same." onClick={() => goTo('models')}>Choose a model</button></p>}
            </div>
          </li>
        ) : null}
        {earlier.map((x) => (x.n ? <NoteLine key={`n${x.i}`} n={x.n} /> : x.t.kind === 'you' ? <YouLine key={`t${x.i}-${x.t.at}`} t={x.t} /> : <Turn key={`t${x.i}-${x.t.at}`} t={x.t} />))}
        {live && !messageSaved ? <YouLine t={{ text: turn.message }} live /> : null}
        {during.map((x) => <NoteLine key={`n${x.i}`} n={x.n} />)}
        {live ? <LiveTurn turn={turn} theme={theme} saved /> : null}
      </ol>
      <form ref={form} className={`tx-master-composer${shape.float ? ' is-float' : ''}`} data-composer={shape.float ? 'floating' : 'docked'} data-palette={shape.float ? ((shape.y ?? 24) < 380 ? 'below' : 'above') : undefined}
        style={shape.float ? { left: `${shape.x ?? 24}px`, top: `${shape.y ?? 24}px`, width: `${shape.w || FLOAT_MIN_W}px` } : undefined} onSubmit={(e) => { e.preventDefault(); submit(); }}>
        {shape.float ? (
          <div className="tx-master-composer-bar" role="group" tabIndex={0} data-master="prompt-bar" aria-label="The floating prompt box: drag it, or move it with the arrow keys" title="Drag to move the prompt box. Double-click to dock it."
            onPointerDown={moveFloat} onDoubleClick={(e) => { if (!onButton(e)) dockBox(); }} onKeyDown={barKeys}>
            <span className="tx-master-composer-bar-k" aria-hidden="true">⠿</span>
            <span className="tx-master-composer-bar-t">PROMPT</span>
            {shape.fh ? <button type="button" className="tx-master-composer-mini" data-master="prompt-auto" title="Let the box grow with what you type again" onClick={() => settle({ fh: null })}>Auto height</button> : null}
            <button type="button" className="tx-master-composer-mini" data-master="prompt-dock" title="Put the prompt box back under the chat" onClick={dockBox}>Dock</button>
          </div>
        ) : (
          <div className="tx-master-composer-grip" role="separator" aria-orientation="horizontal" tabIndex={0} data-master="prompt-grip" aria-label="Resize the prompt box"
            title={shape.h ? 'Drag to resize the prompt box. Double-click to let it grow with what you type.' : 'Drag up to make the prompt box taller.'}
            onPointerDown={resizeDocked} onDoubleClick={() => settle({ h: null })} onKeyDown={gripKeys} />
        )}
        {palette ? (
          <div className="tx-master-palette" role="listbox" aria-label={palette.label} data-mode={palette.mode}>
            <p className="tx-master-palette-k">{palette.label.toUpperCase()}</p>
            {palette.rows.length ? palette.rows.slice(0, 40).map((r, i) => (
              <button key={r.key} type="button" role="option" aria-selected={i === sel} aria-disabled={r.disabled ? 'true' : undefined} className={`tx-master-option${i === sel ? ' is-on' : ''}${r.disabled ? ' is-off' : ''}`}
                onMouseDown={(e) => e.preventDefault()} onClick={() => { pick(r); if (input.current) input.current.focus(); }} data-option={r.key}>
                <span className="tx-master-option-title">{r.title}</span>
                <span className="tx-master-option-about">{r.about}</span>
                <span className="tx-master-option-side">{r.side}</span>
              </button>
            )) : <p className="tx-master-palette-none">{palette.empty}</p>}
            {palette.mode === '/' ? <p className="tx-master-palette-foot">More skills: run <code>npx skills add &lt;owner/repo&gt;</code> in the project’s folder. That is a download, so Timmy does not run it for you here.</p> : null}
          </div>
        ) : null}
        {attached.length ? (
          <p className="tx-master-chips is-next" aria-label="Attached to the next message">
            {attached.map((a) => <button key={`${a.kind}:${a.id}`} type="button" className={`tx-master-chip is-${a.kind}`} onClick={() => detach(a.kind, a.id)} title="Remove from the next message">{a.kind === 'skill' ? '/' : '@'}{a.kind === 'skill' ? a.id : a.title} ✕</button>)}
          </p>
        ) : null}
        <div className="tx-master-inputrow">
          <span className="tx-master-prompt" aria-hidden="true">›</span>
          <textarea ref={input} className="tx-master-input" rows={3} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKey} spellCheck={false}
            placeholder={'Message Timmy…\n/ skills   @ integrations   + harness'} aria-label="Message Timmy, or a command" disabled={!view} />
        </div>
        <div className="tx-master-composer-row">
          <p className="ta-route" title={route ? route.words : ''}>{!view ? 'Reading the route…' : ready ? route.label
            : <button type="button" className="tx-master-route-go" data-master="choose-model-line" title="Open Models & accounts to choose where the model runs" onClick={() => goTo('models')}>no model chosen · <u>choose one</u></button>}</p>
          {!shape.float ? <button type="button" className="tx-master-composer-mini" data-master="prompt-float" title="Float the prompt box: drag it anywhere on the page and resize it from its corner" onClick={floatBox}>Float</button> : null}
          {running ? <Button kind="primary" onClick={stop} disabled={turn.phase === 'stopping'} className="ta-send" title="Stop the turn this page runs">{turn.phase === 'stopping' ? 'Stopping…' : '■ Stop'}</Button>
            : <Button kind="primary" type="submit" disabled={busy || !draft.trim()} className="ta-send"
              title={!draft.trim() ? 'Type a message first' : draft.trim().startsWith('+') ? 'Add the node to the board. (Enter)' : !ready ? 'No model is chosen yet: /model opens the chooser' : 'Send to Timmy. Shift+Enter adds a line. (Enter)'}>{draft.trim().startsWith('+') ? 'Add' : 'Send'}</Button>}
        </div>
        {shape.float ? <span className="tx-master-composer-corner" data-master="prompt-corner" aria-hidden="true" title="Drag to resize the prompt box" onPointerDown={resizeFloat} /> : null}
      </form>
      {shape.float ? (
        <p className="tx-master-composer-away">
          <span>The prompt box is floating.</span>
          <button type="button" className="tx-master-composer-mini" data-master="prompt-dock-here" title="Put the prompt box back here" onClick={dockBox}>Dock it here</button>
        </p>
      ) : null}
    </section>
  );
}

// ── the page ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

const SPLIT = 'timmy-app:master-split';
/** The chat's share of the two panes, in percent: the one a person dragged it to, else 32 (round R25: the board is the main thing). */
const SPLIT_DEFAULT = 32;
const readSplit = () => { try { const v = Number(localStorage.getItem(SPLIT)); return v >= 24 && v <= 70 ? v : SPLIT_DEFAULT; } catch { return SPLIT_DEFAULT; } };
const LICENCE_WORDS_ID = 'tx-master-licence-words';

export default function MasterPage() {
  const config = useApp((s) => s.config);
  const view = useApp((s) => s.view);
  const turn = useApp((s) => s.turn);
  const noteWords = useApp((s) => s.note);
  const licenseState = useApp((s) => s.license);
  const master = useMaster((s) => s.state);
  const masterError = useMaster((s) => s.error);
  const [editor, setEditor] = useState(null);
  // while Move is the tool, what is on the board does not take the pointer (master.css: .tx-master-board.is-hand): Move moves the board from anywhere
  const hand = useValue('timmy master: the hand', () => (editor ? editor.getCurrentToolId() === 'hand' : false), [editor]);
  const [desk, setDesk] = useState(null);
  const [kept, setKept] = useState(null);
  const [split, setSplit] = useState(readSplit);
  const [licenceOpen, setLicenceOpen] = useState(false);
  const dockOpen = useApp((s) => s.dock);
  const notOk = useRequestsNotOk();
  const licenceChip = useRef(null);
  const recordsChip = useRef(null);
  const dockWas = useRef(dockOpen);
  const inject = useMaster((s) => s.inject);
  const runlog = useMaster((s) => s.runlog);
  const liveEvents = useMaster((s) => s.liveEvents);
  const wrap = useRef(null);
  const dismissed = useRef(new Set());
  /** the nodes the run added that a person took off the board: not put back while the page is open */
  const dismissedTools = useRef(new Set());
  const dismissedLive = useRef(new Set());
  const liveQueueRef = useRef(null);
  const notedPlans = useRef(new Set());
  const project = config && config.project;
  const built = !!(config && config.ok);

  // the project's master state, while the page is shown
  useEffect(() => {
    let stopped = false;
    let timer = 0;
    const loop = async () => {
      if (stopped) return;
      if (document.visibilityState === 'visible') await refreshMaster();
      if (!stopped) timer = setTimeout(loop, STATE_EVERY_MS);
    };
    loop();
    return () => { stopped = true; clearTimeout(timer); };
  }, [project && project.root]);
  // the board's saved document
  useEffect(() => {
    if (!built) return undefined;
    let gone = false;
    setDesk(null);
    openBoard().then((d) => { if (!gone) setDesk(d); });
    return () => { gone = true; };
  }, [built, project && project.root]);
  // the project's log, for the nodes' own panes and for the nodes the run adds: about once a second while the page is shown,
  // plus real-time SSE blackboard stream (/api/master/log/stream) for organic LIVE node spawning
  useEffect(() => {
    let stopped = false;
    let timer = 0;
    forgetRunLog();
    const stream = connectMasterLogStream();
    const loop = async () => {
      if (stopped) return;
      if (document.visibilityState === 'visible') await readRunLog();
      if (!stopped) timer = setTimeout(loop, LOG_EVERY_MS);
    };
    loop();
    return () => { stopped = true; clearTimeout(timer); stream.stop(); };
  }, [project && project.root]);
  // (round R24, slice 4) the orders on the board: the one that is the running turn learns how it ended, and when no turn
  // runs the one that has waited longest is sent as the next turn (pages/master-nodes.jsx: runOrders)
  const routeReady = !!(view && view.route && view.route.ready);
  useEffect(() => { if (editor) runOrders(editor); }, [editor, turn && turn.phase, turn && turn.id, routeReady]);
  // a node the run adds is brought into view only while nobody is working inside the board (typing into a session, drawing)
  const calm = () => { const el = document.activeElement; return !el || !el.closest || !el.closest('.tx-master-board'); };
  // every session that is not closed has a node (one a person removed from the board is not put back while the page is open);
  // its arrow from the agent is solid once the chain holds an agent's own send into it. (This runs before the plans below,
  // so a session opened from a plan takes that plan's place on the board.)
  useEffect(() => {
    if (!editor || !master || !Array.isArray(master.sessions)) return;
    for (const row of master.sessions) {
      const node = sessionNodeOf(editor, row.id);
      const used = agentUsed(runlog, row.id);
      if (node) ensureSessionNode(editor, row, false, used);
      else if (row.state !== 'closed' && !dismissed.current.has(row.id)) ensureSessionNode(editor, row, false, used);
    }
  }, [editor, master, runlog]);
  // round R24 (slice 2): a session the agent asked for is a node while its plan waits, and is taken off when it no longer does
  useEffect(() => {
    if (!editor || !master || !master.operator || !Array.isArray(master.pending)) return;
    const waiting = new Set(master.pending.map((p) => p.plan_hash));
    let gone = false;
    for (const node of planNodes(editor)) if (!waiting.has(node.props.plan)) { removePlanNode(editor, node); gone = true; }
    // (the board was shown whole with the plan on it: without it, it is shown whole again)
    if (gone && calm()) fitBoard(editor);
    for (const p of master.pending) {
      // (a plan's node taken off the board is put back while the plan waits: the ask is answered with Open or Dismiss)
      const had = planNodeOf(editor, p.plan_hash);
      const node = ensurePlanNode(editor, p);
      if (!notedPlans.current.has(p.plan_hash)) {
        notedPlans.current.add(p.plan_hash);
        note('note', `The agent asks for a session: ${planWords(p)}. Nothing has started. Open it from its node on the board, or dismiss it there.`);
        if (node && !had && calm()) showNode(editor, node.id);
      }
    }
  }, [editor, master]);
  // … and each tool the agent called is a node, added when the log first lists a call of it
  useEffect(() => {
    if (!editor || !runlog) return;
    let added = false;
    for (const t of toolCalls(runlog)) {
      if (toolNodeOf(editor, t.name) || dismissedTools.current.has(t.name)) continue;
      if (ensureToolNode(editor, t.name)) added = true;
    }
    if (added && calm()) fitBoard(editor);
  }, [editor, runlog]);
  // … and lightweight LIVE agent nodes spawned organically (100–300ms staggered jitter, polar cluster, cap 50)
  // from blackboard SSE + log events (`agent.start`, `intent.*`, `agent.done`, `agent.error`)
  useEffect(() => {
    if (!editor) return undefined;
    const queue = createLiveSpawnQueue(editor);
    liveQueueRef.current = queue;
    return () => { queue.stop(); if (liveQueueRef.current === queue) liveQueueRef.current = null; };
  }, [editor]);
  useEffect(() => {
    if (!editor || !liveQueueRef.current) return;
    const live = liveAgentState(runlog || [], liveEvents || []);
    if (live.length) liveQueueRef.current.sync(live, dismissedLive.current);
  }, [editor, runlog, liveEvents]);
  // the turn this page runs asked for a session: the plan is read at once (the state is otherwise read every few seconds)
  const proposing = turn && Array.isArray(turn.tools) ? turn.tools.filter((x) => x.name === 'session_propose').map((x) => `${x.call}:${x.status}`).join(',') : '';
  useEffect(() => {
    if (!proposing) return undefined;
    refreshMaster();
    const t = setTimeout(refreshMaster, 700);
    return () => clearTimeout(t);
  }, [proposing]);
  useEffect(() => {
    if (!editor) return undefined;
    return editor.sideEffects.registerAfterDeleteHandler('shape', (shape, source) => {
      if (source !== 'user') return;
      if (shape.type === SESSION_SHAPE && shape.props.session) dismissed.current.add(shape.props.session);
      else if (shape.type === TOOL_SHAPE && shape.props.tool) dismissedTools.current.add(shape.props.tool);
      else if (shape.type === LIVE_SHAPE && (shape.props.runId || shape.props.agentId)) dismissedLive.current.add(shape.props.runId || shape.props.agentId);
    });
  }, [editor]);

  // the records, closed from their own bar: the focus goes back to the summary's Records (their bar is not drawn while closed)
  useEffect(() => {
    if (dockWas.current && !dockOpen && recordsChip.current && (!document.activeElement || document.activeElement === document.body)) recordsChip.current.focus();
    dockWas.current = dockOpen;
  }, [dockOpen]);
  const closeLicence = useCallback(() => { setLicenceOpen(false); if (licenceChip.current) licenceChip.current.focus(); }, []);

  const drag = useCallback((e) => {
    const box = wrap.current ? wrap.current.getBoundingClientRect() : null;
    if (!box) return;
    e.preventDefault();
    const move = (ev) => { const pct = Math.min(70, Math.max(24, ((ev.clientX - box.left) / box.width) * 100)); setSplit(pct); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); setSplit((v) => { try { localStorage.setItem(SPLIT, String(Math.round(v))); } catch { /* this visit only */ } return v; }); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }, []);

  const sessions = master && Array.isArray(master.sessions) ? master.sessions : [];
  const open = sessions.filter((s) => s.state === 'open');
  const shared = open.filter((s) => s.agents).length;
  const tmux = master && Array.isArray(master.engines) ? master.engines.find((e) => e.id === 'tmux') : null;
  const choice = view && view.choice;
  // the board's saved state: the words, and whether they need a look (a board that did not open or did not save)
  const keptBad = kept ? !['saved', 'saving', 'pending'].includes(kept.phase) : !!(desk && !desk.ok);
  const keptWords = kept ? (kept.phase === 'saved' ? `board saved · revision ${kept.revision}` : kept.phase === 'saving' || kept.phase === 'pending' ? 'saving the board…' : `board not saved: ${kept.words || kept.phase}`) : desk && !desk.ok ? `board not opened: ${desk.error}` : '';
  // tldraw's own verdict, in words; and, while it is not "licensed", whether Timmy had a key to hand it at all (round R24,
  // slice 3: the page never shows the key, only whether one reached it, so a person can tell a missing key from a refused one)
  const unlicensed = !!licenseState && /^(unlicensed|expired)/.test(String(licenseState.state || ''));
  const keyWords = !unlicensed ? '' : config && config.licenseKey ? 'a tldraw key was given to Timmy, and the SDK does not accept it here' : 'no tldraw key was given to Timmy (TLDRAW_LICENSE_KEY is not set where it was started)';
  const licenseWords = licenseState && licenseState.words ? `${keyWords ? `${keyWords} · ` : ''}tldraw: ${licenseState.words}` : '';
  // (round R25) the state that changes what a person sees (the SDK's watermark, an expired licence) is the one that asks for a look
  const licenceNeedsLook = !!licenseState && (licenseState.watermark || licenseState.state === 'expired');
  return (
    <Page id="master" fill head={false} note={noteWords}
      band={[
        ['PROJECT', project ? <span title={project.display || project.name}>{project.name}</span> : <span className="ta-muted">no project named</span>],
        ['MODEL', !view ? <span className="ta-muted">Reading…</span> : choice && choice.chosen ? <>{choice.model} <span className="ta-muted">· {whereOf(view.route)}</span></> : <span className="ta-muted">none chosen</span>],
        ['AGENT', <StateWord key="a" word={activityOf(turn)} />],
        ['SESSIONS', master ? <>{open.length} open{shared ? <span className="ta-muted"> · {shared} the agent may use</span> : null}</> : <span className="ta-muted">{masterError || 'Reading…'}</span>],
        ['ENGINE', tmux ? (tmux.available ? <>tmux <span className="ta-muted">{String(tmux.version || '').replace(/^tmux\s*/, '')}</span></> : <span className="tx-master-alert">tmux not found</span>) : <span className="ta-muted">—</span>],
      ]}
      bandEnd={<>
        {/* (round R25) what stood in a tools row under the panes: the board's saved state, the licence state, the records, the receipts */}
        <span className="tx-master-kept">
          {keptWords ? <span className={`tx-master-saved${keptBad ? ' is-alert' : ''}`} role={keptBad ? 'status' : undefined} title={keptWords}>{keptWords}</span> : null}
          {/* tldraw's state in the SDK's own word, always whole; the whole sentence, and whether Timmy had a key to give, one press away */}
          {licenseState ? (
            <button type="button" ref={licenceChip} className={`tx-master-sumbtn tx-master-licence${licenceNeedsLook ? ' is-attention' : ''}`} data-master="licence" aria-expanded={licenceOpen} aria-controls={LICENCE_WORDS_ID}
              title={licenseWords} onClick={() => setLicenceOpen((v) => !v)} onKeyDown={(e) => { if (e.key === 'Escape' && licenceOpen) { e.preventDefault(); closeLicence(); } }}>tldraw: {licenseState.state}</button>
          ) : null}
        </span>
        <button type="button" ref={recordsChip} className="tx-master-sumbtn" data-master="records" aria-expanded={dockOpen} title="This page’s own requests to the companion on this computer" onClick={() => setDock(!dockOpen)}>
          Records{notOk ? <span className="tx-master-sumbtn-bad"> · {notOk} request{notOk === 1 ? '' : 's'} not ok</span> : null}
        </button>
        <Tool glyph="☰" label="Receipts" about="Open Runs & receipts for this project" onClick={() => goTo('runs')} />
      </>}>
      {licenceOpen && licenseState ? (
        <p className="tx-master-sumwords" id={LICENCE_WORDS_ID} role="status" onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); closeLicence(); } }}>
          <span>{licenseWords}</span>
          <button type="button" className="tx-master-sumbtn" onClick={closeLicence}>Close</button>
        </p>
      ) : null}
      <div className="tx-master-split" ref={wrap} style={{ gridTemplateColumns: `minmax(320px, ${split}%) 10px minmax(0, 1fr)` }}>
        <Repl editor={editor} inject={inject} />
        <div className="tx-master-divider" role="separator" aria-orientation="vertical" aria-label="Resize the two panes" title="Drag to resize the chat and the board" onPointerDown={drag} />
        <section className={`tx-master-board${hand ? ' is-hand' : ''}`} aria-label="The run, as nodes" data-board={MASTER_BOARD}>
          {desk ? <Board key={`${project ? project.root : ''}`} licenseKey={config.licenseKey} start={desk} onKept={setKept} onEditor={setEditor} /> : <p className="ta-pad ta-muted">Opening the board…</p>}
        </section>
      </div>
    </Page>
  );
}

export { DISPLAY_SHAPE, OP_SHAPE };
