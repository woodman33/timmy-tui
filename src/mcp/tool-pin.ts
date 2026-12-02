// A pin on an MCP server's tool list, for the `timmy mcp` shell client lane (src/mcp/mcpc.ts).
//
// The first time Timmy sees a session's tools it records each tool's name, description and input schema and seals
// their hash (trust on first sight, as ssh does with a host key). Every later `timmy mcp call` reads the server's list
// again and compares:
//
//   - a list that differs from the pin is refused until the operator accepts it (`timmy mcp pin <@session> --accept`);
//   - a tool that is not on the list was never reviewed, so a call of it is refused;
//   - a tool whose name says it runs code (run_python, execute_blender_code, sandbox_exec, …) is held until the
//     operator releases it (`timmy mcp allow`). The operator can hold any other tool too (`timmy mcp hold`).
//
// Accepting a changed list and releasing a held tool each take an operator approval (`timmy approve <planHash>`,
// src/utils/approvals.ts): single-use, expiring, bound to the exact list or tool definition it was minted for.
//
// What the pin covers: each tool's name, description and inputSchema. What it does not cover: a tool's title,
// annotations and output schema, the server's own instructions, prompts and resources, the server's address, and what
// a tool does when it is called. A server that was already hostile at first sight is pinned as it is. The held rule
// reads names only: it is a default, never a judgement of what a tool does, and a tool that runs code under another
// name is not held by it.
//
// This module starts nothing: its caller hands it the live list (src/mcp/mcpc.ts reads it through mcpc). A pin file
// keeps the reviewed definitions so a change can be shown; receipts carry hashes, counts and tool names only.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { timmyHome, type Env } from '../setup/home.js';
import { sanitize } from '../term/sanitize.js';
import { planHashOf } from '../utils/approvals.js';
import { appendReceipt, type Receipt } from '../utils/receipts.js';

export const PIN_USAGE_LINES = [
  '       timmy mcp pin <@session> [--accept [<token>]] [--json]   (the tool list Timmy recorded, against the live one)',
  '       timmy mcp allow <@session> <tool> [<token>]              (release a held tool; needs your approval)',
  '       timmy mcp hold <@session> <tool>                         (hold a tool yourself)',
];

export const PIN_FORMAT = 1;
/** `via` of every receipt the pin seals: never "mcpc@…", so a pin event is not counted as a call handed to mcpc. */
export const PIN_VIA = 'timmy-mcp-pin@1';
/** The exit code of a call or a connect the pin refused: outside mcpc's own 0-4, the usage error 2 and the launch error 127. */
export const PIN_REFUSED_EXIT = 20;

const sha = (s: string): string => 'sha256_' + createHash('sha256').update(s).digest('hex');

/** JSON with every object's keys sorted, so two lists that say the same thing hash the same. Arrays keep their order. */
export function canonJson(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return '[' + v.map(canonJson).join(',') + ']';
  const o = v as Record<string, unknown>;
  return '{' + Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + canonJson(o[k])).join(',') + '}';
}

/** The three fields of a tool the pin covers. */
export interface PinnedTool { name: string; description: string; inputSchema: unknown }

export type ToolList = { ok: true; tools: PinnedTool[] } | { ok: false; why: string };

/**
 * A server's tools/list answer as the pin reads it: mcpc prints the array of tools; an object with `tools` is read
 * too. Sorted by name (two tools of one name by their content), each inputSchema with its keys sorted.
 */
export function readToolList(raw: unknown): ToolList {
  const inner = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as { tools?: unknown }).tools : raw;
  if (!Array.isArray(inner)) return { ok: false, why: 'the answer is not a list of tools' };
  const tools: PinnedTool[] = [];
  for (const t of inner) {
    const o = t as { name?: unknown; description?: unknown; inputSchema?: unknown } | null;
    if (!o || typeof o !== 'object' || typeof o.name !== 'string' || !o.name) return { ok: false, why: 'a tool in the list has no name' };
    tools.push({
      name: o.name,
      description: typeof o.description === 'string' ? o.description : '',
      inputSchema: o.inputSchema === undefined ? null : JSON.parse(canonJson(o.inputSchema)),
    });
  }
  const key = (t: PinnedTool): string => canonJson(t);
  tools.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  return { ok: true, tools };
}

/** The hash a pin seals: over the whole sorted list. */
export const toolsSha256 = (tools: readonly PinnedTool[]): string => sha(canonJson(tools));

