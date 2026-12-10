// Round R23 (the operator's order of 2026-12-09, the dual master screen): what the Master page knows about the project's
// sessions, in one small store its two panes read (useMaster) and change only through the actions below. Every fact comes from
// a companion answer named here (GET /api/master/state, a session's /screen, the answers to open / send / keys / interrupt /
// close); nothing is made up on the page. tmux cannot say what a program is doing, so the word for an open session is what was
// OBSERVED of its screen ("screen changing", "quiet 12 s"), never a status the program did not report.
import { useSyncExternalStore } from 'react';
import { getJson, postJson } from './api.js';
import { projectQuery } from './store.js';

const initial = {
  state: null, // GET /api/master/state
  stateAt: null,
  error: '',
  screens: {}, // session id → the last /screen answer, with `at`
  log: [], // this page's own acts, newest last: { at, kind: 'ok' | 'failed' | 'note', words }
  attached: [], // what the next message carries: { kind: 'skill' | 'integration', id, title, … }
  runlog: null, // round R24 (slice 2): GET /api/master/log's rows (the Logs page's own reading), for the nodes' log panes
  runlogError: '',
  inject: { text: '', n: 0 }, // round R24 (slice 3): a line put in the message line from the board (never sent by itself)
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
export function forgetRunLog() { runlogSig = ''; set({ runlog: null, runlogError: '' }); }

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

/** One skill's text (GET /api/master/skills/<id>), for the next message. */
export async function loadSkill(id) { return getJson(`/api/master/skills/${encodeURIComponent(id)}${projectQuery()}`); }

/** What the next message carries; a second attach of the same thing replaces the first. */
/** Adds to what the next message carries (the last four: with each skill cut at 12,000 characters, they fit one turn). */
export function attach(item) { set((s) => ({ attached: [...s.attached.filter((x) => !(x.kind === item.kind && x.id === item.id)), item].slice(-4) })); }
export function detach(kind, id) { set((s) => ({ attached: s.attached.filter((x) => !(x.kind === kind && x.id === id)) })); }
export function clearAttached() { set({ attached: [] }); }

export {
  ATTACH_OPEN, agentLines, agentRoom, agentUsed, callWord, composeMessage, openRequestOf, openable, parsePlus, planWords, receiptWords, sessionLines, sessionName,
  sessionState, sessionWord, splitMessage, splitWords, toolCalls, toolKind,
} from './master-words.js';
