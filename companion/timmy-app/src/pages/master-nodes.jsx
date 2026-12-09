// Round R23 (the operator's order of 2026-12-09, the dual master screen): the nodes of the Master page's run canvas, on the
// licensed tldraw SDK. Each node is a VIEW of something Timmy already keeps, never a copy that could drift from it:
//
//   timmy-agent    the project's chat agent: its route (model and where it answers), the turn this page runs and its tool
//                  calls, from the Chat's own state (store.js); its native Rive console fed by the turn's own events
//   timmy-session  one session (src/session, round R22): the program in it, its engine and model route, whether agents may
//                  use it, and its terminal: the screen as the companion reads it (GET /api/master/sessions/<id>/screen),
//                  a line to type into it, Interrupt and Close. Its word is what was observed of the screen, never a status
//   timmy-log      the session receipts on the project's runs chain: what was opened, typed (a size and a hash, never the
//                  text), refused and closed, by a person or an agent
//   timmy-tag      a skill or an integration attached to a message from the composer (`/`, `@`)
//
// An arrow from the agent to a session says agents may use that session; nothing here draws an arrow for a call that was
// not observed. A person's own arrows, notes and drawings stay drawings. The board is saved in the project's own storage
// (the companion's /api/app/desk, at a revision), like the Workspace's boards.
import { useEffect, useRef, useState } from 'react';
import { BaseBoxShapeUtil, HTMLContainer, T, createShapeId, resizeBox } from 'tldraw';
import { keepOut } from '../menu.jsx';
import { activityOf, useApp } from '../store.js';
import {
  agentRoom, closeSession, interruptSession, pressKeys, readScreen, sendTo, sessionName, sessionOf, sessionState, sessionWord, useMaster,
} from '../master-store.js';
import { ConsoleFace } from '../rive.jsx';
import { StateWord, clock } from '../ui.jsx';
import { whereOf } from '../models-parts.jsx';

export const AGENT_SHAPE = 'timmy-agent';
export const SESSION_SHAPE = 'timmy-session';
export const LOG_SHAPE = 'timmy-log';
export const TAG_SHAPE = 'timmy-tag';
/** The meta every arrow this page makes carries, so it is told apart from an arrow a person drew. */
export const MASTER_EDGE = 'timmy-master';

const stopAll = { ...keepOut, onKeyDown: (e) => e.stopPropagation() };
const R = () => (typeof window !== 'undefined' ? window.TimmyRive : null);
const SCREEN_EVERY_MS = 1200;

// ── the session's face: the native AgentConsole bound to this session alone, fed what was observed of it ────────────────────

function SessionFace({ id, face, word, live, theme }) {
  const ref = useRef(null);
  const handle = useRef(null);
  useEffect(() => {
    const rive = R();
    const host = ref.current;
    if (!rive || !host) return undefined;
    host.replaceChildren();
    const h = rive.mountConsole(host, { name: `session:${id}`, binds: [`job:${id}`], size: 'card', place: 'app', heading: null, word: face, words: 'spoken', theme, label: `Session ${id}` });
    handle.current = h;
    return () => { handle.current = null; try { h.unmount(); } catch { /* gone */ } };
  }, [id, theme]);
  useEffect(() => {
    const rive = R();
    if (rive && rive.fromJob && handle.current) try { rive.fromJob(handle.current, face, `GET /api/master/sessions/${id}/screen (${word})`, !live); } catch { /* the face keeps its word */ }
  }, [id, face, word, live]);
  return <div ref={ref} className="ta-face ta-face-console tx-master-face" data-face="session" data-session={id} data-word={face} />;
}

// ── a session: its terminal ───────────────────────────────────────────────────────────────────────────────────────────────

