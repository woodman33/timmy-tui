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
// Round R24, slice 2 (the operator's order of 2026-12-09, 15:15: "autonodes that pop up as you chat … the nodes will have a
// visual log pane"): every node lists its OWN lines of the project's log (the Logs page's reading, GET /api/master/log: a row
// says in its record which turn, tool or session it is about), and the run adds two kinds of node by itself:
//
//   timmy-tool     a tool the agent called (a plugin through MCP, or one of Timmy's own tools): added when the log first
//                  lists a call of it, with its calls and how each ended
//   timmy-plan     a harness session the agent ASKED for (its session_propose, or timmy_session_plan on Timmy's MCP): the
//                  service's own plan lines, the asker's words beside them, and two buttons. Open is the person's own act
//                  (POST /api/master/plans/<hash>/open) on the native Rive ActionButton; Dismiss answers the agent no.
//                  Nothing starts until a person presses Open: the agent has no way to open one.
//
// A dashed arrow says "may": agents may use that session, the agent asked for that plan. A solid arrow says a call was
// OBSERVED: the log lists the agent's call of that tool, or the chain holds an agent's send into that session. A dotted grey
// arrow is a person's own wire (the dock's Wire, slice 3): it says the person relates the two nodes, and it starts nothing
// and opens nothing to anyone. A drawing an older board holds stays a drawing. The board is saved in the project's own
// storage (the companion's /api/app/desk, at a revision), like the Workspace's boards.
//
// Round R24, slice 3 (the board's own toolbar, pages/master-dock.jsx):
//
//   timmy-note     a person's note on the board: its text is the person's own and stays on the board; the agent is sent it
//                  only when the person puts it in a message (Ask, on the note or in the dock)
//
// Round R24, slice 4 (the operator's order of 2026-12-09: "green add, brown branch … focus on real nodes … wire it all"):
// a note does work (master-limbs.js has the rules; this file has the board's side of them).
//
//   Branch (brown)  the note is forked to a hand outside the main workflow: a session of the person's own, started with the
//                   note as its one task (the harness's one-task form) or opened and typed into; its node stands beside
//                   the note, joined by a brown limb
//   Add (green)     the note is an order added to the main workflow: sent to the agent as a turn, in the order added; an
//                   order added while a turn runs waits on the board and goes in when that turn was answered (after any
//                   other end the line stands still until a person adds again)
//   Harvest         a terminal's last screen comes back as a note, joined to the terminal, ready to be added
//
// A note's state (an order's, a harvest's origin) is kept in the shape's `meta`, so a board saved before this round opens
// as it was. Nothing here is started by a model's words: each of these is the person's own press.
import { useEffect, useMemo, useRef, useState } from 'react';
import { BaseBoxShapeUtil, HTMLContainer, T, atom, createShapeId, resizeBox, useEditor, useValue } from 'tldraw';
import { keepOut } from '../menu.jsx';
import { activityOf, getState, goTo, send as sendTurn, useApp } from '../store.js';
import { NOTE_MAX, NOTE_SHAPE, NOTE_SIZE, askText } from '../master-dock.js';
import {
  TEST_LIMIT_MIN, TEST_SHAPE, TEST_SIZE, fileRows, filesOf, filesWords, harnessOfHand, isTestHand, permissionWords, testBranchWord, testDot, testEnded, testHandsOf, testHarvestText, testLive, testModel, testRequest,
  testStateOf, testWords,
} from '../master-tests.js';
import { LIMB, branchRequest, briefOf, chosenHands, handsOf, harvestText, nextOrder, orderPlace, orderWords, limbSides, isOrder, lineGoesOn, lineStopWords, orderEndOf } from '../master-limbs.js';
import {
  LIVE_NODES_MAX, agentLines, agentRoom, callWord, closeSession, dismissPlan, fillComposer, getMaster, interruptSession, liveStatusWord, note, openPlan, openSession, organicClusterPlace, pressKeys, proposeTest, readControl, readScreen,
  readTest, receiptWords, recoverTest, sendTo, sessionLines, sessionName, sessionOf, sessionState, sessionWord, spawnJitterMs, startTest, stopTest, testOf, toolCalls, toolKind, useMaster,
} from '../master-store.js';
import { getSharedRivePool } from '../live-rive-pool.js';
import { ActionFace, ConsoleFace } from '../rive.jsx';
import { StateWord, clock } from '../ui.jsx';
import { whereOf } from '../models-parts.jsx';

export const AGENT_SHAPE = 'timmy-agent';
export const SESSION_SHAPE = 'timmy-session';
export const LOG_SHAPE = 'timmy-log';
export const TAG_SHAPE = 'timmy-tag';
export const TOOL_SHAPE = 'timmy-tool';
export const LIVE_SHAPE = 'timmy-live';
export const PLAN_SHAPE = 'timmy-plan';
export { LIVE_NODES_MAX, NOTE_SHAPE, TEST_SHAPE, TEST_SIZE };
/** The meta every arrow this page makes carries, so it is told apart from an arrow a person drew. */
export const MASTER_EDGE = 'timmy-master';

const stopAll = { ...keepOut, onKeyDown: (e) => e.stopPropagation() };
const R = () => (typeof window !== 'undefined' ? window.TimmyRive : null);
const SCREEN_EVERY_MS = 1200;

// ── a node's own log (round R24, slice 2) ──────────────────────────────────────────────────────────────────────────────────

/** A line's time to the second, in this computer's time; a line the log has not listed yet has none. */
const hms = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(t).toLocaleTimeString('en-US', { hour12: false }) : 'now'; };

/**
 * The pane: the node's own lines of the project's log, oldest first, kept at its end while it is read at its end. `fold`:
 * a pane that starts as its last line alone (a session's, under its terminal) and opens on its head.
 */
function NodePane({ count, last, none, about, fold = false, className = '', children }) {
  const list = useRef(null);
  const pinned = useRef(true);
  const [open, setOpen] = useState(!fold);
  useEffect(() => { const el = list.current; if (el && pinned.current) el.scrollTop = el.scrollHeight; });
  return (
    <div className={`tx-master-pane${open ? ' is-open' : ''}${fold ? ' is-fold' : ''}`} data-pane="log" data-lines={count} {...stopAll}>
      <p className="tx-master-pane-head">
        {fold ? <button type="button" className="tx-master-pane-fold" aria-expanded={open} onClick={() => setOpen((v) => !v)} title={open ? 'Fold this node’s log' : 'Show this node’s log'}>{open ? '▾' : '▸'} LOG</button> : <span className="tx-master-pane-k">LOG</span>}
        <span className="tx-master-pane-n">{count} {count === 1 ? 'line' : 'lines'}</span>
        {!open && last ? <span className="tx-master-pane-last">{last}</span> : <span className="tx-master-pane-last" />}
        <button type="button" className="tx-master-pane-all" onClick={() => goTo('logs')} title="Open the project’s whole log" aria-label="Open the project’s whole log">all ↗</button>
      </p>
      {open ? (
        <ol ref={list} className={`tx-master-pane-rows ${className}`} tabIndex={0} aria-label={about}
          onScroll={(e) => { const el = e.currentTarget; pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 20; }}>
          {count ? children : <li className="tx-master-pane-none">{none}</li>}
        </ol>
      ) : null}
    </div>
  );
}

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
  const editor = useEditor();
  const id = shape.props.session;
  const theme = useApp((s) => s.theme);
  const row = useMaster((s) => (s.state && Array.isArray(s.state.sessions) ? s.state.sessions.find((x) => x.id === id) || null : null));
  const screen = useMaster((s) => s.screens[id] || null);
  const here = useMaster((s) => !!(s.state && s.state.here));
  const rows = useMaster((s) => s.runlog);
  const lines = useMemo(() => sessionLines(rows, id), [rows, id]);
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
      <NodePane fold count={lines.length} about={`The log of ${name}`} last={lines.length ? `${hms(lines[lines.length - 1].at)} ${receiptWords(lines[lines.length - 1])}` : ''}
        none={rows ? 'No receipt of this session is among the lines the log lists now.' : 'Reading the log…'}>
        {lines.slice(-40).map((l) => (
          <li key={l.key} data-event={l.event} data-by={l.by} data-status={l.status}>
            <span className="tx-master-pane-when">{hms(l.at)}</span>
            <span className={`tx-master-pane-what${l.status && l.status !== 'ok' ? ' is-not' : ''}`}>{receiptWords(l)}</span>
            {l.hash ? <code className="tx-master-pane-id">{l.hash}</code> : null}
          </li>
        ))}
      </NodePane>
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
        <button type="button" className="tx-master-btn is-branch" data-session-act="harvest" onClick={run('harvest', () => harvestSession(editor, shape.id))} disabled={!!busy || !(screen && screen.screen)} title="Bring this terminal’s last screen back to the board as a note you can add to the workflow">Harvest ›</button>
        <span className="tx-master-foot-note">{row && row.task ? <>one task · {row.task.chars.toLocaleString('en-US')} characters · </> : null}{row && row.receipts && row.receipts.open ? <>opened · receipt <code>{row.receipts.open}</code></> : null}{row && row.receipts && row.receipts.close ? <> · closed · <code>{row.receipts.close}</code></> : null}</span>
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
  const rows = useMaster((s) => s.runlog);
  // the log's own lines, and the calls of this page's turn that the log has not listed yet (it is read about once a second)
  const lines = useMemo(() => agentLines(rows, tools), [rows, tools]);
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
      <NodePane count={lines.length} about="The agent’s log: each turn’s steps" className="tx-master-agent-tools"
        none={rows ? 'No step of the agent is in the project’s log yet. A turn’s steps are listed here as they happen: its start, each tool it asks for, each NEEDS YOU, its end.' : 'Reading the log…'}>
        {lines.slice(-80).map((l) => (l.kind === 'tool' ? (
          <li key={l.key} data-kind="tool" data-status={l.status} data-tool={l.tool}>
            <span className="tx-master-pane-when">{hms(l.at)}</span>
            <span className="tx-master-pane-what"><StateWord word={l.status} /> <code>{l.tool}</code></span>
          </li>
        ) : (
          <li key={l.key} data-kind={l.kind} className={l.kind === 'turn.start' ? 'is-turn' : ''}>
            <span className="tx-master-pane-when">{hms(l.at)}</span>
            <span className={`tx-master-pane-what${l.tone === 'failure' ? ' is-not' : l.tone === 'attention' ? ' is-wait' : ''}`}>{l.words}</span>
          </li>
        )))}
      </NodePane>
      {turn && turn.done && turn.done.receipt ? <p className="tx-master-agent-receipt">last turn · {turn.done.status} · receipt <code>{String(turn.done.receipt).slice(0, 15)}</code></p> : null}
    </div>
  );
}

