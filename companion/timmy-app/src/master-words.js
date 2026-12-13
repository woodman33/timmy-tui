// Round R23 (the operator's order of 2026-12-09, the dual master screen): the Master page's words and its composer's three
// commands, as plain functions with nothing of a page in them (no request, no store), so they are checked by themselves
// (tests/master-words.test.ts). master-store.js gives them to the page.

// ── what a session is, in words ─────────────────────────────────────────────────────────────────────────────────────────────

const secs = (ms) => (ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.round(ms / 60_000)} min`);

/**
 * A session's word, from what was observed: its record's state, and for an open one whether this companion saw its screen
 * change lately. `face` is the AgentConsole's own vocabulary for the same observation (idle · working · stopped · failed).
 */
/** A session's state: its record's once that is no longer open (a kept screen is older than it), else the last screen's. */
export const sessionState = (row, screen) => (row && row.state && row.state !== 'open' ? row.state : (screen && screen.state) || (row && row.state) || null);

export function sessionWord(row, screen) {
  const st = sessionState(row, screen);
  if (!st) return { word: screen && screen.ok === false ? 'not in this project' : 'reading…', face: 'idle', live: false };
  if (st === 'open') {
    const quiet = screen && typeof screen.quiet_ms === 'number' ? screen.quiet_ms + Math.max(0, Date.now() - (screen.at || Date.now())) : null;
    if (quiet === null) return { word: 'open', face: 'idle', live: true };
    return quiet < 2500 ? { word: 'screen changing', face: 'working', live: true } : { word: `quiet ${secs(quiet)}`, face: 'idle', live: true };
  }
  const code = screen && screen.exit_status !== undefined ? screen.exit_status : row ? row.exit_status : undefined;
  if (st === 'ended') return { word: typeof code === 'number' ? `ended (status ${code})` : 'ended', face: typeof code === 'number' && code !== 0 ? 'failed' : 'stopped', live: false };
  if (st === 'lost') return { word: 'terminal gone', face: 'failed', live: false };
  return { word: 'closed', face: 'stopped', live: false };
}

/** What runs in a session, as a short name: its harness, else its program. */
export const sessionName = (row) => (row ? row.harness || row.program || 'program' : 'session');

/** How much an agent may still do in a session, in words; '' for a person's own. */
export function agentRoom(row, now = Date.now()) {
  if (!row || !row.agents) return '';
  const left = typeof row.ttl_minutes === 'number' ? Date.parse(row.opened_at) + row.ttl_minutes * 60_000 - now : null;
  const sends = typeof row.max_sends === 'number' && row.max_sends > 0 ? `${row.sends || 0} of ${row.max_sends} sends used` : `${row.sends || 0} sends`;
  return `${sends}${left === null ? '' : left > 0 ? ` · ${secs(left)} left` : ' · its minutes are over'}`;
}

// ── the composer's three commands ───────────────────────────────────────────────────────────────────────────────────────────

/**
 * A program's words as typed: split at spaces, with "…" and '…' keeping a word with spaces whole (a backslash before a
 * character in "…" or outside quotes keeps that character). Nothing is expanded: this is not a shell, only its quoting.
 */
export function splitWords(text) {
  const words = [];
  let word = '';
  let has = false;
  let quote = '';
  const src = String(text || '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === quote) quote = '';
      else if (c === '\\' && quote === '"' && i + 1 < src.length) { i += 1; word += src[i]; }
      else word += c;
    } else if (c === '"' || c === "'") { quote = c; has = true; }
    else if (c === '\\' && i + 1 < src.length) { i += 1; word += src[i]; has = true; }
    else if (/\s/.test(c)) { if (has || word) { words.push(word); word = ''; has = false; } }
    else word += c;
  }
  if (quote) return { error: `A ${quote} is not closed.` };
  if (has || word) words.push(word);
  return words;
}

/**
 * What a `+` line asks for: `+ <harness> [<endpoint>:<model>] [agents] [sends=<n>] [minutes=<n>]`, `+ shell`, `+ workflow
 * [words]`, or `+ -- <program> [words…]` (any program, as its argv: never a shell string). Answers { kind, … } or { error }.
 */
export function parsePlus(line) {
  const text = String(line || '').trim().replace(/^\+\s*/, '');
  if (!text) return { error: 'Say what to add: + <harness>, + shell, + workflow, or + -- <program>.' };
  const cut = text.indexOf('--');
  const dash = cut >= 0 && (cut === 0 || /\s/.test(text[cut - 1])) && (cut + 2 === text.length || /\s/.test(text[cut + 2]));
  const head = (dash ? text.slice(0, cut) : text).trim().split(/\s+/).filter(Boolean);
  const program = dash ? splitWords(text.slice(cut + 2)) : null;
  if (program && program.error) return { error: program.error };
  if (program && !program.length) return { error: 'After -- comes the program and its words: + -- /bin/sh' };
  const opts = { agents: false };
  const words = [];
  for (const w of head) {
    if (w === 'agents' || w === '--agents') opts.agents = true;
    else if (/^sends=\d{1,5}$/.test(w)) opts.maxSends = Number(w.slice(6));
    else if (/^minutes=\d{1,4}$/.test(w)) opts.ttl = Number(w.slice(8));
    else if (/^[a-z][a-z0-9-]*:.+$/.test(w) && words.length) opts.route = w;
    else words.push(w);
  }
  if (program) return words.length ? { error: 'Say a harness or a program after --, not both.' } : { kind: 'program', program, ...opts };
  const first = (words[0] || '').toLowerCase();
  if (first === 'workflow') return { kind: 'workflow', words: words.slice(1).join(' ') };
  if (first === 'shell') return { kind: 'program', program: ['/bin/sh'], ...opts };
  if (!/^[a-z][a-z0-9-]{0,31}$/.test(first) || words.length > 1) return { error: `Not a harness id: ${words.join(' ').slice(0, 60)}. A program with its own words goes after --.` };
  return { kind: 'harness', harness: first, ...opts };
}

/** The request the companion takes for a parsed `+` line that opens a session. */
/**
 * Whether a session can be opened from this page, and when it cannot, why, in the companion's own words where it gave them
 * (the state of GET /api/master/state): the page belongs to the operator, it is on the computer Timmy runs on, and that
 * computer has tmux.
 */
export function openable(master) {
  if (!master) return { ok: false, why: 'Reading…' };
  if (!master.operator) return { ok: false, why: master.sessionsRefused || 'Sessions are opened only by the operator of this Timmy.' };
  if (!master.here) return { ok: false, why: 'Sessions are opened only from a page on the computer Timmy runs on.' };
  const tmux = Array.isArray(master.engines) ? master.engines.find((e) => e.id === 'tmux') : null;
  if (!tmux) return { ok: false, why: 'This Timmy did not list its tmux engine.' };
  if (!tmux.available) return { ok: false, why: tmux.why || 'tmux is not on this computer.' };
  return { ok: true, why: '' };
}

export const openRequestOf = (p) => ({
  ...(p.kind === 'harness' ? { harness: p.harness } : { program: p.program }),
  ...(p.route ? { route: p.route } : {}), agents: !!p.agents, ...(p.maxSends !== undefined ? { maxSends: p.maxSends } : {}), ...(p.ttl !== undefined ? { ttl: p.ttl } : {}),
});

/**
 * The message a turn is sent with: each attached skill's text between two marked lines, each attached integration as one
 * line, then the person's own words. The marks let the page fold them back into chips when it shows the conversation.
 */
export const ATTACH_OPEN = '⟦attached';
export function composeMessage(message, attached) {
  const parts = [];
  for (const a of attached) {
    if (a.kind === 'skill' && a.text) parts.push(`${ATTACH_OPEN} skill ${a.id} sha256:${String(a.sha256 || '').slice(0, 12)}${a.truncated ? ' cut' : ''}⟧\n${a.text.trim()}\n⟦end skill ${a.id}⟧`);
    else if (a.kind === 'integration') parts.push(`${ATTACH_OPEN} integration ${a.id} state:${a.state || 'unknown'}⟧ ${String(a.how || a.title || a.id).replace(/\s+/g, ' ').slice(0, 300)}`);
  }
  return parts.length ? `${parts.join('\n')}\n\n${message}` : message;
}

/** A sent message, taken apart again: { attached: [{ kind, id, note }], message }. A message with no marks is all message. */
export function splitMessage(text) {
  const src = String(text || '');
  if (!src.startsWith(ATTACH_OPEN)) return { attached: [], message: src };
  const attached = [];
  let rest = src;
  for (let guard = 0; guard < 12 && rest.startsWith(ATTACH_OPEN); guard++) {
    const head = /^⟦attached (skill|integration) (\S+) ([^⟧]*)⟧/.exec(rest);
    if (!head) break;
    if (head[1] === 'skill') {
      const end = `\n⟦end skill ${head[2]}⟧`;
      const at = rest.indexOf(end);
      // the view cuts a long saved message: a skill whose end line is missing was cut there, and the words after it with it
      if (at < 0) return { attached: [...attached, { kind: 'skill', id: head[2], note: head[3] }], message: '', cut: true };
      attached.push({ kind: 'skill', id: head[2], note: head[3] });
      rest = rest.slice(at + end.length).replace(/^\n/, '');
    } else {
      const nl = rest.indexOf('\n');
      attached.push({ kind: 'integration', id: head[2], note: head[3] });
      rest = nl < 0 ? '' : rest.slice(nl + 1);
    }
  }
  return { attached, message: rest.replace(/^\n+/, '') };
}

// ── the run log, per node (round R24, slice 2) ──────────────────────────────────────────────────────────────────────────────
// The rows are the Logs page's own (GET /api/master/log); each carries `ref`: what its record says it is about (a chat step's
// turn, tool and call; a session receipt's session, event and who did it). A node lists the rows that are its own.

const isChat = (r) => !!r && r.source === 'bus' && typeof r.tag === 'string' && r.tag.startsWith('chat.');
/** The session tools' calls show on the sessions (their receipts) and on the plans they asked for, never as a tool node. */
const SESSION_TOOL = /^session_/;

/**
 * The agent's own lines, oldest first: a turn's start and end, a NEEDS YOU and its answer, an error, and each tool call as
 * ONE line that holds its latest state (asked, then ran, failed or refused). `live`: the tool calls of the turn this page
 * runs (its stream), for the ones the log has not listed yet (the log is read about once a second).
 */
export function agentLines(rows, live = []) {
  const lines = [];
  const byCall = new Map();
  for (const r of rows || []) {
    if (!isChat(r)) continue;
    const ref = r.ref || {};
    if (r.tag === 'chat.tool' && ref.call) {
      const had = byCall.get(ref.call);
      if (had) { had.at = r.at; had.status = ref.status || had.status; had.tone = r.tone; continue; }
      const line = { key: r.key, at: r.at, kind: 'tool', tool: ref.tool || '', status: ref.status || '', tone: r.tone, turn: ref.turn || '', call: ref.call };
      byCall.set(ref.call, line);
      lines.push(line);
      continue;
    }
    lines.push({ key: r.key, at: r.at, kind: r.tag.slice(5), words: r.summary, word: r.word, tone: r.tone, turn: ref.turn || '', ...(ref.tool ? { tool: ref.tool } : {}) });
  }
  for (const t of live || []) {
    if (!t || !t.call) continue;
    const had = byCall.get(t.call);
    // (the stream is ahead of the log: a call the log lists as asked may already have run)
    if (had) { if (had.status === 'asked' && t.status && t.status !== 'asked') had.status = t.status; continue; }
    lines.push({ key: `live:${t.call}`, at: '', kind: 'tool', tool: t.name || '', status: t.status || '', tone: 'quiet', turn: '', call: t.call, live: true });
  }
  return lines;
}

/** A session's own lines, oldest first: its receipts in the reading (opened, typed into, keys, interrupt, closed), and by whom. */
export function sessionLines(rows, id) {
  const out = [];
  for (const r of rows || []) {
    const ref = r && r.ref;
    if (!ref || !id || ref.session !== id) continue;
    out.push({ key: r.key, at: r.at, event: ref.event || r.tag, by: ref.by || '', status: ref.status || '', tone: r.tone, hash: r.hash || '' });
  }
  return out;
}

/** Whether the reading holds an agent's own act in a session, sealed as done (a send, keys or an interrupt it made). */
export const agentUsed = (rows, id) => (rows || []).some((r) => r && r.ref && r.ref.session === id && r.ref.by === 'agent' && r.ref.status === 'ok' && ['send', 'keys', 'interrupt'].includes(r.ref.event));

/**
 * The tools the agent called in the reading, besides the session tools: one entry per tool in the order each was first
 * called, with its calls oldest first (each call's latest state). These are the nodes the run adds to the board by itself.
 */
export function toolCalls(rows) {
  const tools = new Map();
  const byCall = new Map();
  for (const r of rows || []) {
    if (!isChat(r) || r.tag !== 'chat.tool') continue;
    const ref = r.ref || {};
    if (!ref.tool || !ref.call || SESSION_TOOL.test(ref.tool)) continue;
    const had = byCall.get(ref.call);
    if (had) { had.at = r.at; had.status = ref.status || had.status; had.tone = r.tone; continue; }
    const call = { key: r.key, call: ref.call, at: r.at, status: ref.status || '', tone: r.tone, turn: ref.turn || '' };
    byCall.set(ref.call, call);
    if (!tools.has(ref.tool)) tools.set(ref.tool, { name: ref.tool, calls: [] });
    tools.get(ref.tool).calls.push(call);
  }
  return [...tools.values()];
}

/** What kind of thing a tool is, by its name: a call out through MCP (a plugin of the agent's), or one of Timmy's own tools. */
export const toolKind = (name) => (/(^|_)mcp(_|$)/.test(String(name || '')) ? 'PLUGIN' : 'TOOL');

/** A tool call's state as the node says it. */
export const callWord = (status) => ({ asked: 'asked', ran: 'ran', failed: 'failed', refused: 'denied' })[status] || status || '—';

/** A session receipt's event as a line says it. */
export function receiptWords(line) {
  const what = ({ open: 'opened', send: 'typed into', keys: 'keys pressed', interrupt: 'interrupted', close: 'closed' })[line.event] || line.event;
  const how = line.status === 'ok' ? '' : line.status === 'denied' ? ' · refused' : line.status ? ` · ${line.status}` : '';
  return `${what}${line.by ? ` by ${line.by === 'agent' ? 'an agent' : 'a person'}` : ''}${how}`;
}

/** A plan an agent asked for, in one line for the conversation. */
export function planWords(p) {
  const name = p.harness || p.program || 'a program';
  const route = p.route ? ` · ${p.route.endpoint}:${p.route.model}` : '';
  return `${name}${route} · ${p.ttl_minutes} minutes, up to ${p.max_sends} sends`;
}

// ── organic LIVE / SPAWN nodes (up to 50, jittered pop, polar/spiral cluster) ───────────────────────────────────────────────

/** Maximum lightweight LIVE nodes kept on the Master board simultaneously (separate from the 12-node TOOL cap). */
export const LIVE_NODES_MAX = 50;
/** Staggered organic pop spawn jitter bounds (milliseconds per incoming agent.start event). */
export const LIVE_SPAWN_JITTER_MIN_MS = 100;
export const LIVE_SPAWN_JITTER_MAX_MS = 300;

const GOLDEN_ANGLE = 2.399963229728653;

/** Random stagger delay in [100, 300] ms for organic "pop" spawning of LIVE nodes. */
export function spawnJitterMs(rng = Math.random) {
  const r = Math.max(0, Math.min(0.999999, Number(rng())));
  return LIVE_SPAWN_JITTER_MIN_MS + Math.floor(r * (LIVE_SPAWN_JITTER_MAX_MS - LIVE_SPAWN_JITTER_MIN_MS + 1));
}

/** Human-readable status word for a LIVE node. */
export const liveStatusWord = (status) => ({
  spawning: 'spawning',
  working: 'working',
  retrying: 'recoding',
  idle: 'idle',
  done: 'done',
  ok: 'idle',
  failed: 'failed',
  error: 'failed',
})[String(status || '').toLowerCase()] || String(status || 'idle');

const LIVE_EVENT_TAGS = new Set(['agent.start', 'agent.done', 'agent.error', 'intent.predict', 'intent.verify', 'intent.recode', 'drop.result']);

/**
 * Normalize a log row (from GET /api/master/log) or raw SSE bus envelope (`{ v: 1, ts, kind, payload }`)
 * into a common event shape for LIVE node derivation.
 */
function normalizeLiveEvent(item) {
  if (!item || typeof item !== 'object') return null;
  // Raw SSE envelope: { v: 1, ts, kind, payload }
  if (typeof item.kind === 'string' && LIVE_EVENT_TAGS.has(item.kind)) {
    const p = item.payload && typeof item.payload === 'object' ? item.payload : {};
    const agentId = String(p.agentId || p.agent || '').trim();
    const runId = String(p.runId || p.run || '').trim();
    if (!agentId && !runId) return null;
    return {
      at: String(item.ts || ''),
      kind: item.kind,
      key: runId || agentId,
      agentId: agentId || runId,
      runId: runId || agentId,
      folder: String(p.folder || p.lane || ''),
      file: String(p.file || ''),
      intentId: String(p.intentId || p.intent || ''),
      passportId: String(p.passportId || ''),
      status: String(p.status || ''),
      passed: typeof p.passed === 'boolean' ? p.passed : null,
      attempt: Number.isInteger(p.attempt) ? p.attempt : null,
      mode: String(p.mode || ''),
      receipt: String(p.receipt || ''),
      summary: String(p.words || p.summary || p.error || p.goal || ''),
    };
  }
  // GET /api/master/log row: { source: 'bus', tag, at, summary, word, ref }
  if (item.source === 'bus' && typeof item.tag === 'string' && LIVE_EVENT_TAGS.has(item.tag)) {
    const ref = item.ref && typeof item.ref === 'object' ? item.ref : {};
    const agentId = String(ref.agent || '').trim();
    const runId = String(ref.run || '').trim();
    if (!agentId && !runId) return null;
    return {
      at: String(item.at || ''),
      kind: item.tag,
      key: runId || agentId,
      agentId: agentId || runId,
      runId: runId || agentId,
      folder: String(ref.folder || ''),
      file: '',
      intentId: String(ref.intent || ''),
      passportId: String(ref.passport || ''),
      status: String(ref.status || item.word || ''),
      passed: item.tag === 'intent.verify' ? (ref.status !== 'failed' && item.tone !== 'failure') : null,
      attempt: Number.isInteger(ref.attempt) ? ref.attempt : null,
      mode: '',
      receipt: String(item.hash || ''),
      summary: String(item.summary || ''),
    };
  }
  return null;
}

const LIFECYCLE_BUCKET = Object.freeze({
  'agent.start': 1,
  'intent.recode': 2,
  'intent.predict': 2,
  'intent.verify': 2,
  'drop.result': 3,
  'agent.done': 4,
  'agent.error': 4,
});

const INTENT_STEP_RANK = Object.freeze({
  'intent.recode': 1,
  'intent.predict': 2,
  'intent.verify': 3,
});

/**
 * Derive lightweight LIVE nodes from both GET /api/master/log rows and live SSE envelopes.
 * Merges and sorts events chronologically (never letting stale retained SSE events rewind a
 * completed/failed run), spawns one LIVE entry per `agent.start`, and caps at `cap` (default 50).
 */
export function liveAgentState(rows = [], liveEvents = [], cap = LIVE_NODES_MAX) {
  const byKey = new Map();
  const ordered = [];
  const rowList = Array.isArray(rows) ? rows : [];
  const sseList = Array.isArray(liveEvents) ? liveEvents : [];
  const normalized = [];
  const rowSigCounts = new Map();
  const firstSeqOfKey = new Map();
  const attemptGroupComplete = new Map();

  const sigOf = (ev, includeAttempt = true) =>
    `${ev.key}\u0000${ev.kind}\u0000${ev.at}\u0000${includeAttempt && ev.attempt !== null ? ev.attempt : ''}`;

  const pushItem = (raw, fromRow) => {
    const ev = normalizeLiveEvent(raw);
    if (!ev) return;
    const parsedMs = Date.parse(ev.at);
    const ms = Number.isFinite(parsedMs) ? parsedMs : null;
    const seq = normalized.length;
    normalized.push({ ev, ms, sortMs: ms === null ? Number.POSITIVE_INFINITY : ms, seq, fromRow });
    if (!firstSeqOfKey.has(ev.key)) firstSeqOfKey.set(ev.key, seq);
    if (fromRow && ev.at) {
      const sig = sigOf(ev, true);
      rowSigCounts.set(sig, (rowSigCounts.get(sig) || 0) + 1);
    }
    if (LIFECYCLE_BUCKET[ev.kind] === 2) {
      const gk = `${ev.key}\u0000${ms === null ? '' : ms}`;
      const prev = attemptGroupComplete.get(gk);
      const hasAttempt = ev.attempt !== null;
      attemptGroupComplete.set(gk, prev === undefined ? hasAttempt : prev && hasAttempt);
    }
  };

  for (let i = 0; i < rowList.length; i += 1) pushItem(rowList[i], true);
  for (let i = 0; i < sseList.length; i += 1) pushItem(sseList[i], false);

  normalized.sort((a, b) => {
    if (a.sortMs !== b.sortMs) return a.sortMs - b.sortMs;
    const ka = firstSeqOfKey.get(a.ev.key);
    const kb = firstSeqOfKey.get(b.ev.key);
    if (ka !== kb) return ka - kb;
    const ba = LIFECYCLE_BUCKET[a.ev.kind] || 0;
    const bb = LIFECYCLE_BUCKET[b.ev.kind] || 0;
    if (ba !== bb) return ba - bb;
    if (ba === 2) {
      const gk = `${a.ev.key}\u0000${a.ms === null ? '' : a.ms}`;
      if (attemptGroupComplete.get(gk)) {
        if (a.ev.attempt !== b.ev.attempt) return a.ev.attempt - b.ev.attempt;
        const sa = INTENT_STEP_RANK[a.ev.kind] || 0;
        const sb = INTENT_STEP_RANK[b.ev.kind] || 0;
        if (sa !== sb) return sa - sb;
      }
    }
    return a.seq - b.seq;
  });

  const seenSse = new Set();
  for (const { ev, ms, fromRow } of normalized) {
    if (!fromRow && ev.at) {
      const exactSig = sigOf(ev, true);
      const exactCount = rowSigCounts.get(exactSig) || 0;
      if (exactCount > 0) {
        rowSigCounts.set(exactSig, exactCount - 1);
        continue;
      }
      if (ev.attempt !== null) {
        const wildcardSig = sigOf(ev, false);
        const wildcardCount = rowSigCounts.get(wildcardSig) || 0;
        if (wildcardCount > 0) {
          rowSigCounts.set(wildcardSig, wildcardCount - 1);
          continue;
        }
      }
      if (ev.attempt !== null || LIFECYCLE_BUCKET[ev.kind] !== 2) {
        if (seenSse.has(exactSig)) continue;
        seenSse.add(exactSig);
      }
    }

    let entry = byKey.get(ev.key);
    if (!entry) {
      // Only spawn a LIVE node when agent.start is observed (or when a direct update arrives for an already-tracked run).
      if (ev.kind !== 'agent.start') continue;
      entry = {
        key: ev.key,
        agentId: ev.agentId,
        runId: ev.runId,
        title: ev.agentId,
        folder: ev.folder,
        file: ev.file,
        intentId: ev.intentId,
        passportId: ev.passportId,
        status: 'working',
        phase: 'working',
        stage: 'start',
        summary: ev.summary || `agent ${ev.agentId} started`,
        receipt: '',
        startedAt: ev.at,
        updatedAt: ev.at,
        _updatedMs: ms,
        _terminal: false,
        steps: 1,
      };
      byKey.set(ev.key, entry);
      ordered.push(entry);
      continue;
    }

    // Never allow a stale or replayed non-terminal event to rewind a completed/errored run.
    const isTerminalEvent = ev.kind === 'agent.done' || ev.kind === 'agent.error';
    if (entry._terminal && !isTerminalEvent) continue;
    if (ms !== null && entry._updatedMs !== null && ms < entry._updatedMs) continue;

    entry.updatedAt = ev.at || entry.updatedAt;
    if (ms !== null) entry._updatedMs = ms;
    if (ev.folder && !entry.folder) entry.folder = ev.folder;
    if (ev.intentId && !entry.intentId) entry.intentId = ev.intentId;
    if (ev.passportId && !entry.passportId) entry.passportId = ev.passportId;
    if (ev.summary) entry.summary = ev.summary;
    if (ev.receipt) entry.receipt = ev.receipt;
    entry.steps += 1;

    switch (ev.kind) {
      case 'agent.start':
        entry.status = 'working';
        entry.phase = 'working';
        entry.stage = 'start';
        break;
      case 'intent.predict':
        entry.status = 'working';
        entry.phase = 'working';
        entry.stage = 'predict';
        break;
      case 'intent.verify':
        entry.stage = 'verify';
        entry.status = ev.passed === false || ev.status === 'failed' ? 'retrying' : 'working';
        entry.phase = 'working';
        break;
      case 'intent.recode':
        entry.stage = 'recode';
        entry.status = 'working';
        entry.phase = 'working';
        break;
      case 'agent.done': {
        const failed = ev.status === 'failed' || ev.status === 'error';
        entry.stage = 'done';
        entry.status = failed ? 'failed' : 'idle';
        entry.phase = failed ? 'failed' : 'idle';
        entry._terminal = true;
        break;
      }
      case 'agent.error':
        entry.stage = 'error';
        entry.status = 'failed';
        entry.phase = 'failed';
        entry._terminal = true;
        break;
      default:
        break;
    }
  }

  const cleaned = ordered.map(({ _updatedMs: _u, _terminal: _t, ...rest }) => rest);
  const limit = Math.max(1, Number(cap) || LIVE_NODES_MAX);
  return cleaned.length > limit ? cleaned.slice(-limit) : cleaned;
}

const boxOverlaps = (a, b, pad) =>
  a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;

/**
 * Organic clustered placement around a gravity center using polar/golden-angle spiral jitter
 * plus mild collision-nudge repulsion (never a rigid row/column grid).
 */
export function organicClusterPlace(existingBounds, size, center = { x: 170, y: 250 }, opts = {}) {
  const taken = Array.isArray(existingBounds) ? existingBounds.filter(Boolean) : [];
  const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;
  const pad = typeof opts.pad === 'number' ? opts.pad : 18;
  const index = typeof opts.index === 'number' ? opts.index : taken.length;
  const baseRadius = typeof opts.baseRadius === 'number' ? opts.baseRadius : Math.max(size.w, size.h) * 1.15;
  const radialStep = typeof opts.radialStep === 'number' ? opts.radialStep : Math.min(size.w, size.h) * 0.92;

  const angleJitter = (rng() - 0.5) * 0.58;
  const radiusJitter = (rng() - 0.5) * 34;
  const angle = index * GOLDEN_ANGLE + angleJitter;
  const radius = Math.max(60, baseRadius + radialStep * Math.sqrt(index + 1) + radiusJitter);

  let x = center.x + Math.cos(angle) * radius - size.w / 2;
  let y = center.y + Math.sin(angle) * radius - size.h / 2;

  // Mild iterative collision nudge away from overlapping neighbors.
  for (let iter = 0; iter < 48; iter += 1) {
    const cand = { x, y, w: size.w, h: size.h };
    const hit = taken.find((t) => boxOverlaps(cand, t, pad));
    if (!hit) break;
    const cx = x + size.w / 2;
    const cy = y + size.h / 2;
    const hx = hit.x + hit.w / 2;
    const hy = hit.y + hit.h / 2;
    let dx = cx - hx;
    let dy = cy - hy;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.001) {
      const nudgeAngle = angle + iter * 0.45;
      dx = Math.cos(nudgeAngle);
      dy = Math.sin(nudgeAngle);
    } else {
      dx /= dist;
      dy /= dist;
    }
    const pushX = (size.w + hit.w) / 2 + pad - Math.abs(cx - hx);
    const pushY = (size.h + hit.h) / 2 + pad - Math.abs(cy - hy);
    const step = Math.max(14, Math.min(pushX, pushY) * 0.65 + 10);
    x += dx * step;
    y += dy * step;
  }

  return { x: Math.round(x), y: Math.round(y) };
}
