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