// ── a tool the agent called: a node the run adds by itself ────────────────────────────────────────────────────────────────

function ToolNode({ shape }) {
  const name = shape.props.tool;
  const rows = useMaster((s) => s.runlog);
  const calls = useMemo(() => { const t = toolCalls(rows).find((x) => x.name === name); return t ? t.calls : []; }, [rows, name]);
  const last = calls.length ? calls[calls.length - 1] : null;
  const failed = calls.filter((c) => c.status === 'failed').length;
  const denied = calls.filter((c) => c.status === 'refused').length;
  return (
    <div className="ta-node tx-master-node tx-master-tool" data-tool={name} data-calls={calls.length} data-last={last ? last.status : 'none'}>
      <div className="ta-node-head">
        <span className="ta-node-kind">{toolKind(name)}</span>
        <span className="ta-node-title" title={name}>{name}</span>
        <span className={`tx-master-dot${last && last.status === 'asked' ? ' is-live' : ''}${last && last.status === 'failed' ? ' is-failed' : ''}`} aria-hidden="true" />
        <span className="ta-node-status" role="status">{last ? callWord(last.status) : 'no call listed'}</span>
      </div>
      <p className="tx-master-tool-facts">
        {calls.length ? <>called {calls.length} {calls.length === 1 ? 'time' : 'times'} by the agent{failed ? ` · ${failed} failed` : ''}{denied ? ` · ${denied} denied` : ''}</> : 'The agent called this tool; the call is older than the lines the log lists now.'}
      </p>
      <NodePane count={calls.length} about={`The calls of ${name}`} none={rows ? 'No call of it is among the lines the log lists now.' : 'Reading the log…'}>
        {calls.slice(-40).map((c) => (
          <li key={c.key} data-status={c.status}>
            <span className="tx-master-pane-when">{hms(c.at)}</span>
            <span className={`tx-master-pane-what${c.status === 'failed' ? ' is-not' : c.status === 'refused' ? ' is-wait' : ''}`}>{callWord(c.status)}</span>
            {c.turn ? <code className="tx-master-pane-id" title={`turn ${c.turn}`}>{c.turn.slice(0, 10)}</code> : null}
          </li>
        ))}
      </NodePane>
    </div>
  );
}

// ── a lightweight LIVE agent node: data-only tldraw shape, single shared offscreen Rive canvas (up to 50) ─────────────────

function LiveNode({ shape }) {
  const p = shape.props;
  const currentPhase = p.phase === 'failed' || p.status === 'failed' || p.status === 'error'
    ? 'failed'
    : p.status === 'working' || p.status === 'retrying'
      ? 'working'
      : 'idle';
  const phaseRef = useRef(currentPhase);
  phaseRef.current = currentPhase;
  const birthCancelRef = useRef(null);
  const mountedPhaseRef = useRef(currentPhase);
  const [born, setBorn] = useState(true);
  const [frameUrl, setFrameUrl] = useState(() => getSharedRivePool().frameFor(p.phase || 'birth'));

  // Birth-to-idle / target state machine transition on the ONE shared offscreen timmy-ui.riv canvas (0 per-node WebGL contexts).
  useEffect(() => {
    mountedPhaseRef.current = phaseRef.current;
    const pool = getSharedRivePool();
    const cancel = pool.triggerBirthToIdle(() => phaseRef.current, 260);
    birthCancelRef.current = cancel;
    const unsub = pool.subscribe(() => {
      const f = pool.frameFor(phaseRef.current);
      if (f) setFrameUrl(f);
    });
    const settle = setTimeout(() => setBorn(false), 320);
    return () => {
      cancel();
      if (birthCancelRef.current === cancel) birthCancelRef.current = null;
      unsub();
      clearTimeout(settle);
    };
  }, [shape.id]);

  useEffect(() => {
    if (mountedPhaseRef.current === currentPhase) return;
    mountedPhaseRef.current = currentPhase;
    if (birthCancelRef.current) {
      birthCancelRef.current();
      birthCancelRef.current = null;
    }
    const pool = getSharedRivePool();
    pool.applyPhase(currentPhase);
    const f = pool.frameFor(currentPhase);
    if (f) setFrameUrl(f);
  }, [currentPhase]);

  const statusWord = liveStatusWord(p.status);
  const live = p.status === 'working' || p.status === 'retrying' || p.status === 'spawning';
  const failed = p.status === 'failed' || p.status === 'error';

  return (
    <div
      className={`ta-node tx-master-node tx-master-live${born ? ' is-birth' : ''}${live ? ' is-working' : ''}${failed ? ' is-failed' : ''}`}
      data-live={p.runId || p.agentId}
      data-agent={p.agentId}
      data-status={p.status || 'idle'}
      data-stage={p.stage || 'start'}
    >
      <div className="ta-node-head">
        <span className="ta-node-kind">LIVE</span>
        <span className="ta-node-title" title={p.runId || p.agentId}>{p.title || p.agentId || 'agent'}</span>
        <span className={`tx-master-dot${live ? ' is-live' : ''}${failed ? ' is-failed' : ''}`} aria-hidden="true" />
        <span className="ta-node-status" role="status">{statusWord}</span>
      </div>
      <div className="tx-master-live-body">
        {frameUrl ? <img className="tx-master-live-rive" src={frameUrl} alt="" aria-hidden="true" /> : null}
        <div className="tx-master-live-meta">
          <span className="tx-master-live-stage">{p.stage || 'start'}</span>
          {p.folder ? <span className="tx-master-live-chip">{p.folder}</span> : null}
          {p.passportId ? <code className="tx-master-live-pass" title="Agent Pass scoped passport (no raw keys)">{p.passportId.slice(0, 14)}</code> : null}
        </div>
        <p className="tx-master-live-summary" title={p.summary || ''}>{p.summary || `agent ${p.agentId || 'live'}`}</p>
      </div>
    </div>
  );
}

// ── a session the agent asked for: nothing starts until a person opens it ──────────────────────────────────────────────────

function PlanNode({ shape }) {
  const hash = shape.props.plan;
  const theme = useApp((s) => s.theme);
  const listed = useMaster((s) => !!s.state);
  const p = useMaster((s) => (s.state && Array.isArray(s.state.pending) ? s.state.pending.find((x) => x.plan_hash === hash) || null : null));
  const here = useMaster((s) => !!(s.state && s.state.here));
  const [busy, setBusy] = useState('');
  const name = shape.props.title || (p ? p.harness || p.program : '') || 'a session';
  const run = (what, fn) => async () => { if (busy || !p) return; setBusy(what); await fn(hash); setBusy(''); };
  return (
    <div className="ta-node tx-master-node tx-master-plan" data-plan={hash} data-state={p ? 'waiting' : listed ? 'gone' : 'reading'}>
      <div className="ta-node-head">
        <span className="ta-node-kind">ASKED</span>
        <span className="ta-node-title" title={hash}>{name}</span>
        <span className="tx-master-dot is-wait" aria-hidden="true" />
        <span className="ta-node-status" role="status">{p ? 'waits for you' : listed ? 'no longer waits' : 'reading…'}</span>
      </div>
      {p ? (
        <>
          <p className="tx-master-plan-lead">The agent asks for this session. Nothing has started: it starts only when you open it.</p>
          <pre className="tx-master-plan-lines" {...stopAll} tabIndex={0} aria-label="The plan, as the session service reads it">{p.lines.slice(1).map((l) => l.replace(/^ {2}/, '')).join('\n')}</pre>
          {p.note ? <p className="tx-master-plan-note"><span className="tx-master-plan-note-k">the agent’s own words</span> {p.note}</p> : null}
          <div className="tx-master-plan-acts" {...stopAll}>
            <ActionFace theme={theme} name={`plan-open:${hash}`} label={`Open ${name}`} disabled={!here || !!busy} onPress={run('open', openPlan)} />
            <button type="button" className="tx-master-btn is-close" onClick={run('dismiss', dismissPlan)} disabled={!here || !!busy} title="Answer no: nothing starts, and the agent is told">Dismiss</button>
          </div>
          <p className="tx-master-plan-foot">{here ? <>asked {clock(p.asked_at)} · plan <code>{hash.slice(0, 12)}</code> · open to agents once opened</> : 'Opened only from a page on the computer Timmy runs on.'}</p>
        </>
      ) : <p className="tx-master-plan-lead">{listed ? 'This plan no longer waits: it was opened, dismissed, or asked more than a day ago.' : 'Reading the project’s plans…'}</p>}
    </div>
  );
}

// ── a test: a Control Room run on a copy of the project (round R24, slice 5a; master-tests.js) ────────────────────────────

const TEST_EVERY_MS = 1500;
const TEST_MODEL_KEY = 'timmy-app:master-test-model';
/** The model the last test was planned with, kept by this browser (a choice, like the hands of a Branch). */
export const rememberedTestModel = () => { try { return localStorage.getItem(TEST_MODEL_KEY) || ''; } catch { return ''; } };
const rememberTestModel = (m) => { try { if (m) localStorage.setItem(TEST_MODEL_KEY, m); } catch { /* the choice lasts while the page does */ } };
/** What the node keeps of a plan: what the person is shown and approves, never more. */
const planKept = (p) => ({
  id: p.id, plan_sha256: p.plan_sha256, expires_at: p.expires_at, where: p.where, charge: p.charge, wall_time: p.wall_time, workspace: p.workspace,
  may: Array.isArray(p.may) ? p.may.slice(0, 6) : [], preflight: p.preflight || '',
});
/** Writes the node's own record (its plan, or why none was made); not a step of the board's undo: it is the companion's answer. */
const keepTestNode = (editor, id, props, test) => {
  const now = editor.getShape(id);
  if (!now) return;
  editor.run(() => { editor.updateShape({ id, type: TEST_SHAPE, ...(props ? { props } : {}), meta: { test: { ...((now.meta && now.meta.test) || {}), ...test } } }); }, { history: 'ignore' });
};

