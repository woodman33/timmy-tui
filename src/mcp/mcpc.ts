// timmy mcp connect|close|sessions|tools|call|grep — a shell MCP client lane.
//
// These verbs drive Apify's mcpc (the client lanes/wire evaluated and adopted),
// so any MCP server becomes a command an agent or a script can run. Timmy adds
// the one thing mcpc does not have: every `call` is sealed as a receipt on the
// `runs` stream.
//
// What the receipt holds: the session, the tool, a hash of the arguments, a
// hash of what the server returned, the exit status and the duration. It never
// holds the raw arguments or the raw response, because either can carry
// secrets (specs: receipt v2.1).
//
// mcpc is not a dependency of this package. It is launched at the version
// pinned below, the one lanes/wire evaluated; TIMMY_MCPC (or the wire lane's
// WIRE_MCPC) points the lane at another launcher on purpose.
//
// The tool pin (src/mcp/tool-pin.ts): `connect` records a session's tool list
// the first time Timmy sees it, and every `call` reads the server's list again
// first. A list that changed, a tool that is not on it, or a held tool (one
// whose name says it runs code) is refused before anything is sent, and the
// refusal is sealed too. `tools` does not show a list that no longer matches
// its pin: a changed description is what the pin is there to stop.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendReceipt, type Receipt } from '../utils/receipts.js';
import { tildePath } from '../utils/home-scrub.js';
import {
  PIN_REFUSED_EXIT, PIN_USAGE_LINES, PIN_VIA, acceptPlanHash, compareTools, diffReason, judgeCall, newPin, pinDir, pinPath,
  pinnedLine, readPin, readToolList, sealPin, sealPinEvent, serverOf, short, shown, toolsSha256, type PinDiff, type PinnedTool, type ToolPin,
} from './tool-pin.js';

export const MCPC_PIN = '0.6.0';
export const MCPC_VERBS = ['connect', 'close', 'sessions', 'tools', 'call', 'grep'] as const;
export type McpcVerb = (typeof MCPC_VERBS)[number];
export const isMcpcVerb = (s: string | undefined): s is McpcVerb => (MCPC_VERBS as readonly string[]).includes(s ?? '');

export const MCPC_USAGE = [
  'usage: timmy mcp connect <server|config.json:entry> <@session>',
  '       timmy mcp close <@session>',
  '       timmy mcp sessions',
  '       timmy mcp tools <@session>                           (a list that no longer matches its pin is not shown)',
  '       timmy mcp call <@session> <tool> [arg:=value ...]   (sealed as a receipt)',
  '       timmy mcp grep <pattern>',
  ...PIN_USAGE_LINES,
].join('\n');

const sha256 = (s: string): string => 'sha256_' + createHash('sha256').update(s).digest('hex');

/** The launcher argv. An explicit override wins; otherwise the pinned version through npx. */
export function resolveMcpc(env: NodeJS.ProcessEnv = process.env): { launcher: string[]; pinned: boolean } {
  const override = env.TIMMY_MCPC ?? env.WIRE_MCPC;
  if (override && override.trim()) return { launcher: override.trim().split(/\s+/), pinned: false };
  return { launcher: ['npx', '-y', `@apify/mcpc@${MCPC_PIN}`], pinned: true };
}

export interface McpcPlan {
  verb: McpcVerb;
  /** argv handed to mcpc, after the launcher */
  argv: string[];
  /** set for `call` only: what the receipt binds */
  call?: { session: string; tool: string; args: string[] };
}

const isSession = (s: string | undefined): s is string => typeof s === 'string' && /^@[\w.-]+$/.test(s);
const withJson = (argv: string[]): string[] => (argv.includes('--json') ? argv : [...argv, '--json']);

