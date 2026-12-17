// `timmy session …` (round R22): the verbs, their parser and their runner. Timmy's MCP tools (src/session/mcp.ts)
// turn their arguments into the same argv, so one parser and one runner check both.
import { readFileSync } from 'node:fs';
import { chooseProject } from '../project/index.js';
import { sessionKeyLookup } from '../setup/home-keys.js';
import { ENGINE_INFO, SESSION_ID, SESSION_SCHEMA } from './contract.js';
import { TmuxEngine } from './engines/tmux.js';
import { harnessProfiles } from './harnesses.js';
import { programFound } from './program.js';
import {
  closeSession, endpointRows, interruptSession, keysToSession, listSessions, makePlan, openSession, pendingPlans, planLines, planNotStartable,
  readSession, rememberPlan, sendToSession, showSession, waitSession,
  type PlanRequest, type Said, type SessionOpts,
} from './service.js';

export const SESSION_VERBS = [
  'engines', 'harnesses', 'endpoints', 'plan', 'open', 'pending', 'send', 'keys', 'read', 'wait', 'interrupt', 'ls', 'show', 'close',
] as const;
export type SessionVerb = (typeof SESSION_VERBS)[number];

const USAGE = 'timmy session <engines|harnesses|endpoints|plan|open|pending|send|keys|read|wait|interrupt|ls|show|close> (timmy session --help)';

const PLAN_FLAGS = ['engine', 'harness', 'cwd', 'mode', 'route', 'ttl', 'max-sends', 'allow-agents', 'task'];
/** Which options each verb takes; anything else is refused, never ignored. */
const FLAGS_OF: Record<SessionVerb, string[]> = {
  engines: [], harnesses: [], endpoints: [], pending: [], ls: ['all'],
  plan: PLAN_FLAGS,
  open: [...PLAN_FLAGS, 'approve'],
  send: ['no-enter', 'stdin'],
  keys: [],
  read: ['lines'],
  wait: ['quiet', 'match', 'exit', 'timeout'],
  interrupt: [], show: [], close: [],
};
const VALUE_FLAGS = new Set(['engine', 'harness', 'cwd', 'mode', 'route', 'ttl', 'max-sends', 'task', 'approve', 'lines', 'quiet', 'match', 'timeout', 'project']);
const BOOL_FLAGS = new Set(['allow-agents', 'no-enter', 'stdin', 'exit', 'all', 'json', 'help']);
const NEEDS_ID = new Set<SessionVerb>(['send', 'keys', 'read', 'wait', 'interrupt', 'show', 'close']);
const TAKES_REST = new Set<SessionVerb>(['plan', 'open', 'send', 'keys']);

export interface ParsedSession {
  verb?: SessionVerb;
  id?: string;
  /** words after the verb (and the id) */
  words: string[];
  /** everything after `--`, word for word; null when there was no `--` */
  rest: string[] | null;
  flags: Map<string, string | true>;
  json: boolean;
  help: boolean;
  project?: string;
}

export function sessionHelp(): string {
  return [
    'timmy session: one long-lived program (a harness, a shell, any CLI) that stays open between commands.',
    '',
    '  timmy session engines                      the engines the contract names; this build opens sessions on tmux',
    '  timmy session harnesses                    the harnesses startable by name, and whether each program is on PATH',
    '  timmy session endpoints                    the model endpoints a route can name (never a key)',
    '  timmy session plan  [options] (--harness <id> | -- <program…>)   what would open, and its plan hash. Nothing starts',
    '  timmy session open  [options] (--harness <id> | -- <program…>)   open it',
    '  timmy session pending                      the plans agents asked for, each with the command that approves it',
    '  timmy session send  <id> <text…>           type text, then Enter (--no-enter: no Enter; --stdin: the text is read from stdin)',
    '  timmy session keys  <id> <key…>            press keys by name: Enter Escape Tab Up Down C-c …',
    '  timmy session read  <id> [--lines <n>]     the last lines on its screen (default 40)',
    '  timmy session wait  <id> [--quiet <ms>] [--match <pattern>] [--exit] [--timeout <s>]',
    '                                             until the screen is quiet (default 1500 ms), a pattern shows, or the program ends',
    '  timmy session interrupt <id>               press Ctrl-C in it',
    '  timmy session ls [--all]                   this project\'s sessions (one closed more than a day ago only with --all)',
    '  timmy session show  <id>                   one session: its plan, state, and how to watch it yourself',
    '  timmy session close <id>                   end it and its terminal',
    '',
    'Options for plan and open:',
    '  --engine <id>           tmux (the default, and the only one built)',
    '  --harness <id>          a harness from `timmy session harnesses`; or give any program after --',
    '  --task <text>           give it one task and let it end: the harness\'s one-task form (`timmy session harnesses` shows it),',
    '                          or a program after -- that holds the word {task} once. The text is handed to the program and not kept',
    '  --cwd <folder>          where it starts: the project folder (the default) or one below it',
    '  --route <endpoint>:<model>   point the program at a model: ollama:<model>, openrouter:<id>, venice:<id>, huggingface:<id>',
    '  --allow-agents          callers on Timmy\'s MCP may use this session too',
    '  --ttl <minutes>         how long agents may drive it (default 240; 60 for a plan an agent asks for)',
    '  --max-sends <n>         how many times agents may send (default 50 when agents may use it)',
    '  --approve <token>       an approval for this exact plan (`timmy approve <plan hash>`); a person at the CLI needs none',
    '',
    'Everywhere: --project <folder|name>, --json. Text or a program that starts with a dash goes after --.',
    'Exit codes: 0 done, 1 failed or not yet, 2 usage, 20 refused.',
  ].join('\n');
}

