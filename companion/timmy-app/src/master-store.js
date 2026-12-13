// Round R23 (the operator's order of 2026-12-09, the dual master screen): what the Master page knows about the project's
// sessions, in one small store its two panes read (useMaster) and change only through the actions below. Every fact comes from
// a companion answer named here (GET /api/master/state, a session's /screen, the answers to open / send / keys / interrupt /
// close); nothing is made up on the page. tmux cannot say what a program is doing, so the word for an open session is what was
// OBSERVED of its screen ("screen changing", "quiet 12 s"), never a status the program did not report.
import { useSyncExternalStore } from 'react';
import { getJson, postJson, streamSse } from './api.js';
import { getState as getApp, projectQuery } from './store.js';
import { permissionWords } from './master-tests.js';

const initial = {
  state: null, // GET /api/master/state
  stateAt: null,
  error: '',
  screens: {}, // session id → the last /screen answer, with `at`
  log: [], // this page's own acts, newest last: { at, kind: 'ok' | 'failed' | 'note', words }
  attached: [], // what the next message carries: { kind: 'skill' | 'integration', id, title, … }
  runlog: null, // round R24 (slice 2): GET /api/master/log's rows (the Logs page's own reading), for the nodes' log panes
  runlogError: '',
  liveEvents: [], // live SSE events from GET /api/master/log/stream ({ v: 1, ts, kind, payload })
  inject: { text: '', n: 0 }, // round R24 (slice 3): a line put in the message line from the board (never sent by itself)
  control: null, // round R24 (slice 5a): GET /api/control/harnesses (the Control Room's harnesses and this machine's local models)
  tests: {}, // round R24 (slice 5a): a Control Room run's id → its last GET /api/control/runs/<id> answer ({ …run, at } or { gone: true, at })
};

let state = initial;
const subs = new Set();
const set = (patch) => { state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) }; for (const fn of subs) fn(); };
export const getMaster = () => state;
const subscribe = (fn) => { subs.add(fn); return () => subs.delete(fn); };
/** The Master page's state, or one slice of it: `useMaster((s) => s.state)`. */
export function useMaster(select = (s) => s) { return useSyncExternalStore(subscribe, () => select(state)); }

const LOG_MAX = 60;
/** One line of this page's own record (what was asked of the companion and what it answered). */
export function note(kind, words) { set((s) => ({ log: [...s.log, { at: new Date().toISOString(), kind, words: String(words || '').slice(0, 600) }].slice(-LOG_MAX) })); }
const wordsOf = (r, what) => r.words || r.error || `${what}: the companion answered ${r.status ?? 'nothing'}.`;
/**
 * Puts a line in the message line, shown and focused, for the person to finish and send: the board's Ask (the picked nodes),
 * a note's Ask, "another program…". Nothing is sent by it.
 */
export function fillComposer(text) { set((s) => ({ inject: { text: String(text ?? ''), n: s.inject.n + 1 } })); }

/** The project's master state, read again. */
export async function refreshMaster() {
  const r = await getJson(`/api/master/state${projectQuery()}`);
  if (r.ok) set({ state: r, stateAt: new Date().toISOString(), error: '' });
  else set({ error: r.error || 'The companion did not answer the Master page’s state.' });
  return r;
}

// ── the run log, for the nodes (round R24, slice 2) ─────────────────────────────────────────────────────────────────────────

const RUNLOG_ROWS = 300;
let runlogSig = '';
/**
 * The project's log, read for the board's nodes: the Logs page's own route and reading. While the store's files have not
 * changed the companion answers "same" and nothing is read again, so the page may ask about once a second.
 */
export async function readRunLog(again = false) {
  const r = await getJson(`/api/master/log?max=${RUNLOG_ROWS}${!again && runlogSig ? `&sig=${encodeURIComponent(runlogSig)}` : ''}${projectQuery('&')}`);
  if (r && r.ok) {
    if (!r.same) { runlogSig = r.sig; set({ runlog: Array.isArray(r.events) ? r.events : [], runlogError: '' }); }
    else if (state.runlogError) set({ runlogError: '' });
  } else if (!state.runlogError) set({ runlogError: (r && r.error) || 'The companion did not answer the log.' });
  return r;
}
/** Another project's rows are never shown as this one's: the reading starts again. */
export function forgetRunLog() { runlogSig = ''; set({ runlog: null, runlogError: '', liveEvents: [] }); }

const LIVE_EVENTS_MAX = 250;
/** Record an incoming SSE blackboard event (`{ v: 1, ts, kind, payload }`) for LIVE node updates. */
export function pushLiveEvent(ev) {
  if (!ev || typeof ev !== 'object' || typeof ev.kind !== 'string') return;
  set((s) => {
    const next = [...s.liveEvents, ev];
    return { liveEvents: next.length > LIVE_EVENTS_MAX ? next.slice(-LIVE_EVENTS_MAX) : next };
  });
}