const named = (tools: readonly PinnedTool[], name: string): PinnedTool[] => tools.filter((t) => t.name === name);
/** One tool's definition hash (every entry of that name), or null when the list has no such tool. */
export function toolSha256(tools: readonly PinnedTool[], name: string): string | null {
  const entries = named(tools, name);
  return entries.length ? sha(canonJson(entries)) : null;
}

export interface ToolChange {
  name: string;
  /** which of the pinned fields differ */
  parts: Array<'description' | 'input schema'>;
  /** the input schema's arguments (its `properties`) that came, went or changed, when both sides have them */
  args?: { added: string[]; removed: string[]; changed: string[] };
  before: PinnedTool;
  after: PinnedTool;
}
export interface PinDiff {
  same: boolean;
  added: string[];
  removed: string[];
  changed: ToolChange[];
  /** the tools in `added` as the server lists them now: a review shows what each says it does */
  addedTools: PinnedTool[];
}

const props = (schema: unknown): Record<string, unknown> | null => {
  const p = schema && typeof schema === 'object' ? (schema as { properties?: unknown }).properties : null;
  return p && typeof p === 'object' && !Array.isArray(p) ? (p as Record<string, unknown>) : null;
};

/** What differs between the pinned list and the live one, by tool name. */
export function compareTools(pinned: readonly PinnedTool[], live: readonly PinnedTool[]): PinDiff {
  const before = [...new Set(pinned.map((t) => t.name))];
  const after = [...new Set(live.map((t) => t.name))];
  const added = after.filter((n) => !before.includes(n));
  const removed = before.filter((n) => !after.includes(n));
  const changed: ToolChange[] = [];
  for (const name of before) {
    if (!after.includes(name) || toolSha256(pinned, name) === toolSha256(live, name)) continue;
    const a = named(pinned, name); const b = named(live, name);
    const parts: ToolChange['parts'] = [];
    if (canonJson(a.map((t) => t.description)) !== canonJson(b.map((t) => t.description))) parts.push('description');
    if (canonJson(a.map((t) => t.inputSchema)) !== canonJson(b.map((t) => t.inputSchema))) parts.push('input schema');
    const pa = props(a[0].inputSchema); const pb = props(b[0].inputSchema);
    const args = pa && pb && a.length === 1 && b.length === 1
      ? {
        added: Object.keys(pb).filter((k) => !(k in pa)).sort(),
        removed: Object.keys(pa).filter((k) => !(k in pb)).sort(),
        changed: Object.keys(pa).filter((k) => k in pb && canonJson(pa[k]) !== canonJson(pb[k])).sort(),
      }
      : undefined;
    changed.push({ name, parts, ...(args && (args.added.length || args.removed.length || args.changed.length) ? { args } : {}), before: a[0], after: b[0] });
  }
  return { same: toolsSha256(pinned) === toolsSha256(live), added, removed, changed, addedTools: live.filter((t) => added.includes(t.name)) };
}

// ── held by name ───────────────────────────────────────────────────────────────

const RUNS = new Set(['run', 'exec', 'execute', 'eval', 'evaluate']);
const CODE = new Set(['python', 'py', 'code', 'script', 'scripts', 'shell', 'command', 'commands', 'cmd', 'terminal', 'javascript', 'js', 'typescript', 'node', 'sql', 'lua', 'ruby', 'snippet']);
const ALONE = new Set(['exec', 'eval', 'bash', 'zsh', 'sh', 'powershell', 'pwsh', 'osascript', 'applescript', 'repl']);

/** A tool name's words: split at anything that is not a letter or digit, and at a camelCase step. */
export const nameWords = (name: string): string[] =>
  name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/**
 * Why a tool is held by its name alone, or null. Held: a name with a word that means "run this" on its own (exec,
 * eval, bash, osascript, …), or one that pairs a run word (run, execute, evaluate, …) with a code word (python, code,
 * script, command, sql, …). create_story_shell and run_batch are not held: neither pairs the two.
 */
export function heldByName(name: string): string | null {
  const words = nameWords(name);
  const alone = words.find((w) => ALONE.has(w));
  if (alone) return `its name says "${alone}"`;
  const run = words.find((w) => RUNS.has(w));
  const code = words.find((w) => CODE.has(w));
  return run && code ? `its name says "${run}" and "${code}"` : null;
}

// ── the pin file ───────────────────────────────────────────────────────────────