export function parseSessionArgs(argv: string[], o: { json?: boolean } = {}): ParsedSession | { error: string } {
  const p: ParsedSession = { words: [], rest: null, flags: new Map(), json: o.json === true, help: false };
  for (let i = 0; i < argv.length; i++) {
    const w = argv[i]!;
    if (w === '--') { p.rest = argv.slice(i + 1); break; }
    if (w === '-h') { p.help = true; continue; }
    const m = /^--([a-z][a-z-]*)(?:=([\s\S]*))?$/.exec(w);
    if (m) {
      const name = m[1]!;
      const inline = m[2];
      if (BOOL_FLAGS.has(name)) {
        if (inline !== undefined) return { error: `--${name} takes no value. Usage: ${USAGE}` };
        if (name === 'json') p.json = true; else if (name === 'help') p.help = true; else p.flags.set(name, true);
        continue;
      }
      if (!VALUE_FLAGS.has(name)) return { error: `No option --${name}. Usage: ${USAGE}` };
      const v = inline ?? argv[++i];
      if (v === undefined || v === '') return { error: `--${name} needs a value. Usage: ${USAGE}` };
      if (name === 'project') p.project = v; else p.flags.set(name, v);
      continue;
    }
    if (w.startsWith('-') && w.length > 1) return { error: `No option ${w} (text or a program that starts with a dash goes after --). Usage: ${USAGE}` };
    p.words.push(w);
  }
  const verb = p.words.shift();
  if (verb === undefined) { p.help = true; return p; }
  if (!(SESSION_VERBS as readonly string[]).includes(verb)) return { error: `No verb "${verb.slice(0, 40)}". Usage: ${USAGE}` };
  p.verb = verb as SessionVerb;
  if (p.help) return p;

  const allowed = FLAGS_OF[p.verb];
  for (const name of p.flags.keys()) {
    if (!allowed.includes(name)) return { error: `timmy session ${p.verb} takes no --${name}. Usage: ${USAGE}` };
  }
  if (p.rest !== null && !TAKES_REST.has(p.verb)) return { error: `timmy session ${p.verb} takes nothing after --` };

  if (NEEDS_ID.has(p.verb)) {
    const id = p.words.shift();
    if (!id) return { error: `timmy session ${p.verb} needs a session id (timmy session ls lists them)` };
    if (!SESSION_ID.test(id)) return { error: `"${id.slice(0, 40)}" is not a session id (s_ and 8 to 24 letters or digits)` };
    p.id = id;
  }
  if (p.verb === 'send' || p.verb === 'keys') {
    if (p.words.length > 0 && p.rest !== null) return { error: `timmy session ${p.verb}: give the ${p.verb === 'send' ? 'text' : 'keys'} before -- or after it, not both` };
  } else if (p.verb === 'plan' || p.verb === 'open') {
    if (p.words.length > 0) return { error: `Unexpected: ${p.words.join(' ').slice(0, 80)}. A program goes after --: timmy session ${p.verb} -- <program…>` };
  } else if (p.words.length > 0) {
    return { error: `Unexpected: ${p.words.join(' ').slice(0, 80)}. Usage: ${USAGE}` };
  }
  return p;
}