/**
 * Subscribe to the companion's `/api/master/log/stream` SSE endpoint for real-time blackboard events
 * (`agent.start`, `agent.done`, `agent.error`, `intent.*`, `drop.result`). Reconnects gently on drop.
 */
export function connectMasterLogStream() {
  let stopped = false;
  let controller = null;
  let retryTimer = 0;
  let connectedOnce = false;

  const open = async () => {
    if (stopped) return;
    controller = new AbortController();
    try {
      await streamSse(
        `/api/master/log/stream${projectQuery()}`,
        (name, data) => {
          if (stopped) return;
          if (name === 'ready') {
            if (connectedOnce) void readRunLog(true);
            connectedOnce = true;
          } else if (name === 'log' && data && typeof data === 'object' && typeof data.kind === 'string') {
            pushLiveEvent(data);
          }
        },
        controller.signal,
      );
    } catch { /* aborted or transient disconnect */ }
    if (!stopped) retryTimer = setTimeout(open, 1500);
  };

  void open();
  return {
    stop() {
      stopped = true;
      clearTimeout(retryTimer);
      try { if (controller) controller.abort(); } catch { /* closed */ }
    },
  };
}

// ── a plan an agent asked for (round R24, slice 2) ──────────────────────────────────────────────────────────────────────────

/** Opens the plan as the person's own act (POST /api/master/plans/<hash>/open); the companion's words are said. */
export async function openPlan(hash) {
  const r = await postJson(`/api/master/plans/${encodeURIComponent(hash)}/open${projectQuery()}`, {});
  note(r.ok ? 'ok' : 'failed', wordsOf(r, 'Open'));
  await refreshMaster();
  return r;
}
/** Dismisses the plan: nothing starts, and the agent that asked is told. */
export async function dismissPlan(hash) {
  const r = await postJson(`/api/master/plans/${encodeURIComponent(hash)}/dismiss${projectQuery()}`, {});
  note(r.ok ? 'ok' : 'failed', wordsOf(r, 'Dismiss'));
  await refreshMaster();
  return r;
}

/** A session's row in the last state answer, or null. */
export const sessionOf = (id) => (state.state && Array.isArray(state.state.sessions) ? state.state.sessions.find((s) => s.id === id) || null : null);

/** One session's screen now (the node that shows it asks; the answer is kept for every reader of that session). */
export async function readScreen(id, lines = 120) {
  const q = projectQuery('&');
  const r = await getJson(`/api/master/sessions/${encodeURIComponent(id)}/screen?lines=${lines}${q}`);
  // (a session whose terminal is gone answers no screen: the last one this page read stays, under its new state)
  set((s) => ({ screens: { ...s.screens, [id]: { ...r, ...(r.ok && r.screen === null ? { screen: (s.screens[id] && s.screens[id].screen) || '' } : {}), at: Date.now() } } }));
  return r;
}

/**
 * Opens a session: { harness } or { program: [words…] }, with { route?, agents?, ttl?, maxSends? }. The companion opens it as
 * the person's own (src/session/service.ts), seals it, and answers its id; a refusal is said in the companion's words.
 */
export async function openSession(req) {
  const r = await postJson(`/api/master/sessions${projectQuery()}`, req);
  note(r.ok ? 'ok' : 'failed', wordsOf(r, 'Open'));
  await refreshMaster();
  return r;
}

async function act(id, verb, body, what) {
  const r = await postJson(`/api/master/sessions/${encodeURIComponent(id)}/${verb}${projectQuery()}`, body);
  if (!r.ok || verb !== 'send') note(r.ok ? 'ok' : 'failed', wordsOf(r, what));
  return r;
}
/** Types into a session (Enter after it unless `enter` is false); the screen is read again a moment later. */
export async function sendTo(id, text, enter = true) {
  const r = await act(id, 'send', { text, enter }, 'Send');
  setTimeout(() => { readScreen(id); }, 250);
  return r;
}
export async function pressKeys(id, keys) { const r = await act(id, 'keys', { keys }, 'Keys'); setTimeout(() => { readScreen(id); }, 250); return r; }
export async function interruptSession(id) { const r = await act(id, 'interrupt', {}, 'Interrupt'); setTimeout(() => { readScreen(id); }, 250); return r; }
/** Closes a session. Its terminal is gone then, so nothing is read again: the last screen this page read stays, marked closed. */
export async function closeSession(id) {
  const r = await act(id, 'close', {}, 'Close');
  if (r.ok) set((s) => ({ screens: { ...s.screens, [id]: { ...(s.screens[id] || { ok: true, screen: '' }), state: 'closed', at: Date.now() } } }));
  await refreshMaster();
  return r;
}