export interface ToolPin {
  v: 1;
  session: string;
  /** what `timmy mcp connect` was given, in its shown form, and the hash of what was typed; null when Timmy did not make the connection */
  server: { shown: string; sha256: string } | null;
  pinned_at: string;
  how: 'first sight' | 'accepted';
  /** the receipt that sealed this pin */
  receipt: string | null;
  tools_sha256: string;
  tools: PinnedTool[];
  /** held tools the operator released, each with the definition hash it was released for (a changed definition is held again) */
  released: Record<string, string>;
  /** tools the operator holds whatever their name says */
  held: string[];
}

export const SESSION_NAME = /^@[\w.-]+$/;
/** Where pins are kept: the Timmy home, since an mcpc session belongs to the person, not to one project. */
export const pinDir = (env: Env = process.env): string => join(timmyHome(env), 'mcp', 'pins');
export const pinPath = (session: string, dir: string): string => join(dir, `${session.replace(/^@/, '')}.json`);

export type PinRead = { state: 'pinned'; pin: ToolPin } | { state: 'none' } | { state: 'unreadable'; why: string };

/** A session's pin. A file that is not a pin, names another session, or whose tools do not match its own hash is unreadable. */
export function readPin(session: string, dir: string): PinRead {
  const file = pinPath(session, dir);
  if (!existsSync(file)) return { state: 'none' };
  let p: ToolPin;
  try { p = JSON.parse(readFileSync(file, 'utf8')) as ToolPin; } catch (e) { return { state: 'unreadable', why: `it is not JSON (${(e as Error).message})` }; }
  if (!p || typeof p !== 'object' || p.v !== PIN_FORMAT) return { state: 'unreadable', why: `it is not a version ${PIN_FORMAT} pin` };
  if (p.session !== session) return { state: 'unreadable', why: 'it names another session' };
  const list = readToolList(p.tools);
  if (!list.ok) return { state: 'unreadable', why: list.why };
  if (toolsSha256(list.tools) !== p.tools_sha256) return { state: 'unreadable', why: 'its tools do not match its own hash' };
  const released = p.released && typeof p.released === 'object' && !Array.isArray(p.released) ? p.released : {};
  const held = Array.isArray(p.held) ? p.held.filter((h): h is string => typeof h === 'string') : [];
  return { state: 'pinned', pin: { ...p, tools: list.tools, released, held } };
}

const tmpOf = (file: string): string => `${file}.${process.pid}.tmp`;

/** Write a pin whole (a temporary file, then a rename), readable by its owner only. */
export function writePin(pin: ToolPin, dir: string): string {
  const file = pinPath(pin.session, dir);
  mkdirSync(dirname(file), { recursive: true });
  const tmp = tmpOf(file);
  writeFileSync(tmp, JSON.stringify(pin, null, 2) + '\n', { mode: 0o600 });
  renameSync(tmp, file);
  return file;
}

/**
 * Seal a pin event, then write the pin it describes. The pin's folder is shown to take the file before anything is
 * sealed, so no receipt says "pinned", "released" or "held" for a pin that could not be written; when sealing fails,
 * nothing is written.
 */
export function sealAndKeep(session: string, dir: string, seal: () => Receipt, pinWith: (receipt: Receipt) => ToolPin): { pin: ToolPin; receipt: Receipt } {
  const file = pinPath(session, dir);
  mkdirSync(dirname(file), { recursive: true });
  const tmp = tmpOf(file);
  writeFileSync(tmp, '', { mode: 0o600 });
  let receipt: Receipt;
  try { receipt = seal(); } catch (e) {
    try { unlinkSync(tmp); } catch { /* nothing to remove */ }
    throw e;
  }
  const pin = pinWith(receipt);
  writePin(pin, dir);
  return { pin, receipt };
}

/** A new pin over `tools`. `receipt` is set by the caller once the pin is sealed. */
export function newPin(session: string, tools: PinnedTool[], o: { how: ToolPin['how']; server?: ToolPin['server']; now?: Date; released?: Record<string, string>; held?: string[] }): ToolPin {
  return {
    v: PIN_FORMAT, session, server: o.server ?? null, pinned_at: (o.now ?? new Date()).toISOString(), how: o.how, receipt: null,
    tools_sha256: toolsSha256(tools), tools, released: o.released ?? {}, held: o.held ?? [],
  };
}

/**
 * The server argument of `timmy mcp connect` as a pin and a line may show it: a URL's scheme and host (never its
 * path, query or userinfo, any of which can carry a key), a config file's base name and entry (never its folder), or a
 * bare host. Anything else is "(a server)".
 */