const whole = (p: ParsedSession, name: string): number | undefined | { error: string } => {
  const v = p.flags.get(name);
  if (v === undefined) return undefined;
  const n = Number(v);
  return typeof v === 'string' && /^\d{1,7}$/.test(v) && Number.isInteger(n) ? n : { error: `--${name} is a whole number, not ${String(v).slice(0, 20)}` };
};

const out = (code: number, lines: string[], json: Record<string, unknown>): Said => ({ code, lines, json: { schema: SESSION_SCHEMA, ok: code === 0, ...json } });

export interface SessionDoOpts extends SessionOpts {
  /** where `send --stdin` reads its text (tests) */
  stdin?: () => string;
}

export async function sessionDo(p: ParsedSession, root: string, opts: SessionDoOpts = {}): Promise<Said> {
  const env = opts.env ?? process.env;
  const flag = (name: string): string | undefined => { const v = p.flags.get(name); return typeof v === 'string' ? v : undefined; };

  switch (p.verb) {
    case 'engines': {
      const tmux = (opts.engine ?? new TmuxEngine()).available();
      const rows = ENGINE_INFO.map((e) => ({
        id: e.id, label: e.label, implemented: e.implemented, capabilities: e.capabilities, about: e.about,
        ...(e.id === 'tmux' ? { available: tmux.ok, version: tmux.version ?? null, ...(tmux.ok ? {} : { why: tmux.why }) } : {}),
      }));
      const lines = rows.map((e) => e.implemented
        ? `${e.id.padEnd(11)} built · ${'available' in e && e.available ? `available (${e.version})` : `not available here: ${'why' in e ? e.why : 'unknown'}`} · ${e.capabilities.join(', ')}`
        : `${e.id.padEnd(11)} named only · ${e.about.replace(/^named only\. /, '')}`);
      return out(0, lines, { engines: rows });
    }
    case 'harnesses': {
      const rows = harnessProfiles().map((h) => ({ id: h.id, label: h.label, program: h.program, task: h.task ?? null, evidence: h.evidence, on_path: programFound(h.program[0]!, env, root), about: h.about }));
      const lines = [
        ...rows.map((h) => `${h.id.padEnd(13)} ${h.program.join(' ').padEnd(17)} ${h.on_path ? 'on PATH    ' : 'not on PATH'}  ${h.evidence === 'lane-table' ? "from Timmy's lane table" : 'read from its repository'}${h.task ? `  ·  one task: ${h.task.join(' ')}` : ''}`),
        'On PATH means the program was found, not that it works: nothing here was started. Any other program opens with: timmy session open -- <program…>',
      ];
      return out(0, lines, { harnesses: rows });
    }
    case 'endpoints': {
      const rows = endpointRows(opts.keys ?? env);
      const lines = [
        ...rows.map((e) => `${String(e.id).padEnd(12)} ${String(e.base_url).padEnd(36)} ${e.key_env ? `${e.key_env} ${e.key_set ? 'is set' : 'is not set'}` : 'needs no key'}`),
        'A route is <endpoint>:<model>. It sets OPENAI_BASE_URL, OPENAI_API_BASE, OPENAI_MODEL and OPENAI_API_KEY for the session\'s program; whether a program reads them is its own behavior.',
      ];
      return out(0, lines, { endpoints: rows });
    }
    case 'plan':
    case 'open': {
      const ttl = whole(p, 'ttl');
      if (typeof ttl === 'object') return out(2, [ttl.error], { error: ttl.error });
      const maxSends = whole(p, 'max-sends');
      if (typeof maxSends === 'object') return out(2, [maxSends.error], { error: maxSends.error });
      const req: PlanRequest & { approval?: string } = {
        engine: flag('engine'), harness: flag('harness'), program: p.rest ?? undefined, cwd: flag('cwd'), mode: flag('mode'), route: flag('route'),
        ttl, maxSends, allowAgents: p.flags.get('allow-agents') === true, approval: flag('approve'),
        ...(flag('task') !== undefined ? { task: flag('task') } : {}),
      };
      if (p.verb === 'open') return openSession(req, root, opts);
      const made = makePlan(req, root, opts);
      if ('error' in made) return out(2, [made.error], { error: made.error });
      const byAgent = (opts.by ?? 'person') === 'agent';
      if (byAgent) rememberPlan(root, made.plan, made.hash, opts);
      const approve = `timmy approve ${made.hash}`;
      const notThere = planNotStartable(made.plan, root, opts);
      const lines = [
        ...planLines(made.plan, made.hash),
        ...(notThere ? [`  note     ${notThere}: opening this plan would be refused`] : []),
        byAgent ? `Nothing started. A person approves this plan with: ${approve} (they can read it first: timmy session pending)` : 'Nothing started. Open it with the same options: timmy session open …',
      ];
      return out(0, lines, { plan: made.plan, plan_hash: made.hash, startable: notThere === null, ...(notThere ? { not_startable: notThere } : {}), ...(byAgent ? { approve_command: approve } : {}) });
    }
    case 'pending': {
      const plans = pendingPlans(root);
      const lines = plans.length === 0
        ? ['no plans are waiting for approval in this project']
        : plans.flatMap((q) => [...planLines(q.plan, q.plan_hash), `  asked ${q.asked_at} · approve with: timmy approve ${q.plan_hash}`, '']);
      return out(0, lines, { pending: plans });
    }
    case 'send': {
      const stdin = p.flags.get('stdin') === true;
      const given = p.rest ?? p.words;
      if (stdin && given.length > 0) return out(2, ['timmy session send: give the text, or --stdin, not both'], { error: 'text and --stdin' });
      let text: string;
      if (stdin) {
        try { text = (opts.stdin ?? (() => readFileSync(0, 'utf8')))().replace(/\r\n/g, '\n').replace(/\n+$/, ''); }
        catch { return out(1, ['could not read the text from stdin'], { error: 'stdin unreadable' }); }
      } else text = given.join(' ');
      return sendToSession(p.id!, text, p.flags.get('no-enter') !== true, root, opts);
    }
    case 'keys': return keysToSession(p.id!, p.rest ?? p.words, root, opts);
    case 'read': {
      const lines = whole(p, 'lines');
      if (typeof lines === 'object') return out(2, [lines.error], { error: lines.error });
      return readSession(p.id!, lines ?? 40, root, opts);
    }
    case 'wait': {
      const quiet = whole(p, 'quiet');
      if (typeof quiet === 'object') return out(2, [quiet.error], { error: quiet.error });
      const timeout = whole(p, 'timeout');
      if (typeof timeout === 'object') return out(2, [timeout.error], { error: timeout.error });
      return waitSession(p.id!, { quietMs: quiet, match: flag('match'), exit: p.flags.get('exit') === true, timeoutS: timeout }, root, opts);
    }
    case 'interrupt': return interruptSession(p.id!, root, opts);
    case 'ls': return listSessions(root, opts, p.flags.get('all') === true);
    case 'show': return showSession(p.id!, root, opts);
    case 'close': return closeSession(p.id!, root, opts);
    default: return out(2, [USAGE], { error: 'no verb' });
  }
}