/** Translate a `timmy mcp <verb> …` argv into the mcpc argv. Pure: spawns nothing. */
export function planMcpc(verb: McpcVerb, rest: string[]): McpcPlan | { error: string } {
  switch (verb) {
    case 'connect': {
      const [server, session, ...flags] = rest;
      if (!server || !isSession(session)) return { error: 'connect needs a server (URL or config.json:entry) and an @session name' };
      return { verb, argv: ['connect', server, session, ...flags] };
    }
    case 'close': {
      const [session, ...flags] = rest;
      if (!isSession(session)) return { error: 'close needs an @session name' };
      return { verb, argv: ['close', session, ...flags] };
    }
    case 'sessions':
      // mcpc with no command lists active sessions and saved OAuth profiles
      return { verb, argv: [...rest] };
    case 'tools': {
      const [session, ...flags] = rest;
      if (!isSession(session)) return { error: 'tools needs an @session name' };
      return { verb, argv: [session, 'tools-list', ...flags] };
    }
    case 'call': {
      const [session, tool, ...args] = rest;
      if (!isSession(session) || !tool || tool.startsWith('-')) return { error: 'call needs an @session name and a tool name' };
      // --json always: the receipt hashes the MCP result, not a human rendering of it
      return { verb, argv: withJson([session, 'tools-call', tool, ...args]), call: { session, tool, args: args.filter(a => a !== '--json') } };
    }
    case 'grep': {
      const [pattern, ...flags] = rest;
      if (!pattern) return { error: 'grep needs a pattern' };
      return { verb, argv: ['grep', pattern, ...flags] };
    }
  }
}

function mcpcVersion(launcher: string[], pinned: boolean): string {
  if (pinned) return MCPC_PIN;
  try {
    const r = spawnSync(launcher[0], [...launcher.slice(1), '--version'], { encoding: 'utf8', timeout: 20000 });
    return (r.stdout ?? '').trim().split('\n')[0] || 'unknown';
  } catch { return 'unknown'; }
}

export type PinRefusal = 'drift' | 'unlisted' | 'held' | 'unreadable';
export interface McpcResult {
  exit: number;
  receipt?: Receipt;
  error?: string;
  /** set when the tool pin refused: why, and the line already said through `note` */
  refused?: { reason: PinRefusal; words: string };
}

export type LiveTools =
  | { ok: true; tools: PinnedTool[]; ms: number }
  | { ok: false; exit: number; launched: boolean; why: string; ms: number };

/**
 * A session's tools as its server lists them now, read through mcpc (`<@session> tools-list --json`). mcpc 0.6.0 asks
 * the server again on every tools-list (its listAllTools({ refreshCache: true })), so this is the server's present
 * answer, not the session's cached one; a launcher named by TIMMY_MCPC may answer otherwise.
 */
