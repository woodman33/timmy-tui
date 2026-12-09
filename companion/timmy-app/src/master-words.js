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