/**
 * Asks the Control Room for this node's plan again (another model, or the plan grew too old): nothing is started by a plan.
 * The node then holds the plan, or the companion's own words for why none was made.
 */
export async function planTestNode(editor, id, model) {
  const node = editor.getShape(id);
  if (!node || node.type !== TEST_SHAPE || node.props.run) return false;
  const t = (node.meta && node.meta.test) || {};
  // (a plan makes the companion ask this computer's Ollama about the model: only with the person's answer that it may)
  const may = getState().localPermission;
  if (may !== 'granted') { const why = permissionWords(may); keepTestNode(editor, id, null, { proposal: null, refusal: why }); note('failed', why); return false; }
  const plan = testRequest({ harness: node.props.harness, label: node.props.title }, node.props.task, model || node.props.model, t.limit || TEST_LIMIT_MIN);
  if (plan.error) { keepTestNode(editor, id, null, { proposal: null, refusal: plan.error }); note('failed', plan.error); return false; }
  const r = await proposeTest(plan.req);
  if (r.ok && r.proposal) {
    rememberTestModel(plan.req.model);
    keepTestNode(editor, id, { model: plan.req.model }, { proposal: planKept(r.proposal), refusal: '' });
    return true;
  }
  const why = r.error || `The companion answered ${r.status ?? 'nothing'} to the plan.`;
  keepTestNode(editor, id, { model: plan.req.model }, { proposal: null, refusal: why });
  note('failed', why);
  return false;
}