// ── tests: the Control Room's runs, for the board's TEST nodes (round R24, slice 5a) ──────────────────────────────────────
//
// A test is a run of the Control Room's own engine (src/companion/control-runs.ts) on a copy of the project. The Master page
// uses that engine's routes as they are: nothing here starts anything the Control Room page could not start, and a refusal is
// said in the companion's own words.

const said = (r, what) => r.error || r.words || `${what}: the companion answered ${r.status ?? 'nothing'}.`;
/**
 * The Control Room's harnesses here (found or what each needs) and this machine's local models, read again. That answer
 * asks this computer's Ollama for its models, so it is asked for only when the person has said Timmy may look for models on
 * this computer (the app's own question, answered on the Models page: store.js localPermission). Without that answer nothing
 * is requested, and the answer kept says why no test can be planned.
 */
export async function readControl() {
  const permission = getApp().localPermission;
  if (permission !== 'granted') {
    const r = { ok: false, permission, error: permissionWords(permission) };
    set({ control: r });
    return r;
  }
  const r = await getJson(`/api/control/harnesses${projectQuery()}`);
  set({ control: r });
  return r;
}
const keepTest = (run) => { if (run && run.id) set((s) => ({ tests: { ...s.tests, [run.id]: { ...run, at: Date.now() } } })); };
/** A test's plan (POST /api/control/propose): the adapter's own plan, checked; nothing is written or started. */
export async function proposeTest(req) { return postJson(`/api/control/propose${projectQuery()}`, req); }
/** Approve and start (POST /api/control/runs): the person's press on the node. The proposal is used once. */
export async function startTest(proposal) {
  const r = await postJson(`/api/control/runs${projectQuery()}`, { proposal });
  if (r.ok && r.run) keepTest(r.run);
  note(r.ok ? 'ok' : 'failed', r.ok && r.run ? `Started the test: ${r.run.title || r.run.harness} on a copy of the project (run ${r.run.id}). The project itself is not changed.` : said(r, 'Start'));
  return r;
}
/** One run, read again (its log's last lines while it runs; its end, result and receipt after). */
export async function readTest(id) {
  const r = await getJson(`/api/control/runs/${encodeURIComponent(id)}${projectQuery()}`);
  if (r.ok && r.run) keepTest(r.run);
  else if (r.status === 404) set((s) => ({ tests: { ...s.tests, [id]: { gone: true, at: Date.now() } } }));
  return r;
}
/** Stop (act's own stop path), or Recover an interrupted run; the run is read again. */
export async function stopTest(id) {
  const r = await postJson(`/api/control/runs/${encodeURIComponent(id)}/stop${projectQuery()}`, {});
  note(r.ok ? 'ok' : 'failed', r.ok ? `Asked the test to stop (run ${id}).` : said(r, 'Stop'));
  await readTest(id);
  return r;
}
export async function recoverTest(id) {
  const r = await postJson(`/api/control/runs/${encodeURIComponent(id)}/recover${projectQuery()}`, {});
  note(r.ok ? 'ok' : 'failed', r.ok ? `Recovered the test’s run (${id}): what it left was settled.` : said(r, 'Recover'));
  await readTest(id);
  return r;
}
/** A run's last answer here, or null. */
export const testOf = (id) => (id && state.tests[id]) || null;

/** One skill's text (GET /api/master/skills/<id>), for the next message. */
export async function loadSkill(id) { return getJson(`/api/master/skills/${encodeURIComponent(id)}${projectQuery()}`); }

/** What the next message carries; a second attach of the same thing replaces the first. */
/** Adds to what the next message carries (the last four: with each skill cut at 12,000 characters, they fit one turn). */
export function attach(item) { set((s) => ({ attached: [...s.attached.filter((x) => !(x.kind === item.kind && x.id === item.id)), item].slice(-4) })); }
export function detach(kind, id) { set((s) => ({ attached: s.attached.filter((x) => !(x.kind === kind && x.id === id)) })); }
export function clearAttached() { set({ attached: [] }); }

export {
  ATTACH_OPEN, LIVE_NODES_MAX, LIVE_SPAWN_JITTER_MAX_MS, LIVE_SPAWN_JITTER_MIN_MS, agentLines, agentRoom, agentUsed, callWord, composeMessage, liveAgentState, liveStatusWord, openRequestOf, openable, organicClusterPlace, parsePlus, planWords, receiptWords, sessionLines, sessionName,
  sessionState, sessionWord, spawnJitterMs, splitMessage, splitWords, toolCalls, toolKind,
} from './master-words.js';