export async function sessionMain(argv: string[], o: { json?: boolean } = {}): Promise<number> {
  const p = parseSessionArgs(argv, o);
  if ('error' in p) {
    process.stderr.write(`${p.error}\n`);
    if (o.json) process.stdout.write(`${JSON.stringify({ schema: SESSION_SCHEMA, ok: false, error: p.error, exit_code: 2 })}\n`);
    return 2;
  }
  if (p.help || !p.verb) {
    process.stdout.write(`${sessionHelp()}\n`);
    return 0;
  }
  let root = process.cwd();
  if (p.project) {
    const chosen = chooseProject(p.project);
    if ('error' in chosen) {
      process.stderr.write(`${chosen.error}\n`);
      return 1;
    }
    root = chosen.root;
  }
  // (round R26) from the terminal too, a route's key is looked up in the keys saved in the Timmy home (the app's Models
  // page, `timmy keys`) when the environment does not set it. The program still gets this environment and its route's
  // variables only: the saved keys of other providers are not handed to it.
  const said = await sessionDo(p, root, { by: 'person', ...(sessionKeyLookup({}, root) as Pick<SessionOpts, 'keys'>) });
  if (p.json) process.stdout.write(`${JSON.stringify({ ...said.json, exit_code: said.code })}\n`);
  else (said.code === 2 ? process.stderr : process.stdout).write(`${said.lines.join('\n')}\n`);
  return said.code;
}