function TestNode({ shape }) {
  const editor = useEditor();
  const { harness, run, task, model } = shape.props;
  const t = (shape.meta && shape.meta.test) || {};
  const theme = useApp((s) => s.theme);
  const view = useMaster((s) => (run ? s.tests[run] || null : null));
  const control = useMaster((s) => s.control);
  const here = useMaster((s) => !!(s.state && s.state.here));
  const [busy, setBusy] = useState('');
  const [, tick] = useState(0);
  const log = useRef(null);
  const state = testStateOf({ run, view, proposal: t.proposal, refusal: t.refusal });
  const name = shape.props.title || harness || 'a harness';
  const until = t.proposal ? t.proposal.expires_at : '';
  // a plan that waits grows too old by itself (the Control Room keeps one for ten minutes): the node says so when it has
  useEffect(() => {
    if (state !== 'proposed') return undefined;
    const timer = setTimeout(() => tick((n) => n + 1), Math.max(500, Date.parse(until) - Date.now() + 250));
    return () => clearTimeout(timer);
  }, [state, until]);
  // the run is read while it runs and this page is shown, and once when it is over; a run the companion does not have is
  // not asked for again
  useEffect(() => {
    if (!run) return undefined;
    let stopped = false;
    let timer = 0;
    const loop = async () => {
      if (stopped) return;
      if (document.visibilityState === 'visible') await readTest(run);
      const now = testOf(run);
      if (stopped || (now && (now.gone || !testLive(now.state)))) return;
      timer = setTimeout(loop, now ? TEST_EVERY_MS : TEST_EVERY_MS * 3);
    };
    loop();
    return () => { stopped = true; clearTimeout(timer); };
  }, [run]);
  const lines = view && Array.isArray(view.log) ? view.log : [];
  const tail = lines.join('\n');
  useEffect(() => { const el = log.current; if (el) el.scrollTop = el.scrollHeight; }, [tail]);
  const doing = (what, fn) => async () => { if (busy) return; setBusy(what); try { await fn(); } finally { setBusy(''); } };
  const start = doing('start', async () => {
    if (!t.proposal) return;
    const r = await startTest(t.proposal.id);
    if (r.ok && r.run) keepTestNode(editor, shape.id, { run: r.run.id }, { proposal: null, refusal: '' });
    else keepTestNode(editor, shape.id, null, { proposal: null, refusal: r.error || 'The companion did not start the test.' });
  });
  const plan = (m) => doing('plan', () => planTestNode(editor, shape.id, m))();
  const models = control && control.ok && Array.isArray(control.models) ? control.models : [];
  const files = filesOf(view);
  const rows = fileRows(files, 10);
  const live = testLive(state);
  const ended = testEnded(state);
  const dot = testDot(state);
  const p = state === 'proposed' ? t.proposal : null;
  const fact = (v) => v || <span className="ta-muted">—</span>;
  const said = view && view.result && typeof view.result.final_message === 'string' ? view.result.final_message.trim() : '';
  const why = view && ((view.result && view.result.why) || view.why);
  return (
    <div className="ta-node tx-master-node tx-master-test" data-test={shape.id} data-run={run} data-state={state} data-harness={harness} data-files={files.known ? files.n : ''}>
      <div className="ta-node-head">
        <span className="ta-node-kind">TEST</span>
        <span className="ta-node-title" title={run ? `run ${run}` : 'not started'}>{name}</span>
        <span className={`tx-master-dot${dot ? ` is-${dot}` : ''}`} aria-hidden="true" />
        <span className="ta-node-status" role="status">{testWords(state)}</span>
      </div>
      <div className="tx-master-facts tx-master-test-facts">
        <dl>
          <div><dt>works on</dt><dd>a copy of the project <span className="ta-muted">· the project is not changed</span></dd></div>
          <div><dt>model</dt><dd>{run || !models.length
            ? fact(view && view.model ? view.model : model)
            : (
              <select className="tx-master-test-model" {...stopAll} value={models.includes(model) ? model : ''} disabled={!here || !!busy} aria-label={`The local model ${name} runs on`}
                onChange={(e) => { if (e.target.value) plan(e.target.value); }}>
                {models.includes(model) ? null : <option value="">{model ? `${model} (not listed now)` : 'choose a local model'}</option>}
                {models.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            )} <span className="ta-muted">· this computer’s Ollama</span></dd></div>
          <div><dt>where</dt><dd>{fact((view && view.where) || (t.proposal && t.proposal.where))}</dd></div>
          <div><dt>charge</dt><dd>{fact((view && view.charge) || (t.proposal && t.proposal.charge))}</dd></div>
          <div><dt>time limit</dt><dd>{fact((view && view.wall_time) || (t.proposal && t.proposal.wall_time))}</dd></div>
        </dl>
      </div>
      <p className="tx-master-test-task" title={task}><span className="tx-master-test-k">task</span> {task.split('\n')[0].slice(0, 160)}{task.length > 160 || task.includes('\n') ? ' …' : ''}</p>
      {p ? (
        <div className="tx-master-test-body" {...stopAll} tabIndex={0} aria-label={`The plan of the test with ${name}`}>
          <p className="tx-master-test-lead">Nothing has started. This is the plan the Control Room made for it: Start is your approval of this plan.</p>
          <ul className="tx-master-test-may">
            <li><span className="tx-master-test-k">its copy</span> {p.workspace}</li>
            {p.may.map((m) => <li key={m}><span className="tx-master-test-k">it may</span> {m}</li>)}
            {p.preflight ? <li><span className="tx-master-test-k">checked</span> {p.preflight}</li> : null}
          </ul>
        </div>
      ) : !run ? (
        <div className="tx-master-test-body" {...stopAll} tabIndex={0}>
          <p className="tx-master-test-lead" data-test-refusal="">{state === 'expired' ? 'This plan is more than ten minutes old, so the Control Room no longer keeps it. Plan again makes a new one; nothing has started.'
            : t.refusal || 'No plan was made yet. Plan asks the Control Room for one; nothing starts until you start it.'}</p>
        </div>
      ) : ended ? (
        <div className="tx-master-test-body" {...stopAll} tabIndex={0} aria-label={`The result of the test with ${name}`}>
          <p className="tx-master-test-lead" data-test-files="">{filesWords(files)}</p>
          {rows.rows.length ? <ul className="tx-master-test-files">{rows.rows.map((r) => <li key={`${r.mark}${r.path}`} data-file={r.word}><span className="tx-master-test-mark" aria-label={r.word}>{r.mark}</span> {r.path}</li>)}{rows.more ? <li className="ta-muted">… and {rows.more} more</li> : null}</ul> : null}
          {why && state !== 'succeeded' ? <p className="tx-master-test-why"><span className="tx-master-test-k">why</span> {String(why).slice(0, 300)}</p> : null}
          {said ? <p className="tx-master-test-said"><span className="tx-master-test-k">the agent’s own last words, not checked</span> {said.slice(0, 400)}{said.length > 400 ? '…' : ''}</p> : null}
          {files.n ? <button type="button" className="tx-master-test-diffs" data-test-act="diffs" onClick={() => goTo('control')} title="The Control Room lists this run with each changed file’s diff against the project">each file’s diff against the project, in the Control Room ↗</button> : null}
        </div>
      ) : (
        <pre ref={log} className="tx-master-term tx-master-test-log" {...stopAll} tabIndex={0} aria-label={`The log of the test with ${name}`}>
          {state === 'gone' ? <span className="tx-master-term-note">The Control Room has no run {run} for this project (its record was removed, or it is another project’s). The node can be removed.</span>
            : tail || <span className="tx-master-term-note">{state === 'reading' ? 'Reading the run…' : 'It has written no line yet.'}</span>}
        </pre>
      )}
      <div className="tx-master-foot tx-master-test-foot" {...stopAll}>
        {p ? <ActionFace theme={theme} name={`test-start:${shape.id}`} label={`Start ${name}`} disabled={!here || !!busy} onPress={start} /> : null}
        {!run && !p ? <button type="button" className="tx-master-btn is-branch" data-test-act="plan" disabled={!here || !!busy || !model} onClick={() => plan(model)}
          title={!here ? 'A test starts a program: planned only from a page on the computer Timmy runs on' : !model ? 'No local model: a test runs on a model of this computer’s Ollama' : 'Ask the Control Room for the plan again; nothing starts'}>{busy === 'plan' ? 'Planning…' : 'Plan again'}</button> : null}
        {live ? <button type="button" className="tx-master-btn is-close" data-test-act="stop" disabled={!here || !!busy || state === 'stopping'} onClick={doing('stop', () => stopTest(run))} title="Stop the run (its own stop path); what it changed on its copy stays there">■ Stop</button> : null}
        {state === 'interrupted' ? <button type="button" className="tx-master-btn" data-test-act="recover" disabled={!here || !!busy} onClick={doing('recover', () => recoverTest(run))} title="Its process is gone without its end: settle what it left">Recover</button> : null}
        {ended ? <button type="button" className="tx-master-btn is-branch" data-test-act="harvest" disabled={!!busy} onClick={doing('harvest', () => harvestTest(editor, shape.id))} title="Bring this test’s result back to the board as a note you can add to the workflow">Harvest ›</button> : null}
        <span className="tx-master-foot-note">{run ? <>run <code>{run}</code>{view && view.receipt ? <> · receipt <code>{String(view.receipt).slice(0, 12)}</code></> : ended ? ' · no receipt yet' : null}</> : p ? <>plan <code>{String(p.plan_sha256).slice(0, 12)}</code> · kept until {clock(p.expires_at)}</> : 'not started'}</span>
      </div>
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

// ── a person's note (round R24, slice 3) ──────────────────────────────────────────────────────────────────────────────────

const NOTE_KEEP_MS = 400;

/** A branch's state as its note says it (the session's own state; an ended one-task branch has answered). */
const BRANCH_WORD = { open: 'running', ended: 'ended', closed: 'closed', lost: 'lost' };

function NoteNode({ shape }) {
  const editor = useEditor();
  const kept = shape.props.text;
  const [draft, setDraft] = useState(kept);
  const focused = useRef(false);
  const timer = useRef(0);
  // the board's own text wins while nobody types here (an undo, another window of the same board)
  useEffect(() => { if (!focused.current) setDraft(kept); }, [kept]);
  const keep = (text) => {
    clearTimeout(timer.current);
    const now = editor.getShape(shape.id);
    if (now && now.props.text !== text) editor.updateShape({ id: shape.id, type: NOTE_SHAPE, props: { text } });
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  const type = (e) => {
    const text = e.target.value.slice(0, NOTE_MAX);
    setDraft(text);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => keep(text), NOTE_KEEP_MS);
  };
  const said = draft.trim();
  const order = (shape.meta && shape.meta.order) || null;
  const harvest = (shape.meta && shape.meta.harvest) || null;
  const here = useMaster((x) => !!(x.state && x.state.here));
  const harnesses = useMaster((x) => (x.state && x.state.harnesses) || null);
  const rows = useMaster((x) => (x.state && x.state.sessions) || null);
  const chosen = useValue(hands);
  const control = useMaster((x) => x.control);
  const testViews = useMaster((x) => x.tests);
  const everyHand = useMemo(() => allHandsOf(harnesses, control), [harnesses, control]);
  const to = useMemo(() => chosenHands(everyHand, chosen), [everyHand, chosen]);
  /** A hand as the note's button names it: a harness by its id, a test by its harness's name. */
  const handWord = (id) => { const h = everyHand.find((x) => x.id === id); return h && h.way === 'copy' ? `test ${h.label}` : isTestHand(id) ? `test ${harnessOfHand(id)}` : id; };
  // what this note grew: the terminals its brown limbs reach, and its place among the orders that wait
  // (read as one string, so the note is drawn again only when what it grew changes, not on every move of the board)
  const grownKey = useValue('timmy note: its branches and its place in line', () => {
    const grew = limbsFrom(editor, shape.id, 'branch').map((id) => editor.getShape(id)).filter(Boolean);
    const sessions = grew.filter((n) => n.type === SESSION_SHAPE).map((n) => n.props.session).filter(Boolean);
    // (a test it was branched to: its harness, its run, and whether a plan waits, is too old or was not made)
    const tests = grew.filter((n) => n.type === TEST_SHAPE).map((n) => { const t = (n.meta && n.meta.test) || {}; return { title: n.props.title || n.props.harness, run: n.props.run, before: n.props.run ? '' : testStateOf({ proposal: t.proposal, refusal: t.refusal }) }; });
    const now = editor.getShape(shape.id);
    const mine = now && now.meta && now.meta.order;
    const place = mine && mine.state === 'queued' ? orderPlace(editor.getCurrentPageShapes().filter((x) => x.type === NOTE_SHAPE && x.meta && x.meta.order).map((x) => ({ id: x.id, order: x.meta.order })), shape.id) : 0;
    return JSON.stringify({ sessions, tests, place });
  }, [editor, shape.id]);
  const grown = useMemo(() => JSON.parse(grownKey), [grownKey]);
  const branches = [
    ...grown.sessions.map((id) => { const r = (rows || []).find((x) => x.id === id); return `${r ? sessionName(r) : 'a terminal'} ${r ? BRANCH_WORD[r.state] || r.state : 'gone'}`; }),
    ...grown.tests.map((x) => testBranchWord(x.title, x.run ? testStateOf({ run: x.run, view: testViews[x.run] || null }) : x.before)),
  ];
  const [busy, setBusy] = useState('');
  const waiting = !!order && order.state === 'queued';
  const inTurn = !!order && order.state === 'sent';
  const anOrder = isOrder(order);
  const kind = anOrder ? 'ORDER' : harvest ? 'HARVEST' : 'NOTE';
  const status = order ? orderWords(order, grown.place)
    : branches.length ? `branched: ${branches.join(' · ')}`
      : harvest ? `from ${harvest.name || 'a terminal'}: yours now, sent only when you Add or Ask`
        : 'yours: sent only when you Add, Branch or Ask';
  const branch = async () => { if (busy) return; keep(draft); setBusy('branch'); try { await branchNote(editor, shape.id); } finally { setBusy(''); } };
  const toWords = to.length > 1 ? `${to.length} hands` : to[0] ? handWord(to[0]) : 'no hand';
  return (
    <div className={`ta-node tx-master-node tx-master-note${anOrder ? ' is-order' : ''}${branches.length ? ' is-branched' : ''}${harvest ? ' is-harvest' : ''}`} data-note={shape.id} data-characters={draft.length}
      data-order={order ? order.state : ''} data-branches={branches.length} data-harvest={harvest ? harvest.session || harvest.test || '' : ''}>
      <div className="ta-node-head">
        <span className="ta-node-kind">{kind}</span>
        <span className="ta-node-title">{said ? said.split('\n')[0].slice(0, 60) : 'yours'}</span>
        <span className="ta-node-status" role="status">{draft.length ? `${draft.length} of ${NOTE_MAX}` : 'empty'}</span>
      </div>
      <textarea className="tx-master-note-text" {...stopAll} value={draft} maxLength={NOTE_MAX} spellCheck={false} aria-label="Note"
        placeholder="Write a note. Add sends it into the workflow as an order. Branch hands it to a subagent outside the workflow."
        onChange={type} onFocus={() => { focused.current = true; }} onBlur={() => { focused.current = false; keep(draft); }} />
      <div className="tx-master-foot" {...stopAll}>
        {waiting
          ? <button type="button" className="tx-master-btn is-add" data-note-act="take-back" title="Take this order out of the line: it is a note again" onClick={() => takeBackOrder(editor, shape.id)}>Take back</button>
          : <button type="button" className="tx-master-btn is-add" data-note-act="add" disabled={!said || inTurn} title={!said ? 'Write the order first' : inTurn ? 'Its turn is running' : 'Add this note to the main workflow as an order: it is sent to the agent as a turn, after the turn that runs'}
            onClick={() => { keep(draft); addOrder(editor, shape.id); }}>{order && !inTurn ? 'Add again' : 'Add'}</button>}
        <button type="button" className="tx-master-btn is-branch" data-note-act="branch" disabled={!said || !here || !to.length || !!busy} onClick={branch}
          title={!said ? 'Write the note first' : !here ? 'A branch starts a program: only from a page on the computer Timmy runs on' : !to.length ? 'No hand is on this computer: the dock’s Branch menu lists them' : `Fork this note to ${to.map(handWord).join(', ')}, outside the main workflow (the dock’s Branch menu chooses the hands)`}>
          {busy === 'branch' ? 'Branching…' : `Branch · ${toWords}`}</button>
        <button type="button" className="tx-master-btn" data-note-act="ask" disabled={!said} title={said ? 'Put this note in your next message to the agent' : 'Write the note first'}
          onClick={() => { keep(draft); fillComposer(askText([{ role: 'note', text: draft }])); }}>Ask ›</button>
      </div>
      <p className="tx-master-note-state" role="status" data-note-state="">{status}</p>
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
  getText(shape) { return shape.props.text || shape.props.title || type; }
  component(shape) { return <HTMLContainer className="ta-node-shape" style={{ width: shape.props.w, height: shape.props.h, pointerEvents: 'all' }}><Component shape={shape} /></HTMLContainer>; }
  getIndicatorPath(shape) { const path = new Path2D(); path.roundRect(0, 0, shape.props.w, shape.props.h, radius); return path; }
};

export const SESSION_SIZE = Object.freeze({ w: 520, h: 420 });
// (round R24, slice 2: taller than R23's 420, for the agent's own log under its facts; a saved board keeps the size it has)
export const AGENT_SIZE = Object.freeze({ w: 340, h: 500 });
export const LOG_SIZE = Object.freeze({ w: 520, h: 220 });
export const TAG_SIZE = Object.freeze({ w: 300, h: 96 });
export const TOOL_SIZE = Object.freeze({ w: 280, h: 190 });
export const LIVE_SIZE = Object.freeze({ w: 236, h: 122 });
export const PLAN_SIZE = Object.freeze({ w: 440, h: 330 });

export const SessionUtil = boxUtil(SESSION_SHAPE, { session: T.string, title: T.string }, { ...SESSION_SIZE, session: '', title: '' }, { w: 360, h: 280 }, SessionNode);
export const AgentUtil = boxUtil(AGENT_SHAPE, { title: T.string }, { ...AGENT_SIZE, title: 'Timmy' }, { w: 280, h: 300 }, AgentNode);
export const LogUtil = boxUtil(LOG_SHAPE, { title: T.string }, { ...LOG_SIZE, title: 'Session receipts' }, { w: 320, h: 160 }, LogNode);
export const TagUtil = boxUtil(TAG_SHAPE, { kind: T.string, ref: T.string, title: T.string, note: T.string }, { ...TAG_SIZE, kind: 'skill', ref: '', title: '', note: '' }, { w: 200, h: 72 }, TagNode, 12);
export const ToolUtil = boxUtil(TOOL_SHAPE, { tool: T.string, title: T.string }, { ...TOOL_SIZE, tool: '', title: '' }, { w: 220, h: 130 }, ToolNode, 12);
export const LiveUtil = boxUtil(
  LIVE_SHAPE,
  { agentId: T.string, runId: T.string, title: T.string, status: T.string, phase: T.string, stage: T.string, folder: T.string, passportId: T.string, summary: T.string },
  { ...LIVE_SIZE, agentId: '', runId: '', title: '', status: 'working', phase: 'birth', stage: 'start', folder: '', passportId: '', summary: '' },
  { w: 180, h: 96 },
  LiveNode,
  12,
);
export const PlanUtil = boxUtil(PLAN_SHAPE, { plan: T.string, title: T.string }, { ...PLAN_SIZE, plan: '', title: '' }, { w: 340, h: 260 }, PlanNode);
export const NoteUtil = boxUtil(NOTE_SHAPE, { text: T.string, title: T.string }, { ...NOTE_SIZE, text: '', title: '' }, { w: 200, h: 130 }, NoteNode, 12);
/** A test: the Control Room's harness, the run's id ('' before Start), the task it was given, the local model. */
export const TestUtil = boxUtil(TEST_SHAPE, { harness: T.string, run: T.string, task: T.string, model: T.string, title: T.string }, { ...TEST_SIZE, harness: '', run: '', task: '', model: '', title: '' }, { w: 380, h: 300 }, TestNode);
export const MASTER_UTILS = [SessionUtil, AgentUtil, LogUtil, TagUtil, ToolUtil, LiveUtil, PlanUtil, NoteUtil, TestUtil];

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

/**
 * The room the board keeps free around its nodes when it fits them (screen pixels): above, for the selection frame's label;
 * below, for the dock (round R24, slice 3: no node is left under the board's own toolbar).
 */
export const FIT_ROOM = Object.freeze({ top: 36, right: 28, bottom: 86, left: 28 });

/** Every node in view, clear of the dock, never closer than 100 %. */
export function fitBoard(editor, animate = true) {
  try {
    const b = editor.getCurrentPageBounds();
    if (!b) return;
    const v = editor.getViewportScreenBounds();
    const w = Math.max(120, v.w - FIT_ROOM.left - FIT_ROOM.right);
    const h = Math.max(120, v.h - FIT_ROOM.top - FIT_ROOM.bottom);
    const z = Math.max(0.05, Math.min(1, w / Math.max(1, b.w), h / Math.max(1, b.h)));
    // (tldraw's camera: a point of the board is on the screen at (point + camera) × zoom)
    const camera = { x: (FIT_ROOM.left + (w - b.w * z) / 2) / z - b.x, y: (FIT_ROOM.top + (h - b.h * z) / 2) / z - b.y, z };
    editor.setCamera(camera, animate ? { animation: { duration: 180 } } : undefined);
  } catch { /* the camera stays */ }
}

/** A node just added, shown: the whole board when it still reads at that size, else the node itself. */
export function showNode(editor, id) {
  fitBoard(editor);
  try {
    if (editor.getZoomLevel() >= 0.5) return;
    editor.select(id);
    editor.zoomToSelection({ animation: { duration: 180 } });
    if (editor.getZoomLevel() > 1) editor.setCamera({ ...editor.getCamera(), z: 1 });
  } catch { /* the camera stays */ }
}

const shapesOf = (editor, type) => editor.getCurrentPageShapes().filter((s) => s.type === type);
export const agentNodeOf = (editor) => shapesOf(editor, AGENT_SHAPE)[0] || null;
export const sessionNodeOf = (editor, id) => shapesOf(editor, SESSION_SHAPE).find((s) => s.props.session === id) || null;

/**
 * The page's own arrow between two nodes, bound at both ends; one per pair and kind. Dashed says "may" (allowed, asked for);
 * solid says the call was observed (the log or the chain holds it). An arrow that is there is set to the dash asked.
 */
export function link(editor, from, to, kind, color = 'light-green', dash = null, more = null) {
  const have = editor.getCurrentPageShapes().find((s) => s.type === 'arrow' && s.meta && s.meta.edge === MASTER_EDGE && s.meta.from === from && s.meta.to === to && s.meta.kind === kind);
  // (an arrow that is there keeps its dash unless one is asked: an observed call stays observed after its lines left the reading)
  if (have) { if (dash && have.props.dash !== dash) editor.updateShape({ id: have.id, type: 'arrow', props: { dash } }); return have.id; }
  const a = editor.getShapePageBounds(from);
  const b = editor.getShapePageBounds(to);
  if (!a || !b) return null;
  const id = createShapeId();
  const start = { x: a.x + a.w, y: a.y + a.h / 2 };
  const end = { x: b.x, y: b.y + b.h / 2 };
  editor.createShape({ id, type: 'arrow', x: start.x, y: start.y, meta: { edge: MASTER_EDGE, from, to, kind }, props: { start: { x: 0, y: 0 }, end: { x: end.x - start.x, y: end.y - start.y }, dash: dash || 'dashed', size: 's', color, ...(more || {}) } });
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

export const toolNodeOf = (editor, name) => shapesOf(editor, TOOL_SHAPE).find((s) => s.props.tool === name) || null;
export const liveNodeOf = (editor, runKey) => shapesOf(editor, LIVE_SHAPE).find((s) => (s.props.runId || s.props.agentId) === runKey) || null;
export const liveNodes = (editor) => shapesOf(editor, LIVE_SHAPE);
export const planNodeOf = (editor, hash) => shapesOf(editor, PLAN_SHAPE).find((s) => s.props.plan === hash) || null;
export const planNodes = (editor) => shapesOf(editor, PLAN_SHAPE);

/**
 * A session's node, made when the board has none for it (right of the agent; in the place of the plan it was asked for
 * with, when the board has that plan's node). The arrow from the agent follows `agents`: dashed while agents only may use
 * it, solid once `used` (the chain holds an agent's own send into it).
 */
export function ensureSessionNode(editor, row, select = false, used = false) {
  let node = sessionNodeOf(editor, row.id);
  editor.run(() => {
    if (!node) {
      const asked = row.plan_hash ? planNodeOf(editor, row.plan_hash) : null;
      const agent = agentNodeOf(editor);
      const origin = agent ? editor.getShapePageBounds(agent.id) : null;
      let at;
      if (asked) { at = { x: asked.x, y: asked.y }; if (agent) unlink(editor, agent.id, asked.id, 'asked'); editor.deleteShape(asked.id); }
      else at = placeNear(editor, SESSION_SIZE.w, SESSION_SIZE.h, origin ? { x: origin.x + origin.w + GAP * 2, y: origin.y } : { x: AGENT_SIZE.w + GAP * 2, y: 0 }, 2);
      const id = createShapeId();
      editor.createShape({ id, type: SESSION_SHAPE, x: at.x, y: at.y, props: { ...SESSION_SIZE, session: row.id, title: sessionName(row) } });
      node = editor.getShape(id);
    }
    const agent = agentNodeOf(editor);
    if (agent && node) { if (row.agents) link(editor, agent.id, node.id, 'may-use', 'light-green', used ? 'solid' : null); else unlink(editor, agent.id, node.id, 'may-use'); }
    if (select && node) editor.select(node.id);
  }, { history: 'ignore' });
  return node;
}

/** The most tool nodes the run adds by itself (the board stays readable; the Logs page lists every call). */
export const TOOL_NODES_MAX = 12;

/**
 * A tool the agent called: its node (one per tool), in a row above the agent, with a solid arrow from the agent (the call
 * was observed: the log lists it). Answers the node, or null when the board already holds TOOL_NODES_MAX of them.
 */
export function ensureToolNode(editor, name) {
  let node = toolNodeOf(editor, name);
  if (!node && shapesOf(editor, TOOL_SHAPE).length >= TOOL_NODES_MAX) return null;
  editor.run(() => {
    if (!node) {
      const agent = agentNodeOf(editor);
      const origin = agent ? editor.getShapePageBounds(agent.id) : { x: 0, y: 0, w: AGENT_SIZE.w, h: AGENT_SIZE.h };
      const at = placeNear(editor, TOOL_SIZE.w, TOOL_SIZE.h, { x: origin.x, y: origin.y - TOOL_SIZE.h - GAP * 2 }, 1);
      const id = createShapeId();
      editor.createShape({ id, type: TOOL_SHAPE, x: at.x, y: at.y, props: { ...TOOL_SIZE, tool: name, title: String(name).slice(0, 80) } });
      node = editor.getShape(id);
    }
    const agent = agentNodeOf(editor);
    if (agent && node) link(editor, agent.id, node.id, 'called', 'light-blue', 'solid');
  }, { history: 'ignore' });
  return node;
}

const evictingLiveIds = new Set();
let liveSpawnSeq = 0;

/** Whether a LIVE shape is currently being removed by rolling-window cap eviction (not a user dismiss). */
export const isEvictingLiveShape = (id) => evictingLiveIds.has(id);

const liveKeyOfShape = (s) => (s && s.props ? String(s.props.runId || s.props.agentId || '') : '');
const isWorkingLiveShape = (s) => {
  const st = s && s.props ? String(s.props.status || '').toLowerCase() : '';
  return st === 'working' || st === 'retrying' || st === 'spawning';
};

/** Pick the oldest/out-of-window LIVE shapes to evict so the board maintains a rolling window of LIVE_NODES_MAX. */
function pickLiveEvictions(existingLive, count, activeKeys = null) {
  if (count <= 0 || !existingLive.length) return [];
  const ranked = existingLive.map((shape, idx) => {
    const key = liveKeyOfShape(shape);
    const inWindow = activeKeys && activeKeys.size ? (activeKeys.has(key) ? 1 : 0) : 1;
    const working = isWorkingLiveShape(shape) ? 1 : 0;
    const seq = shape && shape.meta && Number.isFinite(Number(shape.meta.liveSeq)) ? Number(shape.meta.liveSeq) : 0;
    return { shape, inWindow, working, seq, idx };
  });
  ranked.sort((a, b) => (a.inWindow - b.inWindow) || (a.working - b.working) || (a.seq - b.seq) || (a.idx - b.idx));
  return ranked.slice(0, count).map((r) => r.shape);
}

/** Remove a LIVE node and its spawned arrow from the board without marking it user-dismissed. */
export function removeLiveNode(editor, node) {
  if (!node) return;
  evictingLiveIds.add(node.id);
  try {
    editor.run(() => {
      const agent = agentNodeOf(editor);
      if (agent) unlink(editor, agent.id, node.id, 'spawned');
      editor.deleteShape(node.id);
    }, { history: 'ignore' });
  } finally {
    evictingLiveIds.delete(node.id);
  }
}

/**
 * Spawn or update a lightweight LIVE node for an `agent.start` / `agent.done` / `agent.error` lifecycle.
 * Maintains a rolling cap of LIVE_NODES_MAX (50) by evicting oldest out-of-window/completed nodes,
 * placed organically around the Agent node's gravity center via polar/spiral jitter.
 */
export function ensureLiveNode(editor, agent, opts = {}) {
  const runKey = String(agent.key || agent.runId || agent.agentId || '');
  if (!runKey) return null;
  let node = liveNodeOf(editor, runKey);
  const props = {
    agentId: String(agent.agentId || runKey).slice(0, 80),
    runId: String(agent.runId || runKey).slice(0, 120),
    title: String(agent.title || agent.agentId || runKey).slice(0, 80),
    status: String(agent.status || 'working').slice(0, 24),
    phase: String(agent.phase || 'working').slice(0, 24),
    stage: String(agent.stage || 'start').slice(0, 24),
    folder: String(agent.folder || '').slice(0, 80),
    passportId: String(agent.passportId || '').slice(0, 80),
    summary: String(agent.summary || '').slice(0, 180),
  };
  editor.run(() => {
    if (node) {
      const prev = node.props;
      if (prev.status !== props.status || prev.phase !== props.phase || prev.stage !== props.stage || prev.summary !== props.summary || prev.passportId !== props.passportId) {
        editor.updateShape({ id: node.id, type: LIVE_SHAPE, props });
      }
      node = editor.getShape(node.id);
    } else {
      const existingLive = liveNodes(editor);
      const excess = existingLive.length - LIVE_NODES_MAX + 1;
      if (excess > 0) {
        const agentShapeForEvict = agentNodeOf(editor);
        const toEvict = pickLiveEvictions(existingLive, excess, opts.activeKeys || null);
        for (const old of toEvict) {
          evictingLiveIds.add(old.id);
          try {
            if (agentShapeForEvict) unlink(editor, agentShapeForEvict.id, old.id, 'spawned');
            editor.deleteShape(old.id);
          } finally {
            evictingLiveIds.delete(old.id);
          }
        }
      }
      const agentShape = agentNodeOf(editor);
      const origin = agentShape ? editor.getShapePageBounds(agentShape.id) : null;
      const center = origin ? { x: origin.x + origin.w / 2, y: origin.y + origin.h / 2 } : { x: AGENT_SIZE.w / 2, y: AGENT_SIZE.h / 2 };
      const taken = editor.getCurrentPageShapes().filter((s) => s.type !== 'arrow').map((s) => editor.getShapePageBounds(s.id)).filter(Boolean);
      const seq = ++liveSpawnSeq;
      const at = organicClusterPlace(taken, LIVE_SIZE, center, { index: liveNodes(editor).length, rng: opts.rng });
      const id = createShapeId();
      editor.createShape({ id, type: LIVE_SHAPE, x: at.x, y: at.y, meta: { liveSeq: seq }, props: { ...LIVE_SIZE, ...props, phase: 'birth' } });
      node = editor.getShape(id);
    }
    const agentShape = agentNodeOf(editor);
    if (agentShape && node) link(editor, agentShape.id, node.id, 'spawned', 'light-green', 'solid');
  }, { history: 'ignore' });
  return node;
}

/**
 * Staggered organic spawn queue for incoming LIVE agent events:
 *   - Updates already-mounted LIVE nodes immediately (status/stage/done/error).
 *   - Evicts out-of-window / oldest LIVE nodes once the 50-node rolling cap is reached.
 *   - Staggers brand-new `agent.start` spawns with 100–300ms random jitter per node so bursts pop organically.
 */
export function createLiveSpawnQueue(editor, opts = {}) {
  const rng = opts.rng || Math.random;
  const pending = new Map();
  const timers = new Set();
  let activeKeys = new Set();
  let nextSlotAt = 0;
  let stopped = false;

  const sync = (agents, dismissedSet = null) => {
    if (stopped || !editor) return;
    const nextActive = new Set();
    for (const a of agents || []) {
      const key = String(a.key || a.runId || a.agentId || '');
      if (!key || (dismissedSet && dismissedSet.has(key))) continue;
      nextActive.add(key);
    }
    activeKeys = nextActive;
    for (const key of [...pending.keys()]) {
      if (!activeKeys.has(key)) pending.delete(key);
    }

    for (const a of agents || []) {
      const key = String(a.key || a.runId || a.agentId || '');
      if (!key || (dismissedSet && dismissedSet.has(key))) continue;
      if (liveNodeOf(editor, key)) {
        ensureLiveNode(editor, a, { rng, activeKeys });
        continue;
      }
      if (pending.has(key)) {
        pending.set(key, a);
        continue;
      }
      pending.set(key, a);
      const jitter = spawnJitterMs(rng);
      const now = Date.now();
      const at = Math.max(now, nextSlotAt) + jitter;
      nextSlotAt = at;
      const delay = Math.max(0, at - now);
      const timer = setTimeout(() => {
        timers.delete(timer);
        if (stopped) return;
        const latest = pending.get(key);
        pending.delete(key);
        if (!latest || !activeKeys.has(key) || (dismissedSet && dismissedSet.has(key))) return;
        const made = ensureLiveNode(editor, latest, { rng, activeKeys });
        if (made && typeof opts.onSpawn === 'function') opts.onSpawn(made);
      }, delay);
      timers.add(timer);
    }
  };

  const stop = () => {
    stopped = true;
    pending.clear();
    for (const t of timers) clearTimeout(t);
    timers.clear();
  };

  return { sync, stop };
}

/** A session the agent asked for: its node (one per plan), where a session's would go, with a dashed arrow from the agent. */
export function ensurePlanNode(editor, p) {
  let node = planNodeOf(editor, p.plan_hash);
  editor.run(() => {
    if (!node) {
      const agent = agentNodeOf(editor);
      const origin = agent ? editor.getShapePageBounds(agent.id) : null;
      const at = placeNear(editor, PLAN_SIZE.w, PLAN_SIZE.h, origin ? { x: origin.x + origin.w + GAP * 2, y: origin.y } : { x: AGENT_SIZE.w + GAP * 2, y: 0 }, 2);
      const id = createShapeId();
      editor.createShape({ id, type: PLAN_SHAPE, x: at.x, y: at.y, props: { ...PLAN_SIZE, plan: p.plan_hash, title: String(p.harness || p.program || 'a session').slice(0, 80) } });
      node = editor.getShape(id);
    }
    const agent = agentNodeOf(editor);
    if (agent && node) link(editor, agent.id, node.id, 'asked', 'orange', 'dashed');
  }, { history: 'ignore' });
  return node;
}

/** A plan's node, taken off the board with its arrow (the plan no longer waits). */
export function removePlanNode(editor, node) {
  editor.run(() => {
    const agent = agentNodeOf(editor);
    if (agent) unlink(editor, agent.id, node.id, 'asked');
    editor.deleteShape(node.id);
  }, { history: 'ignore' });
}

/**
 * A person's note, made at `at` (the board's own coordinates) and picked; an undo takes it off again. Answers its id. The
 * line to write on takes the keyboard once the node is drawn.
 */
export function addNote(editor, at, text = '') {
  const id = createShapeId();
  editor.markHistoryStoppingPoint('timmy note');
  editor.createShape({ id, type: NOTE_SHAPE, x: at.x, y: at.y, props: { ...NOTE_SIZE, text: String(text || '').slice(0, NOTE_MAX), title: '' } });
  editor.select(id);
  const focus = (left) => {
    const el = editor.getContainer().querySelector(`[data-note="${id}"] textarea`);
    if (el) el.focus({ preventScroll: true });
    else if (left > 0) requestAnimationFrame(() => focus(left - 1));
  };
  requestAnimationFrame(() => focus(20));
  return id;
}

/** A person's own wire between two nodes (the dock's Wire): dotted and grey, one per pair; an undo takes it off again. */
export function wireNodes(editor, from, to) {
  if (!from || !to || from === to) return null;
  editor.markHistoryStoppingPoint('timmy wire');
  return link(editor, from, to, 'wired', 'grey', 'dotted');
}

// ── round R24, slice 4: what a note grows (master-limbs.js) ─────────────────────────────────────────────────────────────

/** A limb between two nodes (master-limbs.js: LIMB): the page's own arrow of that kind, in its colour; one per pair. */
export function limb(editor, from, to, kind) {
  const l = LIMB[kind];
  if (!l || !from || !to || from === to) return null;
  const id = link(editor, from, to, l.kind, l.color, l.dash, { size: l.size, arrowheadEnd: l.head, kind: l.route });
  if (id) faceLimbs(editor);
  return id;
}

/**
 * Every limb leaves and enters by the sides of its two nodes that face each other (master-limbs.js: limbSides), so it runs
 * in the room between them. `placed`: where nodes are about to stand (Tidy's plan, id → { x, y }), read in place of where
 * they stand now. Answers how many ends were turned. (An arrow's end keeps the side it was given when a person then drags a
 * node across: Tidy turns it again.)
 */
export function faceLimbs(editor, placed = null) {
  const boxOf = (id) => { const b = editor.getShapePageBounds(id); const p = placed && placed.get(id); return b ? { x: p ? p.x : b.x, y: p ? p.y : b.y, w: b.w, h: b.h } : null; };
  const turned = [];
  for (const s of editor.getCurrentPageShapes()) {
    if (s.type !== 'arrow' || !s.meta || s.meta.edge !== MASTER_EDGE || s.props.kind !== 'elbow') continue;
    const sides = limbSides(boxOf(s.meta.from), boxOf(s.meta.to));
    if (!sides) continue;
    for (const bound of editor.getBindingsFromShape(s.id, 'arrow')) {
      const want = sides[bound.props.terminal];
      const have = bound.props.normalizedAnchor;
      if (!want || (bound.props.isPrecise && bound.props.snap === 'edge' && have && have.x === want.x && have.y === want.y)) continue;
      turned.push({ id: bound.id, type: 'arrow', props: { normalizedAnchor: { x: want.x, y: want.y }, isPrecise: true, snap: 'edge' } });
    }
  }
  if (turned.length) editor.updateBindings(turned);
  return turned.length;
}

/** A node's limbs of a kind that leave it: the nodes they reach. */
export const limbsFrom = (editor, id, kind) => editor.getCurrentPageShapes().filter((s) => s.type === 'arrow' && s.meta && s.meta.edge === MASTER_EDGE && s.meta.from === id && s.meta.kind === kind).map((s) => s.meta.to);

const HANDS_KEY = 'timmy-app:master-hands';
const readHands = () => { try { const v = JSON.parse(localStorage.getItem(HANDS_KEY) || 'null'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 8) : null; } catch { return null; } };
/**
 * The hands a Branch goes to (ids of master-limbs.js: handsOf), chosen in the dock's Branch menu and kept by this browser;
 * null until a choice was made (master-limbs.js: chosenHands then takes the first hand that can take a task).
 */
export const hands = atom('timmy board: the hands a branch goes to', readHands());
export function setHands(ids) {
  const v = [...new Set((ids || []).filter((x) => typeof x === 'string'))].slice(0, 8);
  hands.set(v);
  try { localStorage.setItem(HANDS_KEY, JSON.stringify(v)); } catch { /* the choice lasts while the page does */ }
}
/**
 * Every hand of this Timmy: the session hands (a terminal in the project folder) and the test hands (the Control Room's
 * harnesses, each on a copy of the project: master-tests.js).
 */
export const allHandsOf = (harnesses, control) => [...handsOf(harnesses), ...testHandsOf(control)];
/** The hands a Branch would go to now: the chosen ones still on this computer, else the first that can take a task. */
export const handsNow = () => { const m = getMaster(); return chosenHands(allHandsOf(m.state && m.state.harnesses, m.control), hands.get()); };

/**
 * A node the person just made is never left off the screen: when one of these is not wholly in view (or sits under the
 * dock), the whole board is brought into view. A board that already shows them keeps its view.
 */
function intoView(editor, ids) {
  const v = editor.getViewportPageBounds();
  const under = FIT_ROOM.bottom / editor.getZoomLevel();
  const out = ids.some((id) => { const b = editor.getShapePageBounds(id); return !!b && (b.x < v.x || b.y < v.y || b.x + b.w > v.x + v.w || b.y + b.h > v.y + v.h - under); });
  if (out) fitBoard(editor);
}

/**
 * Room for what a node grows, away from the trunk (the agent's node): a note left of the agent grows to its left, one right
 * of it to its right, so a limb does not cross the trunk. The first free room beside `b` at its height, then under that,
 * then one column further out.
 */
function roomOutward(editor, b, w, h) {
  const agent = agentNodeOf(editor);
  const a = agent ? editor.getShapePageBounds(agent.id) : null;
  const dir = a && b.x + b.w / 2 < a.x + a.w / 2 ? -1 : 1;
  const start = { x: dir > 0 ? b.x + b.w + GAP * 3 : b.x - GAP * 3 - w, y: b.y };
  const taken = editor.getCurrentPageShapes().filter((x) => x.type !== 'arrow').map((x) => editor.getShapePageBounds(x.id)).filter(Boolean);
  for (let col = 0; col < 6; col++) {
    for (let rowAt = 0; rowAt < 4; rowAt++) {
      const spot = { x: start.x + dir * col * (w + GAP), y: start.y + rowAt * (h + GAP), w, h };
      if (!taken.some((t) => overlaps(spot, t))) return { x: spot.x, y: spot.y };
    }
  }
  return start;
}

/** Types a note into a session that was opened for it, once its program has drawn something (at most six seconds on). */
async function typeBrief(id, text, name) {
  for (let i = 0; i < 12; i++) {
    const r = await readScreen(id, 40);
    if (r && r.ok && typeof r.screen === 'string' && r.screen.trim()) break;
    await new Promise((res) => { setTimeout(res, 500); });
  }
  const sent = await sendTo(id, text, true);
  if (sent && sent.ok) note('ok', `Typed the note into ${name} (${text.length.toLocaleString('en-US')} characters).`);
}

/**
 * Branch: the note is forked to each hand (the chosen ones when none is given). Every hand is a session of the person's own
 * (POST /api/master/sessions): started with the note as its one task where the harness has a one-task form, else opened and
 * the note typed in. Its node stands beside the note, on the side away from the agent, joined to it by a brown limb. A
 * harvested note is not run by the shell hand (master-limbs.js: branchRequest). Answers how many started.
 */
export async function branchNote(editor, noteId, ids = null, agents = false) {
  const shape = editor.getShape(noteId);
  if (!shape || shape.type !== NOTE_SHAPE) return 0;
  const st = getMaster().state;
  const picked = ids && ids.length ? ids : null;
  // (a test hand is one of the Control Room's harnesses: what it finds here is read again when a Branch may go to one)
  if (!getMaster().control || (picked || hands.get() || []).some(isTestHand)) await readControl();
  const all = allHandsOf(st && st.harnesses, getMaster().control);
  const wanted = picked || chosenHands(all, hands.get());
  const chosen = wanted.map((id) => all.find((h) => h.id === id)).filter(Boolean);
  if (!chosen.length) { note('failed', 'Not branched: no hand is chosen. The dock’s Branch menu lists the harnesses on this computer and the shell.'); return 0; }
  let started = 0;
  const made = [];
  for (const hand of chosen) {
    if (hand.way === 'copy') {
      // a test: its plan waits on a TEST node; nothing starts until the person starts it there
      const node = await branchToTest(editor, noteId, hand);
      if (node) { made.push(node); started += 1; }
      continue;
    }
    if (!hand.found) { note('failed', `Not branched to ${hand.id}: its program is not on this computer.`); continue; }
    const plan = branchRequest(hand, shape.props.text, agents, !!(shape.meta && shape.meta.harvest));
    if (plan.error) { note('failed', plan.error); if (plan.skip) continue; break; }
    const before = new Set(shapesOf(editor, SESSION_SHAPE).map((s) => s.id));
    const r = await openSession(plan.req);
    if (!r.ok) continue; // (openSession said the companion's own words in the chat pane)
    const now = getMaster().state;
    const row = (now && Array.isArray(now.sessions) && now.sessions.find((s) => s.id === r.id)) || { id: r.id, harness: plan.req.harness || null, program: plan.req.program ? 'sh' : null, agents: !!agents, state: 'open' };
    const node = ensureSessionNode(editor, row, false);
    const b = editor.getShapePageBounds(noteId);
    if (node && b) {
      editor.run(() => {
        if (!before.has(node.id)) {
          // (beside the note, on the side away from the agent)
          const at = roomOutward(editor, b, SESSION_SIZE.w, SESSION_SIZE.h);
          editor.updateShape({ id: node.id, type: SESSION_SHAPE, x: at.x, y: at.y });
        }
        limb(editor, noteId, node.id, 'branch');
      }, { history: 'ignore' });
      made.push(node.id);
    }
    started += 1;
    const name = hand.id === 'shell' ? 'the shell' : hand.id;
    note('ok', plan.typed ? `Branched the note to ${name}: its terminal is open beside it.`
      : plan.ran ? `Branched the note to ${name}: it runs the note’s ${plan.ran.from === 'block' ? 'first shell block' : 'text'} as one command (/bin/sh -c) beside it.`
        : `Branched the note to ${name}: it runs ${hand.form.replace('{task}', '<the note>')} beside it.`);
    if (plan.typed) typeBrief(r.id, plan.typed, name);
  }
  if (made.length) intoView(editor, made);
  return started;
}

/**
 * Branch to a test hand (master-tests.js): the Control Room is asked for the plan of the note as a task for that harness, on
 * a copy of the project, on a local model. The TEST node stands beside the note with the plan, or with the companion's words
 * for why none was made; nothing is started. Answers the node's id, or null when there was nothing to ask (an empty note,
 * no local model, a harness that is not here).
 */
async function branchToTest(editor, noteId, hand) {
  const shape = editor.getShape(noteId);
  if (!shape) return null;
  if (!hand.found) { note('failed', `Not tested with ${hand.label}: ${hand.needs}.`); return null; }
  const control = getMaster().control;
  const model = testModel(control && control.models, rememberedTestModel());
  const limit = control && control.limit && Number.isInteger(control.limit.default) ? control.limit.default : TEST_LIMIT_MIN;
  const plan = testRequest(hand, shape.props.text, model, limit);
  if (plan.error) { note('failed', plan.error); return null; }
  const b = editor.getShapePageBounds(noteId);
  const at = b ? roomOutward(editor, b, TEST_SIZE.w, TEST_SIZE.h) : placeNear(editor, TEST_SIZE.w, TEST_SIZE.h);
  const id = createShapeId();
  editor.run(() => {
    editor.createShape({ id, type: TEST_SHAPE, x: at.x, y: at.y, props: { ...TEST_SIZE, harness: hand.harness, run: '', task: plan.req.task, model: plan.req.model, title: hand.label }, meta: { test: { limit, from: noteId, proposal: null, refusal: '' } } });
    limb(editor, noteId, id, 'branch');
  }, { history: 'ignore' });
  const ok = await planTestNode(editor, id, plan.req.model);
  if (ok) note('ok', `Planned a test of the note with ${hand.label}, on a copy of the project. Nothing has started: Start on its node is your approval.`);
  return id;
}

/**
 * Harvest a test: its result as a note beside it (master-tests.js: testHarvestText), joined to the test: how it ended, what
 * it changed on its copy, the agent's own last words. Like any harvest it is the person's note then, and the shell hand does
 * not run it. Answers the note's id.
 */
export async function harvestTest(editor, nodeId) {
  const node = editor.getShape(nodeId);
  if (!node || node.type !== TEST_SHAPE) return null;
  const name = `the test of ${node.props.title || node.props.harness || 'a harness'}`;
  const run = node.props.run;
  if (!run) { note('failed', `Nothing to harvest: ${name} has not run.`); return null; }
  await readTest(run);
  const view = testOf(run);
  const text = view && !view.gone ? testHarvestText(view) : '';
  if (!text) { note('failed', view && !view.gone && testLive(view.state) ? `Nothing to harvest yet: ${name} is still running.` : `Nothing to harvest: ${name} left no result here.`); return null; }
  const b = editor.getShapePageBounds(nodeId);
  const size = { w: NOTE_SIZE.w + 60, h: NOTE_SIZE.h + 70 };
  const at = b ? roomOutward(editor, b, size.w, size.h) : { x: 0, y: 0 };
  const made = addNote(editor, at, text);
  editor.run(() => {
    editor.updateShape({ id: made, type: NOTE_SHAPE, props: { ...size }, meta: { harvest: { test: run, name, at: new Date().toISOString() } } });
    limb(editor, nodeId, made, 'harvest');
  }, { history: 'ignore' });
  intoView(editor, [made]);
  note('ok', `Harvested ${name} into a note (${text.length.toLocaleString('en-US')} characters): what it changed on its copy. Add sends it into the workflow.`);
  return made;
}

const ordersOf = (editor) => shapesOf(editor, NOTE_SHAPE).filter((s) => s.meta && s.meta.order).map((s) => ({ id: s.id, order: s.meta.order }));
// (tldraw merges a shape's `meta` key by key, so an order that is taken off is written as null, never left out)
function setOrder(editor, id, patch) {
  const s = editor.getShape(id);
  if (!s) return;
  const order = patch === null ? null : { ...((s.meta && s.meta.order) || {}), ...patch };
  editor.run(() => { editor.updateShape({ id, type: NOTE_SHAPE, meta: { order } }); }, { history: 'ignore' });
}

/** The note whose order is the turn this page runs now (one turn at a time; a page loaded again holds none). */
let ordered = null;
// … and that turn itself, by the one thing that is its alone from the instant it is sent (the store's turn has no id until
// the companion names it): the object its stream is stopped by
let orderedBy = null;
// when this page was loaded: an order that was added before then waited in another visit of the page
const PAGE_BORN = new Date().toISOString();
// the turn after whose bad end a person said "go on" (Add): the line stands still after a turn that was not answered
let goOnAfter = null;
const turnKey = (turn) => (turn ? turn.controller || turn : null);

/**
 * The orders' turn. Called when an order is added and whenever the page's turn or its model route changes (master.jsx).
 * The order that is the running turn learns the turn's id, then how it ended; then, when no turn runs and the last one
 * was answered, the order that has waited longest is sent as the next turn of the conversation (the app's own send: the
 * same conversation, model and receipts as a message typed in the pane). One order per turn; the others stay on the board,
 * in line. After a turn that was not answered the line stands still until a person adds again (master-limbs.js:
 * lineGoesOn), and what an earlier visit of the page left is never sent by this one.
 */
export function runOrders(editor) {
  const app = getState();
  const turn = app.turn;
  const running = !!turn && ['running', 'stopping'].includes(turn.phase);
  const now = () => new Date().toISOString();
  if (ordered) {
    const s = editor.getShape(ordered);
    const order = s && s.meta && s.meta.order;
    if (!order || order.state !== 'sent') { ordered = null; orderedBy = null; }
    // (the page's turn is another one now, sent from another page of the app: how this order's turn ended was not seen here)
    else if (!turn || turn.controller !== orderedBy) { setOrder(editor, ordered, { state: 'unseen', endedAt: now() }); ordered = null; orderedBy = null; }
    else {
      if (turn.id && order.turn !== turn.id) setOrder(editor, ordered, { turn: turn.id });
      if (!running) { setOrder(editor, ordered, { state: orderEndOf(turn) || 'unseen', endedAt: now() }); ordered = null; orderedBy = null; }
    }
  }
  // what an earlier visit of the page left: an order marked sent whose turn this page never ran is UNSEEN (nothing here says
  // how it ended), and one that was still waiting is HELD: this page sends nothing a person did not add in this visit
  const agent = agentNodeOf(editor);
  for (const n of ordersOf(editor)) {
    if (n.order.state === 'sent' && n.id !== ordered) setOrder(editor, n.id, { state: 'unseen' });
    else if (n.order.state === 'queued' && String(n.order.at || '') < PAGE_BORN) {
      setOrder(editor, n.id, { state: 'held' });
      if (agent) editor.run(() => { unlink(editor, n.id, agent.id, 'add'); }, { history: 'ignore' });
    }
  }
  if (running || ordered) return;
  const next = nextOrder(ordersOf(editor));
  if (!next) return;
  // the line goes on by itself only after a turn that was answered: after any other end, the next order waits for a person
  if (!lineGoesOn(turn) && goOnAfter !== turnKey(turn)) {
    const why = lineStopWords(turn);
    if ((editor.getShape(next).meta.order || {}).why !== why) setOrder(editor, next, { why });
    return;
  }
  const ready = !!(app.view && app.view.route && app.view.route.ready);
  if (!ready) { setOrder(editor, next, { why: 'no model is chosen for this project (/model)' }); return; }
  const text = briefOf(editor.getShape(next).props.text);
  if (!text) { setOrder(editor, next, null); return; }
  ordered = next;
  setOrder(editor, next, { state: 'sent', sentAt: now(), why: '', chars: text.length });
  note('ok', 'Added an order to the workflow: it is this turn.');
  sendTurn(text);
  // (the app's send sets the page's turn before it waits for anything; a turn it could not start has no stream to stop)
  const sent = getState().turn;
  orderedBy = sent && sent.controller ? sent.controller : null;
  if (!orderedBy) { setOrder(editor, next, { state: orderEndOf(sent) || 'failed', endedAt: now() }); ordered = null; }
}

/**
 * Add: the note becomes an order of the main workflow. It is joined to the agent by a green limb and takes its place in
 * line; `runOrders` sends it when its turn comes. Answers whether it was added.
 */
export function addOrder(editor, noteId) {
  const shape = editor.getShape(noteId);
  if (!shape || shape.type !== NOTE_SHAPE) return false;
  if (!briefOf(shape.props.text)) { note('failed', 'Not added: write the order first. Add sends what the note says.'); return false; }
  const had = shape.meta && shape.meta.order;
  if (had && had.state === 'sent') return false;
  // Add is a person saying "go": after a turn that was not answered, the line starts again with it. (While a turn runs it
  // says nothing about how that one will end: the line still stands if it then fails or is stopped.)
  const last = getState().turn;
  if (last && !['running', 'stopping'].includes(last.phase)) goOnAfter = turnKey(last);
  if (had && had.state === 'queued') { runOrders(editor); return true; }
  const agent = agentNodeOf(editor);
  editor.run(() => {
    editor.updateShape({ id: noteId, type: NOTE_SHAPE, meta: { ...shape.meta, order: { state: 'queued', at: new Date().toISOString() } } });
    if (agent) limb(editor, noteId, agent.id, 'add');
  }, { history: 'ignore' });
  runOrders(editor);
  const now = editor.getShape(noteId);
  if (now && now.meta.order && now.meta.order.state === 'queued') note('ok', `The order waits on the board: ${orderWords(now.meta.order, orderPlace(ordersOf(editor), noteId))}.`);
  return true;
}

/** An order that still waits is taken back: it is a note again, and its limb to the agent is gone. */
export function takeBackOrder(editor, noteId) {
  const shape = editor.getShape(noteId);
  const order = shape && shape.meta && shape.meta.order;
  if (!order || order.state !== 'queued') return false;
  const agent = agentNodeOf(editor);
  editor.run(() => { if (agent) unlink(editor, noteId, agent.id, 'add'); }, { history: 'ignore' });
  setOrder(editor, noteId, null);
  return true;
}

/**
 * Harvest: a terminal's last screen as a note beside it (master-limbs.js: harvestText), joined to the terminal. The note is
 * the person's like any other: Add sends it into the workflow, Branch hands it to another hand. Answers the note's id.
 */
export async function harvestSession(editor, nodeId) {
  const node = editor.getShape(nodeId);
  if (!node || node.type !== SESSION_SHAPE) return null;
  const id = node.props.session;
  const row = sessionOf(id);
  const kept = getMaster().screens[id];
  let screen = kept && typeof kept.screen === 'string' ? kept.screen : '';
  if (row && (row.state === 'open' || row.state === 'ended')) {
    const r = await readScreen(id, 200);
    if (r && r.ok && typeof r.screen === 'string') screen = r.screen;
  }
  const name = sessionName(row) || node.props.title || 'a terminal';
  const text = harvestText(name, screen);
  if (!text) { note('failed', `Nothing to harvest: ${name}’s screen is empty.`); return null; }
  const b = editor.getShapePageBounds(nodeId);
  const size = { w: NOTE_SIZE.w + 60, h: NOTE_SIZE.h + 70 };
  const at = b ? roomOutward(editor, b, size.w, size.h) : { x: 0, y: 0 };
  const made = addNote(editor, at, text);
  editor.run(() => {
    editor.updateShape({ id: made, type: NOTE_SHAPE, props: { ...size }, meta: { harvest: { session: id, name, at: new Date().toISOString() } } });
    limb(editor, nodeId, made, 'harvest');
  }, { history: 'ignore' });
  intoView(editor, [made]);
  note('ok', `Harvested ${name}’s last screen into a note (${text.length.toLocaleString('en-US')} characters). Add sends it into the workflow.`);
  return made;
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