export function shownServer(typed: string): string {
  const s = typed.trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    try { const u = new URL(s); return u.host ? `${u.protocol}//${u.host}` : '(a server)'; } catch { return '(a server)'; }
  }
  const entry = /^(.*\.json):([^:/\\]+)$/i.exec(s);
  if (entry) return `${entry[1].split(/[\\/]/).pop()}:${entry[2]}`;
  const host = s.split(/[/?#]/)[0];
  return /^[\w.-]+(:\d+)?$/.test(host) ? host : '(a server)';
}

/** The server argument as a pin keeps it: `shown` is safe to print, `sha256` is of what was typed. */
export const serverOf = (typed: string): NonNullable<ToolPin['server']> => ({ shown: shownServer(typed), sha256: sha(typed.trim()) });

// ── held, released ─────────────────────────────────────────────────────────────

export type Hold = { held: false } | { held: true; why: string; by: 'name' | 'operator' };

/** Whether a pinned tool is held now. A release counts only for the definition it was given for. */
export function holdOf(pin: ToolPin, tool: string): Hold {
  const hash = toolSha256(pin.tools, tool);
  if (hash && pin.released[tool] === hash) return { held: false };
  if (pin.held.includes(tool)) return { held: true, why: 'you hold it', by: 'operator' };
  const why = heldByName(tool);
  return why ? { held: true, why, by: 'name' } : { held: false };
}

/** Every pinned tool that is held now, by name order. */
export function heldTools(pin: ToolPin): Array<{ name: string; why: string; by: 'name' | 'operator' }> {
  const out: Array<{ name: string; why: string; by: 'name' | 'operator' }> = [];
  for (const name of [...new Set(pin.tools.map((t) => t.name))]) {
    const h = holdOf(pin, name);
    if (h.held) out.push({ name, why: h.why, by: h.by });
  }
  return out;
}

/** What a pin's releases and holds become over a new list: a release stays only where the tool's definition is unchanged. */
export function carryOver(old: ToolPin, tools: readonly PinnedTool[]): { released: Record<string, string>; held: string[]; withdrawn: string[] } {
  const released: Record<string, string> = {};
  const withdrawn: string[] = [];
  for (const [tool, hash] of Object.entries(old.released)) {
    if (toolSha256(tools, tool) === hash) released[tool] = hash; else withdrawn.push(tool);
  }
  return { released, held: [...old.held], withdrawn: withdrawn.sort() };
}

// ── a call, judged ─────────────────────────────────────────────────────────────

export type CallJudgement =
  | { ok: true }
  | { ok: false; reason: 'drift'; diff: PinDiff; live_sha256: string }
  | { ok: false; reason: 'unlisted' }
  | { ok: false; reason: 'held'; why: string; by: 'name' | 'operator' };

/** May `tool` be called, given the pin and the server's list as it is now? */
export function judgeCall(pin: ToolPin, live: readonly PinnedTool[], tool: string): CallJudgement {
  const liveSha = toolsSha256(live);
  if (liveSha !== pin.tools_sha256) return { ok: false, reason: 'drift', diff: compareTools(pin.tools, live), live_sha256: liveSha };
  if (!pin.tools.some((t) => t.name === tool)) return { ok: false, reason: 'unlisted' };
  const hold = holdOf(pin, tool);
  return hold.held ? { ok: false, reason: 'held', why: hold.why, by: hold.by } : { ok: true };
}

// ── operator approvals ─────────────────────────────────────────────────────────

/** The plan an operator approves to accept a changed list: bound to the pinned hash and the live one. */
export const acceptPlanHash = (session: string, from: string, to: string): string =>
  planHashOf({ action: 'timmy.mcp.pin.accept', session, from, to });
/** The plan an operator approves to release a held tool: bound to that tool's definition. */
export const releasePlanHash = (session: string, tool: string, toolSha: string): string =>
  planHashOf({ action: 'timmy.mcp.tool.release', session, tool, tool_sha256: toolSha });

// ── words ──────────────────────────────────────────────────────────────────────

// Characters that draw as nothing or reorder what is drawn: bidi controls, zero-width marks, tag characters (all of
// Unicode's "format" class) and runs of variation selectors. A description can carry words in them that a person does
// not see and a model reads, so a review shows that they are there instead of dropping them.
const HIDDEN = /\p{Cf}+|[\u{FE00}-\u{FE0F}\u{E0100}-\u{E01EF}]{2,}/gu;
const HAS_HIDDEN = /\p{Cf}|[\u{FE00}-\u{FE0F}\u{E0100}-\u{E01EF}]{2}/u;

/** A server's own text as one line that is safe to draw, uncut: no escape sequences or control characters, hidden characters counted in place. */
const flat = (text: string): string =>
  sanitize(text).replace(HIDDEN, (m) => `⟦${[...m].length} hidden⟧`).replace(/\s+/g, ' ').trim();
/** An index moved back one when it would cut a surrogate pair in two. */
const whole = (t: string, i: number): number =>
  (i > 0 && i < t.length && /[\uD800-\uDBFF]/.test(t[i - 1]) && /[\uDC00-\uDFFF]/.test(t[i]) ? i - 1 : i);
const cut = (t: string, max: number): string => (t.length > max ? `${t.slice(0, whole(t, Math.max(1, max - 1)))}…` : t);

/** A server's own text on one line, safe to draw (see flat), cut at `max`. */
export function shown(text: string, max = 240): string {
  return cut(flat(text), max);
}

/**
 * Two versions of one text, each shown from just before the place they first differ. A long description changed at
 * its end (the usual way to add an instruction) is then shown at the change, not as two identical openings.
 */
export function shownChange(before: string, after: string, clip = 300): { was: string; now: string } {
  const a = flat(before); const b = flat(after);
  if (a === b) {
    const same = '(the same visible text: the change is in spacing or in characters that are not drawn)';
    return { was: same, now: same };
  }
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  const from = whole(a, Math.max(0, p - 40));
  const side = (t: string): string => {
    if (!t) return '(no description)';
    const rest = t.slice(from);
    const end = whole(rest, clip);
    return `${from > 0 ? '…' : ''}${rest.length > clip ? `${rest.slice(0, end)}… (${rest.length - end} more characters)` : rest}`;
  };
  return { was: side(a), now: side(b) };
}

/** The tools whose name, description or input schema carries hidden characters (see HIDDEN). */
export const hiddenIn = (tools: readonly PinnedTool[]): string[] =>
  [...new Set(tools.filter((t) => HAS_HIDDEN.test(canonJson(t))).map((t) => t.name))];

/** JSON that is safe to draw: control and hidden characters written as \\u escapes, which a JSON reader turns back. */
export const drawnJson = (v: unknown): string =>
  JSON.stringify(v, null, 2).replace(/[\u007f-\u009f]|\p{Cf}|[\u{FE00}-\u{FE0F}\u{E0100}-\u{E01EF}]/gu,
    (m) => [...Array(m.length).keys()].map((i) => `\\u${m.charCodeAt(i).toString(16).padStart(4, '0')}`).join(''));
const names = (list: readonly string[], max = 8): string =>
  list.slice(0, max).map((n) => shown(n, 80)).join(', ') + (list.length > max ? `, and ${list.length - max} more` : '');
export const short = (hash: string): string => `${hash.replace(/^sha256_/, '').slice(0, 12)}…`;
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** "1 added, 0 removed, 2 changed" */
export const diffCounts = (d: PinDiff): string => `${d.added.length} added, ${d.removed.length} removed, ${d.changed.length} changed`;

/** A change, in one line for a receipt: counts and tool names, never a description. */
export function diffReason(d: PinDiff): string {
  const parts = [diffCounts(d)];
  if (d.added.length) parts.push(`added: ${names(d.added)}`);
  if (d.removed.length) parts.push(`removed: ${names(d.removed)}`);
  if (d.changed.length) parts.push(`changed: ${names(d.changed.map((c) => c.name))}`);
  return parts.join('; ');
}

/** A tool's argument names (its input schema's `properties`), for a review line. */
export function argNames(tool: PinnedTool, max = 12): string {
  const keys = Object.keys(props(tool.inputSchema) ?? {});
  return keys.length ? keys.slice(0, max).map((k) => shown(k, 40)).join(', ') + (keys.length > max ? `, and ${keys.length - max} more` : '') : '';
}

/**
 * A change, for a person to review: which tools came, went or changed; what each new tool says it does; and each
 * changed description before and after, shown at the change. Every word of a server is drawn through `shown`.
 */
export function diffLines(d: PinDiff, o: { clip?: number } = {}): string[] {
  const clip = o.clip ?? 300;
  const out: string[] = [];
  for (const n of d.added) {
    const t = d.addedTools.find((x) => x.name === n);
    const args = t ? argNames(t) : '';
    out.push(`  added    ${shown(n, 80)}${args ? ` (arguments: ${args})` : ''}`);
    if (t) out.push(`             says: ${shown(t.description, clip) || '(no description)'}`);
  }
  for (const n of d.removed) out.push(`  removed  ${shown(n, 80)}`);
  for (const c of d.changed) {
    const a = c.args ? ` (${[...c.args.added.map((k) => `+${shown(k, 40)}`), ...c.args.removed.map((k) => `-${shown(k, 40)}`), ...c.args.changed.map((k) => `~${shown(k, 40)}`)].join(' ')})` : '';
    out.push(`  changed  ${shown(c.name, 80)}: ${c.parts.map((p) => (p === 'input schema' ? `input schema${a}` : p)).join(', ') || 'its entries'}`);
    if (c.parts.includes('description')) {
      const { was, now } = shownChange(c.before.description, c.after.description, clip);
      out.push(`             was: ${was}`);
      out.push(`             now: ${now}`);
    }
  }
  return out;
}

/** The line a first-sight pin, or an accepted one, is announced with. */
export function pinnedLine(pin: ToolPin): string {
  const held = heldTools(pin);
  const tail = held.length ? ` Held until you release ${held.length === 1 ? 'it' : 'them'}: ${names(held.map((h) => h.name))}.` : '';
  const hidden = hiddenIn(pin.tools);
  const unseen = hidden.length ? ` Hidden characters in: ${names(hidden)} (read ${hidden.length === 1 ? 'it' : 'them'} before you rely on ${hidden.length === 1 ? 'it' : 'them'}: timmy mcp pin ${pin.session} --json).` : '';
  return `${pin.how === 'first sight' ? 'pinned' : 'accepted'} ${plural(pin.tools.length, 'tool')} for ${pin.session}${pin.how === 'first sight' ? ' on first sight' : ''} (${short(pin.tools_sha256)}).${tail}${unseen}`;
}

// ── receipts ───────────────────────────────────────────────────────────────────

export interface PinEvent {
  /** "mcp @session pin", "mcp @session allow <tool>", … */
  subject: string;
  policy: 'auto' | 'human-gated';
  status: 'ok' | 'surfaced';
  effect: 'allow' | 'deny';
  /** who decided: "first sight", "pin" (the rule) or "operator" */
  tier: string;
  /** hashes, counts and tool names only: never a description, an argument or a server's address */
  reason: string;
  /** the hash the event is about: a tool list's, or one tool's definition */
  sha256?: string;
  plan_hash?: string;
  ms?: number;
}

/** Seal one pin event on the `runs` stream (kind "mcp.pin"). */
export function sealPinEvent(session: string, e: PinEvent, storeDir?: string): Receipt {
  return appendReceipt('runs', {
    kind: 'mcp.pin',
    subject: e.subject,
    policy: e.policy,
    via: PIN_VIA,
    spans: [{ name: `${session}.tools-list (mcpc)`, kind: e.effect === 'deny' ? 'deny' : 'execute_tool' }],
    ...(e.sha256 ? { output_sha256: e.sha256 } : {}),
    ...(e.plan_hash ? { plan_hash: e.plan_hash } : {}),
    ...(e.ms === undefined ? {} : { ms: e.ms }),
    status: e.status,
    decisions: [{ decision: 'mcp.tool-pin', effect: e.effect, tier: e.tier, reason: e.reason }],
    artifacts: [],
  }, storeDir);
}

/** Seal a pin (first sight, or accepted by the operator) and write its file with the receipt's id. */
export function sealPin(pin: ToolPin, o: { pinDir: string; storeDir?: string; ms?: number; plan_hash?: string; reason?: string }): { pin: ToolPin; receipt: Receipt } {
  const held = heldTools(pin).map((h) => h.name);
  const hidden = hiddenIn(pin.tools);
  const noted = `${held.length ? `; held: ${names(held)}` : ''}${hidden.length ? `; hidden characters in: ${names(hidden)}` : ''}`;
  return sealAndKeep(pin.session, o.pinDir, () => sealPinEvent(pin.session, {
    subject: `mcp ${pin.session} pin`,
    policy: pin.how === 'accepted' ? 'human-gated' : 'auto',
    status: 'ok', effect: 'allow',
    tier: pin.how === 'accepted' ? 'operator' : 'first sight',
    reason: `${o.reason ?? `${plural(pin.tools.length, 'tool')} pinned on first sight`}${noted}`,
    sha256: pin.tools_sha256,
    ...(o.plan_hash ? { plan_hash: o.plan_hash } : {}),
    ...(o.ms === undefined ? {} : { ms: o.ms }),
  }, o.storeDir), (receipt) => ({ ...pin, receipt: receipt.id }));
}
