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
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendReceipt, type Receipt } from '../utils/receipts.js';

export const MCPC_PIN = '0.6.0';
export const MCPC_VERBS = ['connect', 'close', 'sessions', 'tools', 'call', 'grep'] as const;
export type McpcVerb = (typeof MCPC_VERBS)[number];
export const isMcpcVerb = (s: string | undefined): s is McpcVerb => (MCPC_VERBS as readonly string[]).includes(s ?? '');

export const MCPC_USAGE = [
  'usage: timmy mcp connect <server|config.json:entry> <@session>',
  '       timmy mcp close <@session>',
  '       timmy mcp sessions',
  '       timmy mcp tools <@session>',
  '       timmy mcp call <@session> <tool> [arg:=value ...]   (sealed as a receipt)',
  '       timmy mcp grep <pattern>',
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

export interface McpcResult { exit: number; receipt?: Receipt; error?: string }

/**
 * Run one verb. Everything except `call` hands the terminal straight to mcpc.
 * `call` captures stdout so the result can be hashed, prints it unchanged, and
 * seals one receipt whether the call succeeded or failed.
 */
export function runMcpc(
  verb: McpcVerb,
  rest: string[],
  opts: { env?: NodeJS.ProcessEnv; storeDir?: string; write?: (s: string) => void; timeoutMs?: number } = {},
): McpcResult {
  const plan = planMcpc(verb, rest);
  if ('error' in plan) return { exit: 2, error: plan.error };
  const env = opts.env ?? process.env;
  const { launcher, pinned } = resolveMcpc(env);
  const [bin, ...pre] = launcher;
  const argv = [...pre, ...plan.argv];

  if (!plan.call) {
    const r = spawnSync(bin, argv, { stdio: 'inherit', env });
    if (r.error) return { exit: 127, error: `could not launch mcpc (${launcher.join(' ')}): ${r.error.message}` };
    return { exit: r.status ?? 1 };
  }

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
    via: `mcpc@${mcpcVersion(launcher, pinned)}`,
    spans: [{ name: `${session}.${tool} (mcpc)`, kind: 'execute_tool' }],
    prompt_hash: sha256(JSON.stringify(args)),
    output_sha256: sha256(out),
    ms,
    status: ok ? 'ok' : 'failed',
    ...(ok ? {} : { exit_code: exit, error_class: launched ? 'exec' : 'env' }),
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