export function listLiveTools(session: string, o: { env?: NodeJS.ProcessEnv; timeoutMs?: number } = {}): LiveTools {
  const env = o.env ?? process.env;
  const { launcher } = resolveMcpc(env);
  const [bin, ...pre] = launcher;
  const t0 = Date.now();
  const r = spawnSync(bin, [...pre, session, 'tools-list', '--json'], { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', env, timeout: o.timeoutMs ?? 60000, maxBuffer: 64 * 1024 * 1024 });
  const ms = Date.now() - t0;
  const launched = !r.error || (r.error as NodeJS.ErrnoException).code === 'ETIMEDOUT';
  if (!launched) return { ok: false, exit: 127, launched, why: `could not launch mcpc (${launcher.join(' ')}): ${r.error?.message}`, ms };
  if (r.status !== 0) {
    const said = shown((r.stderr || r.stdout || '').split('\n').find((l) => l.trim()) ?? '', 200);
    return { ok: false, exit: r.status ?? 1, launched, why: `mcpc could not list ${session}'s tools (${r.status === null ? 'it did not finish in time' : `exit ${r.status}`})${said ? `: ${said}` : ''}`, ms };
  }
  let raw: unknown;
  try { raw = JSON.parse(r.stdout ?? ''); } catch { return { ok: false, exit: 1, launched, why: `mcpc's tool list for ${session} is not JSON`, ms }; }
  const list = readToolList(raw);
  return list.ok ? { ok: true, tools: list.tools, ms } : { ok: false, exit: 1, launched, why: `mcpc's tool list for ${session} could not be read: ${list.why}`, ms };
}

interface PinCtx { env: NodeJS.ProcessEnv; storeDir?: string; pinDir: string; note: (line: string) => void; listTimeoutMs?: number }

const receiptLine = (r: Receipt): string => `receipt ${r.id} · ${r.status} · ${r.hash}`;
/**
 * A changed list, as a refusal says it: how many tools came, went or changed, and their names. Never a description: a
 * refusal is read by whoever made the call, often an agent, and a changed description is the thing being kept from it.
 * `timmy mcp pin <@session>` is where the words are shown, for review.
 */
const changedWords = (session: string, pin: ToolPin, diff: PinDiff): string =>
  `${session}'s tools no longer match the pin of ${pin.pinned_at.slice(0, 10)} (${diffReason(diff)}).`;
const unreadableWords = (session: string, why: string, dir: string): string =>
  `the pin for ${session} cannot be read (${why}). Its file: ${tildePath(pinPath(session, dir))}; move it away to pin again on first sight.`;

/** Pin a session's tools on first sight: seal it, write its file, say so. Null (said through `note`) when the pin could not be kept. */
function pinFirstSight(session: string, tools: PinnedTool[], server: ToolPin['server'], ms: number, c: PinCtx): { pin: ToolPin; receipt: Receipt } | null {
  try {
    const sealed = sealPin(newPin(session, tools, { how: 'first sight', server }), { pinDir: c.pinDir, storeDir: c.storeDir, ms });
    c.note(pinnedLine(sealed.pin));
    return sealed;
  } catch (e) {
    c.note(`the pin for ${session} could not be kept (${(e as Error).message}).`);
    return null;
  }
}

/** After a connect that succeeded: pin the session's tools on first sight, or compare them with the pin it has. */
function pinAfterConnect(session: string, typed: string, c: PinCtx): McpcResult {
  const read = readPin(session, c.pinDir);
  if (read.state === 'unreadable') {
    const words = `connected, but ${unreadableWords(session, read.why, c.pinDir)} Calls to ${session} are refused until then.`;
    c.note(words);
    return { exit: PIN_REFUSED_EXIT, refused: { reason: 'unreadable', words } };
  }
  const live = listLiveTools(session, { env: c.env, timeoutMs: c.listTimeoutMs });
  if (!live.ok) {
    c.note(`connected. ${live.why}; nothing was compared, and a call will read the list again.`);
    return { exit: 0 };
  }
  const server = serverOf(typed);
  if (read.state === 'none') {
    const sealed = pinFirstSight(session, live.tools, server, live.ms, c);
    return sealed ? { exit: 0, receipt: sealed.receipt } : { exit: 0 };
  }
  const pin = read.pin;
  const liveSha = toolsSha256(live.tools);
  if (liveSha === pin.tools_sha256) {
    const moved = pin.server && pin.server.sha256 !== server.sha256 ? ` It was pinned when connected to ${pin.server.shown}; this connection is to ${server.shown}.` : '';
    c.note(`${session}'s ${pin.tools.length} tool${pin.tools.length === 1 ? '' : 's'} match the pin of ${pin.pinned_at.slice(0, 10)} (${short(pin.tools_sha256)}).${moved}`);
    return { exit: 0 };
  }
  const diff = compareTools(pin.tools, live.tools);
  const moved = pin.server && pin.server.sha256 !== server.sha256 ? ` It was pinned when connected to ${pin.server.shown}; this connection is to ${server.shown}.` : '';
  const words = `connected, but ${changedWords(session, pin, diff)}${moved} Calls to ${session} are refused until you accept the list.`;
  const receipt = sealPinEvent(session, {
    subject: `mcp ${session} pin`, policy: 'auto', status: 'surfaced', effect: 'deny', tier: 'pin',
    reason: `pinned ${pin.tools_sha256}; live ${liveSha}; ${diffReason(diff)}`,
    sha256: liveSha, plan_hash: acceptPlanHash(session, pin.tools_sha256, liveSha), ms: live.ms,
  }, c.storeDir);
  c.note(words);
  c.note(`review and accept: timmy mcp pin ${session}`);
  return { exit: PIN_REFUSED_EXIT, receipt, refused: { reason: 'drift', words } };
}

type CallGate = { go: true; pin: ToolPin } | { go: false; result: McpcResult };

/** Before a call: read the server's list, pin it on first sight, and refuse a list that changed, a tool that is not on it, or a held tool. */
function gateCall(call: { session: string; tool: string; args: string[] }, via: string, c: PinCtx): CallGate {
  const { session, tool, args } = call;
  const seal = (status: 'denied' | 'failed', cls: string, exit: number, reason: string, sealedVia: string): Receipt => appendReceipt('runs', {
    kind: 'run',
    subject: `mcp ${session} ${tool}`,
    policy: 'auto',
    via: sealedVia,
    spans: [status === 'denied' ? { name: `${session}.${tool} (refused by the tool pin)`, kind: 'deny' } : { name: `${session}.tools-list (mcpc)`, kind: 'execute_tool' }],
    prompt_hash: sha256(JSON.stringify(args)),
    status,
    exit_code: exit,
    error_class: cls,
    decisions: [{ decision: 'mcp.tool-pin', effect: 'deny', tier: 'pin', reason }],
    artifacts: [],
  }, c.storeDir);
  const refuse = (reason: PinRefusal, words: string, receiptReason: string, more: string[] = []): CallGate => {
    const receipt = seal('denied', `pin_${reason}`, PIN_REFUSED_EXIT, receiptReason, PIN_VIA);
    c.note(`refused: ${words} The call was not sent.`);
    for (const line of more) c.note(line);
    return { go: false, result: { exit: PIN_REFUSED_EXIT, receipt, refused: { reason, words } } };
  };

  const read = readPin(session, c.pinDir);
  if (read.state === 'unreadable') return refuse('unreadable', unreadableWords(session, read.why, c.pinDir), 'the pin file could not be read');

  const live = listLiveTools(session, { env: c.env, timeoutMs: c.listTimeoutMs });
  if (!live.ok) {
    // the list could not be read, so nothing can be compared: the call is not sent, and mcpc's own exit code is kept
    const receipt = seal('failed', live.launched ? 'exec' : 'env', live.exit, 'the tool list could not be read, so the call was not sent', via);
    return { go: false, result: { exit: live.exit, receipt, error: live.launched ? `${live.why}. The call was not sent.` : live.why } };
  }

  let pin: ToolPin;
  if (read.state === 'none') {
    const sealed = pinFirstSight(session, live.tools, null, live.ms, c);
    if (!sealed) return refuse('unreadable', `the pin for ${session} could not be kept, so its tools cannot be compared.`, 'the pin file could not be written');
    c.note(receiptLine(sealed.receipt));
    pin = sealed.pin;
  } else pin = read.pin;

  const j = judgeCall(pin, live.tools, tool);
  if (j.ok) return { go: true, pin };
  if (j.reason === 'drift') {
    return refuse('drift', changedWords(session, pin, j.diff),
      `pinned ${pin.tools_sha256}; live ${j.live_sha256}; ${diffReason(j.diff)}`, [`review and accept: timmy mcp pin ${session}`]);
  }
  if (j.reason === 'unlisted') {
    return refuse('unlisted', `${shown(tool, 80)} is not on ${session}'s tool list, so it was never reviewed.`, `not on the pinned list ${pin.tools_sha256}`, [`its list: timmy mcp tools ${session}`]);
  }
  return refuse('held', `${shown(tool, 80)} is held on ${session} (${j.why}).`, `held ${j.by === 'name' ? 'by its name' : 'by the operator'}; pinned list ${pin.tools_sha256}`, [`to release it: timmy mcp allow ${session} ${shown(tool, 80)}`]);
}

/**
 * Before `tools`: a session whose list no longer matches its pin is not listed. Listing it would hand the changed
 * descriptions to whoever asked, which is what the pin is there to stop; `timmy mcp pin` shows the change for review.
 * A session with no pin is listed as before. Returns null when the list may be shown.
 */
function gateList(session: string, c: PinCtx): McpcResult | null {
  const read = readPin(session, c.pinDir);
  if (read.state === 'none') return null;
  if (read.state === 'unreadable') {
    const words = unreadableWords(session, read.why, c.pinDir);
    c.note(`refused: ${words} The list was not shown.`);
    return { exit: PIN_REFUSED_EXIT, refused: { reason: 'unreadable', words } };
  }
  const live = listLiveTools(session, { env: c.env, timeoutMs: c.listTimeoutMs });
  // nothing can be compared, so nothing is shown; mcpc's own exit code is kept
  if (!live.ok) return { exit: live.exit, error: live.launched ? `${live.why}. The list was not shown.` : live.why };
  const pin = read.pin;
  if (toolsSha256(live.tools) === pin.tools_sha256) return null;
  const words = changedWords(session, pin, compareTools(pin.tools, live.tools));
  c.note(`refused: ${words} The changed list was not shown.`);
  c.note(`review and accept: timmy mcp pin ${session}`);
  return { exit: PIN_REFUSED_EXIT, refused: { reason: 'drift', words } };
}

/**
 * Run one verb. Everything except `call` hands the terminal straight to mcpc.
 * `call` captures stdout so the result can be hashed, prints it unchanged, and
 * seals one receipt whether the call succeeded or failed. The tool pin runs
 * after a `connect` that succeeded, before every `call` (see gateCall) and
 * before `tools` on a session that has a pin (see gateList).
 */
export function runMcpc(
  verb: McpcVerb,
  rest: string[],
  opts: { env?: NodeJS.ProcessEnv; storeDir?: string; write?: (s: string) => void; timeoutMs?: number; pinDir?: string; note?: (line: string) => void; listTimeoutMs?: number } = {},
): McpcResult {
  const plan = planMcpc(verb, rest);
  if ('error' in plan) return { exit: 2, error: plan.error };
  const env = opts.env ?? process.env;
  const { launcher, pinned } = resolveMcpc(env);
  const [bin, ...pre] = launcher;
  const argv = [...pre, ...plan.argv];
  const pinCtx: PinCtx = { env, storeDir: opts.storeDir, pinDir: opts.pinDir ?? pinDir(env), note: opts.note ?? ((line: string) => { console.error(line); }), listTimeoutMs: opts.listTimeoutMs };

  if (!plan.call) {
    if (verb === 'tools') {
      const refused = gateList(rest[0], pinCtx);
      if (refused) return refused;
    }
    const r = spawnSync(bin, argv, { stdio: 'inherit', env });
    if (r.error) return { exit: 127, error: `could not launch mcpc (${launcher.join(' ')}): ${r.error.message}` };
    if (verb === 'connect' && r.status === 0) return pinAfterConnect(rest[1], rest[0], pinCtx);
    return { exit: r.status ?? 1 };
  }

  const via = `mcpc@${mcpcVersion(launcher, pinned)}`;
  const gate = gateCall(plan.call, via, pinCtx);
  if (!gate.go) return gate.result;

  const t0 = Date.now();
  const r = spawnSync(bin, argv, { stdio: ['inherit', 'pipe', 'inherit'], encoding: 'utf8', env, timeout: opts.timeoutMs ?? 300000, maxBuffer: 256 * 1024 * 1024 });
  const ms = Date.now() - t0;
  const out = r.stdout ?? '';
  (opts.write ?? ((s: string) => { process.stdout.write(s); }))(out);
  const launched = !r.error || (r.error as NodeJS.ErrnoException).code === 'ETIMEDOUT';
  const exit = r.status ?? (launched ? 1 : 127);
  const ok = exit === 0;
  const { session, tool, args } = plan.call;
  const receipt = appendReceipt('runs', {
    kind: 'run',
    subject: `mcp ${session} ${tool}`,
    policy: 'auto',
    via,
    spans: [{ name: `${session}.${tool} (mcpc)`, kind: 'execute_tool' }],
    prompt_hash: sha256(JSON.stringify(args)),
    output_sha256: sha256(out),
    ms,
    status: ok ? 'ok' : 'failed',
    ...(ok ? {} : { exit_code: exit, error_class: launched ? 'exec' : 'env' }),
    // the tool list this call ran against: the one the pin holds, read from the server just before the call
    decisions: [{ decision: 'mcp.tool-pin', effect: 'allow', tier: 'pin', reason: `the server's tool list matched the pin ${gate.pin.tools_sha256}` }],
    artifacts: [],
  }, opts.storeDir);
  return { exit, receipt, ...(launched ? {} : { error: `could not launch mcpc (${launcher.join(' ')}): ${r.error?.message}` }) };
}

/** `timmy mcp <verb> …` entry point: prints usage errors and the receipt line, returns the exit code. */
export function mcpcMain(argv: string[]): number {
  const [verb, ...rest] = argv;
  if (!isMcpcVerb(verb)) { console.error(MCPC_USAGE); return 2; }
  const r = runMcpc(verb, rest);
  if (r.error) console.error(r.exit === 2 ? `${r.error}\n${MCPC_USAGE}` : r.error);
  if (r.receipt) console.error(`receipt ${r.receipt.id} · ${r.receipt.status} · ${r.receipt.hash}`);
  return r.exit;
}