function SessionNode({ shape }) {
  const id = shape.props.session;
  const theme = useApp((s) => s.theme);
  const row = useMaster((s) => (s.state && Array.isArray(s.state.sessions) ? s.state.sessions.find((x) => x.id === id) || null : null));
  const screen = useMaster((s) => s.screens[id] || null);
  const here = useMaster((s) => !!(s.state && s.state.here));
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState('');
  const [, tick] = useState(0);
  const term = useRef(null);
  const pinned = useRef(true);
  const listed = useMaster((s) => !!s.state);
  const st = sessionState(row, screen);
  const open = st === 'open';
  // the screen is read while the session is open and this page is shown, and once when it has ended (its last screen stays
  // readable until it is closed). A closed or lost session has no terminal left, and one this project does not list is not
  // asked for: neither is read.
  useEffect(() => {
    if (!id || !listed) return undefined;
    let stopped = false;
    let timer = 0;
    const loop = async () => {
      if (stopped) return;
      const now = sessionOf(id);
      if (!now || now.state === 'closed' || now.state === 'lost') return;
      if (document.visibilityState === 'visible') await readScreen(id);
      const after = sessionOf(id);
      if (!stopped && after && after.state === 'open') timer = setTimeout(loop, SCREEN_EVERY_MS);
    };
    loop();
    return () => { stopped = true; clearTimeout(timer); };
  }, [id, listed, st]);
  // "quiet 12 s" counts on between reads
  useEffect(() => { if (!open) return undefined; const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, [open]);
  const text = screen && typeof screen.screen === 'string' ? screen.screen.replace(/\s+$/, '') : '';
  useEffect(() => { const el = term.current; if (el && pinned.current) el.scrollTop = el.scrollHeight; }, [text]);
  const w = sessionWord(row, screen);
  const name = shape.props.title || sessionName(row);
  const route = row && row.route ? `${row.route.endpoint}:${row.route.model}` : null;
  const kind = row && row.harness ? 'HARNESS' : 'PROGRAM';
  const refusal = screen && screen.ok === false && !st ? (screen.words || screen.error || 'The companion did not answer this session’s screen.')
    : listed && !row ? 'This project does not list this session (it was closed more than a day ago, or it is another project’s). The node can be removed.' : '';
  const empty = !screen ? (st === 'closed' || st === 'lost' ? 'Its terminal is gone, and this page read no screen of it.' : 'Reading the screen…') : '(an empty screen)';
  const type = async (e) => {
    e.preventDefault();
    if (!open || busy) return;
    const t = draft;
    setDraft('');
    setBusy('send');
    await sendTo(id, t, true);
    setBusy('');
  };
  const run = (what, fn) => async () => { if (busy) return; setBusy(what); await fn(); setBusy(''); };
  return (
    <div className="ta-node tx-master-node tx-master-session" data-session={id} data-state={st || 'unknown'} data-word={w.word}>
      <div className="ta-node-head">
        <span className="ta-node-kind">{kind}</span>
        <span className="ta-node-title" title={id}>{name}</span>
        <span className={`tx-master-dot${w.live ? ' is-live' : ''}${w.face === 'failed' ? ' is-failed' : ''}`} aria-hidden="true" />
        <span className="ta-node-status" role="status">{w.word}</span>
      </div>
      <div className="tx-master-facts">
        <SessionFace id={id} face={w.face} word={w.word} live={w.live} theme={theme} />
        <dl>
          <div><dt>session</dt><dd><code>{id}</code></dd></div>
          <div><dt>engine</dt><dd>{row ? row.engine : '—'}</dd></div>
          <div><dt>model route</dt><dd>{route || <span className="ta-muted">none: the program’s own model settings</span>}</dd></div>
          <div><dt>agents</dt><dd>{row ? (row.agents ? `may use it · ${agentRoom(row)}` : 'may not use it (yours alone)') : '—'}</dd></div>
        </dl>
      </div>
      <pre ref={term} className="tx-master-term" {...stopAll} tabIndex={0} aria-label={`The screen of ${name}`}
        onScroll={(e) => { const el = e.currentTarget; pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24; }}>
        {refusal ? <span className="tx-master-term-note">{refusal}</span> : text || <span className="tx-master-term-note">{empty}</span>}
      </pre>
      {open ? (
        <form className="tx-master-type" onSubmit={type} {...stopAll}>
          <span className="tx-master-prompt" aria-hidden="true">›</span>
          <input className="tx-master-type-input" value={draft} onChange={(e) => setDraft(e.target.value)} disabled={!here || busy === 'send'} spellCheck={false} autoCapitalize="off" autoCorrect="off"
            placeholder={here ? `Type into ${name}, Enter sends` : 'Typed only from a page on the computer Timmy runs on'} aria-label={`Type into ${name}`} />
        </form>
      ) : null}
      <div className="tx-master-foot" {...stopAll}>
        {open ? <button type="button" className="tx-master-btn" onClick={run('enter', () => pressKeys(id, ['Enter']))} disabled={!here || !!busy} title="Press Enter in the session">⏎ Enter</button> : null}
        {open ? <button type="button" className="tx-master-btn" onClick={run('interrupt', () => interruptSession(id))} disabled={!here || !!busy} title="Send an interrupt (Ctrl-C) to the program">■ Interrupt</button> : null}
        {st && st !== 'closed' ? <button type="button" className="tx-master-btn is-close" onClick={run('close', () => closeSession(id))} disabled={!here || !!busy} title="End the session and its terminal">Close</button> : null}
        <span className="tx-master-foot-note">{row && row.receipts && row.receipts.open ? <>opened · receipt <code>{row.receipts.open}</code></> : null}{row && row.receipts && row.receipts.close ? <> · closed · <code>{row.receipts.close}</code></> : null}</span>
      </div>
    </div>
  );
}

// ── the agent: the chat's own route and turn ──────────────────────────────────────────────────────────────────────────────

function AgentNode() {
  const theme = useApp((s) => s.theme);
  const view = useApp((s) => s.view);
  const turn = useApp((s) => s.turn);
  const route = view ? view.route : null;
  const ready = !!(route && route.ready);
  const choice = view && view.choice ? view.choice : null;
  const shared = useMaster((s) => (s.state && Array.isArray(s.state.sessions) ? s.state.sessions.filter((x) => x.agents && x.state === 'open').length : 0));
  const word = activityOf(turn);
  const tools = turn && Array.isArray(turn.tools) ? turn.tools : [];
  return (
    <div className="ta-node tx-master-node tx-master-agent" data-activity={word}>
      <div className="ta-node-head">
        <span className="ta-node-kind">AGENT</span>
        <span className="ta-node-title">Timmy</span>
        <span className="ta-node-status" role="status"><StateWord word={word} /></span>
      </div>
      <div className="tx-master-agent-face"><ConsoleFace size="card" theme={theme} /></div>
      <dl className="tx-master-agent-facts">
        <div><dt>model</dt><dd>{!view ? 'reading…' : ready && choice && choice.chosen ? choice.model : <span className="ta-muted">none chosen: /model</span>}</dd></div>
        <div><dt>answers from</dt><dd>{ready ? whereOf(route) : '—'}</dd></div>
        <div><dt>turn</dt><dd>{turn && turn.id ? <code>{turn.id}</code> : <span className="ta-muted">none running on this page</span>}</dd></div>
        <div><dt>open to it</dt><dd>{shared} {shared === 1 ? 'session' : 'sessions'}</dd></div>
      </dl>
      {tools.length ? (
        <ul className="tx-master-agent-tools" aria-label="This turn’s tool calls">
          {tools.slice(-8).map((x) => <li key={x.call} data-status={x.status}><StateWord word={x.status} /> <code>{x.name}</code></li>)}
        </ul>
      ) : <p className="tx-master-agent-none">{turn && turn.phase === 'running' ? 'No tool asked for yet in this turn.' : 'The turn’s tool calls show here as the model asks for them.'}</p>}
      {turn && turn.done && turn.done.receipt ? <p className="tx-master-agent-receipt">last turn · {turn.done.status} · receipt <code>{String(turn.done.receipt).slice(0, 15)}</code></p> : null}
    </div>
  );
}

// ── the log: the session receipts ─────────────────────────────────────────────────────────────────────────────────────────

function LogNode() {
  const rows = useMaster((s) => (s.state && Array.isArray(s.state.receipts) ? s.state.receipts : null));
  const at = useMaster((s) => s.stateAt);
  const list = useRef(null);
  useEffect(() => { const el = list.current; if (el) el.scrollTop = el.scrollHeight; }, [rows && rows.length]);
  return (
    <div className="ta-node tx-master-node tx-master-log">
      <div className="ta-node-head">
        <span className="ta-node-kind">LOG</span>
        <span className="ta-node-title">Session receipts</span>
        <span className="ta-node-status">{at ? `read ${clock(at)}` : 'reading…'}</span>
      </div>
      <ol ref={list} className="tx-master-log-rows" {...stopAll} tabIndex={0} aria-label="Session receipts, oldest first">
        {rows && rows.length ? rows.map((r, i) => (
          <li key={`${r.id}-${i}`} data-status={r.status}>
            <span className="tx-master-log-when">{clock(r.ts)}</span>
            <span className={`tx-master-log-status is-${r.status}`}>{r.status === 'ok' ? 'done' : r.status === 'denied' ? 'refused' : r.status}</span>
            <span className="tx-master-log-what">{r.event}{r.session ? <> · <code>{r.session}</code></> : null} · by {r.by === 'agent' ? 'an agent' : 'a person'}</span>
            <code className="tx-master-log-id">{r.id}</code>
          </li>
        )) : <li className="tx-master-log-none">{rows ? 'No session receipt in this project yet. Each open, send and close seals one.' : 'Reading the project’s receipts…'}</li>}
      </ol>
      <p className="tx-master-log-foot">A send’s receipt holds its size and hash, never the text.</p>
    </div>
  );
}

// ── a skill or an integration attached from the composer ──────────────────────────────────────────────────────────────────

function TagNode({ shape }) {
  const p = shape.props;
  return (
    <div className={`ta-node tx-master-node tx-master-tag is-${p.kind}`} data-tag={p.kind} data-id={p.ref}>
      <div className="ta-node-head">
        <span className="ta-node-kind">{p.kind === 'skill' ? 'SKILL' : 'INTEGRATION'}</span>
        <span className="ta-node-title">{p.title}</span>
      </div>
      <p className="tx-master-tag-note">{p.note}</p>
    </div>
  );
}

// ── the shape utils ───────────────────────────────────────────────────────────────────────────────────────────────────────

const boxUtil = (type, props, defaults, min, Component, radius = 14) => class extends BaseBoxShapeUtil {
  static type = type;
  static props = { w: T.number, h: T.number, ...props };
  getDefaultProps() { return { ...defaults }; }
  hideRotateHandle() { return true; }
  canEdit() { return false; }
  canBind() { return true; }
  onResize(shape, info) { const n = resizeBox(shape, info); return { ...n, props: { ...n.props, w: Math.max(min.w, n.props.w), h: Math.max(min.h, n.props.h) } }; }
  getText(shape) { return shape.props.title || type; }
  component(shape) { return <HTMLContainer className="ta-node-shape" style={{ width: shape.props.w, height: shape.props.h, pointerEvents: 'all' }}><Component shape={shape} /></HTMLContainer>; }
  getIndicatorPath(shape) { const path = new Path2D(); path.roundRect(0, 0, shape.props.w, shape.props.h, radius); return path; }
};

export const SESSION_SIZE = Object.freeze({ w: 520, h: 420 });
export const AGENT_SIZE = Object.freeze({ w: 340, h: 420 });
export const LOG_SIZE = Object.freeze({ w: 520, h: 220 });
export const TAG_SIZE = Object.freeze({ w: 300, h: 96 });

export const SessionUtil = boxUtil(SESSION_SHAPE, { session: T.string, title: T.string }, { ...SESSION_SIZE, session: '', title: '' }, { w: 360, h: 280 }, SessionNode);
export const AgentUtil = boxUtil(AGENT_SHAPE, { title: T.string }, { ...AGENT_SIZE, title: 'Timmy' }, { w: 280, h: 300 }, AgentNode);
export const LogUtil = boxUtil(LOG_SHAPE, { title: T.string }, { ...LOG_SIZE, title: 'Session receipts' }, { w: 320, h: 160 }, LogNode);
export const TagUtil = boxUtil(TAG_SHAPE, { kind: T.string, ref: T.string, title: T.string, note: T.string }, { ...TAG_SIZE, kind: 'skill', ref: '', title: '', note: '' }, { w: 200, h: 72 }, TagNode, 12);
export const MASTER_UTILS = [SessionUtil, AgentUtil, LogUtil, TagUtil];

// ── the graph: what the page itself puts on the board (a person's presses and the composer's commands go through these) ─────

const GAP = 40;
const overlaps = (a, b) => a.x < b.x + b.w + GAP / 2 && a.x + a.w + GAP / 2 > b.x && a.y < b.y + b.h + GAP / 2 && a.y + a.h + GAP / 2 > b.y;

/** A free place for a w × h node: the first spot of a column-first grid, right of `from`, not under another shape. */
export function placeNear(editor, w, h, from = { x: 0, y: 0 }, rows = 8) {
  const taken = editor.getCurrentPageShapes().filter((s) => s.type !== 'arrow').map((s) => editor.getShapePageBounds(s.id)).filter(Boolean);
  for (let col = 0; col < 12; col++) {
    for (let rowAt = 0; rowAt < rows; rowAt++) {
      const spot = { x: from.x + col * (w + GAP), y: from.y + rowAt * (h + GAP), w, h };
      if (!taken.some((t) => overlaps(spot, t))) return { x: spot.x, y: spot.y };
    }
  }
  return { x: from.x, y: from.y };
}

const shapesOf = (editor, type) => editor.getCurrentPageShapes().filter((s) => s.type === type);
export const agentNodeOf = (editor) => shapesOf(editor, AGENT_SHAPE)[0] || null;
export const sessionNodeOf = (editor, id) => shapesOf(editor, SESSION_SHAPE).find((s) => s.props.session === id) || null;

/** The page's own arrow between two nodes (dashed: allowed, not observed), bound at both ends; one per pair and kind. */
export function link(editor, from, to, kind, color = 'light-green') {
  const have = editor.getCurrentPageShapes().find((s) => s.type === 'arrow' && s.meta && s.meta.edge === MASTER_EDGE && s.meta.from === from && s.meta.to === to && s.meta.kind === kind);
  if (have) return have.id;
  const a = editor.getShapePageBounds(from);
  const b = editor.getShapePageBounds(to);
  if (!a || !b) return null;
  const id = createShapeId();
  const start = { x: a.x + a.w, y: a.y + a.h / 2 };
  const end = { x: b.x, y: b.y + b.h / 2 };
  editor.createShape({ id, type: 'arrow', x: start.x, y: start.y, meta: { edge: MASTER_EDGE, from, to, kind }, props: { start: { x: 0, y: 0 }, end: { x: end.x - start.x, y: end.y - start.y }, dash: 'dashed', size: 's', color } });
  const at = (terminal, toId) => ({ type: 'arrow', fromId: id, toId, props: { terminal, normalizedAnchor: { x: 0.5, y: 0.5 }, isExact: false, isPrecise: false } });
  editor.createBindings([at('start', from), at('end', to)]);
  return id;
}
/** The page's own arrow of a pair and kind, removed (a session no longer open to agents). */
export function unlink(editor, from, to, kind) {
  for (const s of editor.getCurrentPageShapes()) if (s.type === 'arrow' && s.meta && s.meta.edge === MASTER_EDGE && s.meta.from === from && s.meta.to === to && s.meta.kind === kind) editor.deleteShape(s.id);
}

/** The board's first nodes when it has none: the agent, and the log under it. */
export function firstNodes(editor) {
  editor.run(() => {
    if (!agentNodeOf(editor)) editor.createShape({ id: createShapeId(), type: AGENT_SHAPE, x: 0, y: 0, props: { ...AGENT_SIZE, title: 'Timmy' } });
    if (!shapesOf(editor, LOG_SHAPE).length) editor.createShape({ id: createShapeId(), type: LOG_SHAPE, x: 0, y: AGENT_SIZE.h + GAP, props: { w: AGENT_SIZE.w, h: LOG_SIZE.h, title: 'Session receipts' } });
  }, { history: 'ignore' });
}

/** A session's node, made when the board has none for it (right of the agent); the arrow from the agent follows `agents`. */
export function ensureSessionNode(editor, row, select = false) {
  let node = sessionNodeOf(editor, row.id);
  editor.run(() => {
    if (!node) {
      const agent = agentNodeOf(editor);
      const origin = agent ? editor.getShapePageBounds(agent.id) : null;
      const at = placeNear(editor, SESSION_SIZE.w, SESSION_SIZE.h, origin ? { x: origin.x + origin.w + GAP * 2, y: origin.y } : { x: AGENT_SIZE.w + GAP * 2, y: 0 }, 2);
      const id = createShapeId();
      editor.createShape({ id, type: SESSION_SHAPE, x: at.x, y: at.y, props: { ...SESSION_SIZE, session: row.id, title: sessionName(row) } });
      node = editor.getShape(id);
    }
    const agent = agentNodeOf(editor);
    if (agent && node) { if (row.agents) link(editor, agent.id, node.id, 'may-use'); else unlink(editor, agent.id, node.id, 'may-use'); }
    if (select && node) editor.select(node.id);
  }, { history: 'ignore' });
  return node;
}

/** A skill or an integration attached from the composer: its tag node (one per kind and id), linked to the agent. */
export function ensureTagNode(editor, tag) {
  let node = shapesOf(editor, TAG_SHAPE).find((s) => s.props.kind === tag.kind && s.props.ref === tag.id) || null;
  editor.run(() => {
    const props = { kind: tag.kind, ref: tag.id, title: String(tag.title || tag.id).slice(0, 80), note: String(tag.note || '').slice(0, 200) };
    if (node) editor.updateShape({ id: node.id, type: TAG_SHAPE, props });
    else {
      const agent = agentNodeOf(editor);
      const origin = agent ? editor.getShapePageBounds(agent.id) : { x: 0, y: 0, w: AGENT_SIZE.w, h: AGENT_SIZE.h };
      const at = placeNear(editor, TAG_SIZE.w, TAG_SIZE.h, { x: origin.x - TAG_SIZE.w - GAP * 2, y: origin.y });
      const id = createShapeId();
      editor.createShape({ id, type: TAG_SHAPE, x: at.x, y: at.y, props: { ...TAG_SIZE, ...props } });
      node = editor.getShape(id);
    }
    const agent = agentNodeOf(editor);
    if (agent && node) link(editor, node.id, agent.id, 'attached', tag.kind === 'skill' ? 'yellow' : 'light-blue');
  }, { history: 'ignore' });
  return node;
}
