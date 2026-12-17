// Sessions (round R22): open, send, keys, read, wait, interrupt, list, show, close. One implementation for the
// CLI (`timmy session …`) and for Timmy's MCP (`timmy_session_*`), so both are checked by the same code.
//
// Who may do what:
//   - A person at the CLI opens and uses sessions freely. `--allow-agents` at open lets callers on Timmy's MCP use
//     that session too.
//   - An agent (a caller on Timmy's MCP) may open a session only with an approval token a person minted for that
//     exact plan (`timmy approve <planHash>`): the engine, the program, the folder, the mode, the model route, how
//     long it may drive the session and how many times it may send. It may use only sessions open to agents.
//   - Round R24 (slice 2): an agent in the chat may ASK for a session (proposeSession): the plan is checked and kept, and
//     nothing starts. A person opens that exact plan as their own act (openPlan: the Master page's node, or the same
//     `timmy session open …`), or dismisses it (dismissPlan). So a model's words still never start a program.
// Every open, send, keys, interrupt and close seals a receipt of what happened, and every refusal seals one too.
// A receipt holds the hash and size of what was typed, never the text, and the names of the variables set for a
// route, never a value.
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { appendReceipt, type ReceiptInput } from '../utils/receipts.js';
import { consumeApproval } from '../utils/approvals.js';
import { LANE_HELPERS_WORDS } from '../agent/lane-server.js';
import { projectId } from '../project/index.js';
import {
  ENGINES, MODES, SESSION_ID, HARNESS_ID, SESSION_REFUSED_EXIT, SESSION_SCHEMA, SESSION_VIA,
  SENDS_DEFAULT_AGENT, SENDS_MAX, TASK_MAX, TTL_DEFAULT_AGENT, TTL_DEFAULT_PERSON, TTL_MAX,
  engineInfo, sessionPlanHash, shown,
  type EngineId, type SessionMode, type SessionPlan, type SessionRecord,
} from './contract.js';
import type { SessionEngine } from './engine.js';
import { TmuxEngine } from './engines/tmux.js';
import { TASK_WORD, harnessProfile } from './harnesses.js';
import { ENDPOINTS, endpointFor, parseRoute, routeEnv } from './routes.js';

export { shown };

export interface SessionOpts {
  by?: 'person' | 'agent';
  /** the engine to use instead of the plan's own (tests) */
  engine?: SessionEngine;
  consume?: (token: string, planHash: string) => { ok: boolean; note?: string };
  /** where receipts go instead of the project's store (tests, exercises) */
  storeDir?: string;
  env?: NodeJS.ProcessEnv;
  /**
   * Where a route's own key is looked up (round R26): the environment with the keys saved in the Timmy home that it does not
   * set (src/setup/home-keys.ts savedKeysFor). It is read for the route's variables and for saying which keys are set, and
   * is NEVER handed to a program: a session's program gets `env` and its route's variables, so a key saved for one
   * provider is not readable by a program that runs on another. Absent: `env` is where a route's key is looked up.
   */
  keys?: NodeJS.ProcessEnv;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export interface Said { code: number; lines: string[]; json: Record<string, unknown> }

export interface PlanRequest {
  engine?: string;
  harness?: string;
  program?: string[];
  cwd?: string;
  mode?: string;
  route?: string;
  ttl?: number;
  maxSends?: number;
  allowAgents?: boolean;
  /**
   * One task for the program (round R24, slice 4): the harness's one-task form is started with this text in the place of
   * its `{task}` word, or a program given after -- that holds that word once. A person's to give; kept nowhere.
   */
  task?: string;
}

export interface WaitRequest { quietMs?: number; match?: string; exit?: boolean; timeoutS?: number }

const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');
const said = (code: number, lines: string[], json: Record<string, unknown>): Said => ({ code, lines, json: { schema: SESSION_SCHEMA, ok: code === 0, ...json } });
const firstLine = (e: unknown): string => String((e as { stderr?: unknown })?.stderr || (e as Error)?.message || e).trim().split('\n')[0]!.slice(0, 200);

export const sessionsDir = (root: string): string => join(root, '.timmy', 'sessions');
const recordPath = (root: string, id: string): string => join(sessionsDir(root), `${id}.json`);

function writeRecord(root: string, rec: SessionRecord): void {
  mkdirSync(sessionsDir(root), { recursive: true, mode: 0o700 });
  const file = recordPath(root, rec.id);
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(rec, null, 2), { mode: 0o600 });
  renameSync(tmp, file);
}

function readRecord(root: string, id: string): SessionRecord | undefined {
  if (!SESSION_ID.test(id)) return undefined;
  try {
    const rec = JSON.parse(readFileSync(recordPath(root, id), 'utf8')) as SessionRecord;
    return rec && rec.schema === SESSION_SCHEMA && rec.id === id ? rec : undefined;
  } catch { return undefined; }
}

function engineOf(id: EngineId, opts: SessionOpts): SessionEngine | undefined {
  if (opts.engine) return opts.engine;
  return id === 'tmux' ? new TmuxEngine() : undefined;
}

/** The plan a request stands for, or why it is not one. */
export function makePlan(req: PlanRequest, root: string, opts: SessionOpts = {}): { plan: SessionPlan; hash: string } | { error: string } {
  const by = opts.by ?? 'person';
  const engine = req.engine ?? 'tmux';
  if (!(ENGINES as readonly string[]).includes(engine)) return { error: `no engine "${engine.slice(0, 40)}": the contract names ${ENGINES.join(', ')}` };

  let harness: string | null = null;
  let program: string[];
  if (req.harness !== undefined) {
    if (req.program && req.program.length > 0) return { error: 'say --harness <id> or a program after --, not both' };
    if (!HARNESS_ID.test(req.harness)) return { error: 'a harness id is lowercase letters, digits and dashes' };
    const profile = harnessProfile(req.harness);
    if (!profile) return { error: `no harness "${req.harness}" in this build (timmy session harnesses lists them); any program can be given after --` };
    harness = profile.id;
    if (req.task !== undefined && !profile.task) return { error: `${profile.id} has no one-task form in Timmy's tables: open it (timmy session open --harness ${profile.id}) and type the task in` };
    program = [...(req.task !== undefined ? profile.task! : profile.program)];
  } else if (req.program && req.program.length > 0) {
    program = [...req.program];
  } else {
    return { error: 'say what to open: --harness <id>, or a program after -- (for example: timmy session open -- /bin/sh)' };
  }
  if (program.length > 64 || program.some((a) => typeof a !== 'string' || a.length > 4096 || a.includes('\u0000')) || !program[0]) {
    return { error: 'a program is 1 to 64 words of at most 4096 characters each' };
  }
  // the engine starts it through `env`, which would read a leading dash as its own option and an = as a variable
  if (program[0].startsWith('-') || program[0].includes('=')) return { error: 'a program is named by its command or its path: its first word cannot start with a dash or hold an = sign' };

  // round R24 (slice 4): one task. The plan keeps the one-task form with its {task} word in place and the task's size and
  // hash; the text goes to the program when it starts (openSession) and Timmy keeps it nowhere.
  let task: SessionPlan['task'];
  if (req.task !== undefined) {
    if (by === 'agent') return { error: 'a task is a person\'s to give: an agent asks for a session with no task, and types into it once a person has opened it to agents' };
    const text = typeof req.task === 'string' ? req.task.trim() : '';
    if (!text) return { error: 'the task is empty: say what the program is to do' };
    if (text.length > TASK_MAX || text.includes('\u0000')) return { error: `a task is at most ${TASK_MAX} characters` };
    if (program.filter((w) => w === TASK_WORD).length !== 1) return { error: `a program that takes a task holds the word ${TASK_WORD} once, where the task goes (for example: -- /bin/sh -c '${TASK_WORD}')` };
    if (program[0] === TASK_WORD) return { error: 'the task is not the program: the first word names what is started' };
    task = { sha256: sha256(text), chars: text.length };
  }

  let rootReal: string;
  let cwdReal: string;
  try {
    rootReal = realpathSync(root);
    cwdReal = realpathSync(resolve(rootReal, req.cwd ?? '.'));
  } catch { return { error: `no such folder: ${String(req.cwd ?? '.').slice(0, 120)}` }; }
  const rel = relative(rootReal, cwdReal);
  if (rel.startsWith('..') || isAbsolute(rel)) return { error: 'a session starts inside its project: --cwd must be the project folder or one below it' };
  const cwd = rel === '' ? '.' : rel.split(sep).join('/');

  const mode = (req.mode ?? 'write') as SessionMode;
  if (!(MODES as readonly string[]).includes(mode)) return { error: `--mode is ${MODES.join(' or ')}` };

  let route: SessionPlan['route'] = null;
  if (req.route !== undefined) {
    const r = parseRoute(req.route);
    if ('error' in r) return { error: r.error };
    route = r;
  }

  const agents = by === 'agent' ? true : Boolean(req.allowAgents);
  const ttl = req.ttl ?? (by === 'agent' ? TTL_DEFAULT_AGENT : TTL_DEFAULT_PERSON);
  if (!Number.isInteger(ttl) || ttl < 1 || ttl > TTL_MAX) return { error: `--ttl is whole minutes from 1 to ${TTL_MAX}` };
  const maxSends = req.maxSends ?? (agents ? SENDS_DEFAULT_AGENT : 0);
  if (!Number.isInteger(maxSends) || maxSends < 0 || maxSends > SENDS_MAX) return { error: `--max-sends is a whole number from 0 to ${SENDS_MAX}` };
  if (by === 'agent' && maxSends === 0) return { error: `an agent's plan needs a send limit from 1 to ${SENDS_MAX}` };

  const plan: SessionPlan = { schema: SESSION_SCHEMA, engine: engine as EngineId, harness, program, cwd, mode, route, ttl_minutes: ttl, max_sends: maxSends, agents, ...(task ? { task } : {}) };
  return { plan, hash: sessionPlanHash(plan) };
}

/** Why opening this plan would be refused before anything starts (its program is not there), or null. */
export function planNotStartable(plan: SessionPlan, root: string, opts: SessionOpts = {}): string | null {
  const engine = engineOf(plan.engine, opts);
  if (!engine?.preflight) return null;
  try { return engine.preflight({ program: plan.program, cwd: resolve(realpathSync(root), plan.cwd), env: opts.env ?? process.env }); } catch { return null; }
}

const programWords = (plan: SessionPlan): string => plan.harness ?? plan.program[0]!.split('/').pop()!;

export function planLines(plan: SessionPlan, hash: string): string[] {
  const route = plan.route ? `${shown(plan.route.endpoint)}:${shown(plan.route.model)}` : 'none (the program uses its own model settings)';
  const argv = plan.program.map(shown).join(' ');
  return [
    `plan ${hash}`,
    `  engine   ${plan.engine}`,
    `  program  ${plan.harness ? `${plan.harness} (${argv})` : argv}`,
    `  folder   ${shown(plan.cwd)}`,
    `  mode     ${plan.mode}`,
    `  route    ${route}`,
    `  agents   ${plan.agents ? `may use it for ${plan.ttl_minutes} minutes, up to ${plan.max_sends} sends` : 'may not use it'}`,
    ...(plan.task ? [`  task     ${plan.task.chars} characters · sha256 ${plan.task.sha256.slice(0, 12)} (given where ${TASK_WORD} stands; the text is not kept)`] : []),
  ];
}

function sealEvent(root: string, opts: SessionOpts, e: {
  event: string; plan: SessionPlan; hash: string; id?: string; status: 'ok' | 'failed' | 'denied';
  more?: Record<string, unknown>; errorClass?: string; exitCode?: number; reason?: string;
}): string {
  const by = opts.by ?? 'person';
  const input = {
    kind: 'session',
    project: basename(root),
    project_id: projectId(root),
    subject: `session.${e.event} · ${e.id ?? 'not opened'} · ${shown(programWords(e.plan))}`,
    policy: 'human-gated',
    status: e.status,
    via: SESSION_VIA,
    plan_hash: e.hash,
    ...(e.plan.route ? { model_requested: e.plan.route.model } : {}),
    ...(e.errorClass ? { error_class: e.errorClass } : {}),
    ...(e.exitCode !== undefined ? { exit_code: e.exitCode } : {}),
    ...(e.reason ? { decisions: [{ decision: `session.${e.event}`, effect: e.status === 'denied' ? 'deny' : 'allow', tier: 'session', reason: e.reason }] } : {}),
    sources: [{
      session: e.id ?? null, event: e.event, by,
      engine: e.plan.engine, harness: e.plan.harness,
      program: e.plan.program[0]!.split('/').pop(), argv_sha256: sha256(JSON.stringify(e.plan.program)), words: e.plan.program.length,
      folder: e.plan.cwd, mode: e.plan.mode, route: e.plan.route, agents: e.plan.agents,
      ...(e.plan.task ? { task_sha256: e.plan.task.sha256, task_chars: e.plan.task.chars } : {}),
      ...(e.more ?? {}),
    }],
  } as ReceiptInput;
  // the store `timmy op` reads, as the fleet seals (src/fleet/service.ts): TIMMY_STORE when set, else the project's
  return appendReceipt('runs', input, opts.storeDir ?? (process.env.TIMMY_STORE ? undefined : root)).hash.slice(7, 15);
}

export interface PendingPlan {
  schema: typeof SESSION_SCHEMA; plan: SessionPlan; plan_hash: string; asked_at: string;
  /** the asker's own words for why (a model's, never checked): beside the plan, never part of what a person approves */
  note?: string;
}

/** The most plans that may wait in one project: an agent that keeps asking is told so, and nothing more is kept. */
export const PLANS_WAITING_MAX = 8;
/** The most of the asker's own words a plan keeps. */
export const PLAN_NOTE_MAX = 160;
/** A model's reason as one plain line: no control character, no character that reorders or hides text. */
export const planNote = (v: unknown): string => (typeof v === 'string'
  ? v.replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, PLAN_NOTE_MAX) : '');

const plansDir = (root: string): string => join(sessionsDir(root), 'plans');
const PLAN_WAITS_MS = 24 * 60 * 60 * 1000;

/** Keeps a plan an agent asked for, so a person can read it (`timmy session pending`) before approving its hash. */
export function rememberPlan(root: string, plan: SessionPlan, hash: string, opts: SessionOpts = {}, note = ''): void {
  try {
    mkdirSync(plansDir(root), { recursive: true, mode: 0o700 });
    const file = join(plansDir(root), `${hash}.json`);
    const tmp = `${file}.${process.pid}.tmp`;
    const words = planNote(note);
    const kept: PendingPlan = { schema: SESSION_SCHEMA, plan, plan_hash: hash, asked_at: new Date((opts.now ?? Date.now)()).toISOString(), ...(words ? { note: words } : {}) };
    writeFileSync(tmp, JSON.stringify(kept, null, 2), { mode: 0o600 });
    renameSync(tmp, file);
  } catch { /* the plan is still returned to its caller; only the person's list misses it */ }
}

const forgetPlan = (root: string, hash: string): void => { try { unlinkSync(join(plansDir(root), `${hash}.json`)); } catch { /* none kept */ } };

/** The plans agents asked for in the last day. A file whose plan no longer matches its hash is not listed. */
export function pendingPlans(root: string, now: number = Date.now()): PendingPlan[] {
  let files: string[] = [];
  try { files = readdirSync(plansDir(root)).filter((f) => /^[0-9a-f]{32}\.json$/.test(f)); } catch { return []; }
  const out: PendingPlan[] = [];
  for (const f of files) {
    try {
      const q = JSON.parse(readFileSync(join(plansDir(root), f), 'utf8')) as PendingPlan;
      if (!q || q.schema !== SESSION_SCHEMA || sessionPlanHash(q.plan) !== q.plan_hash || `${q.plan_hash}.json` !== f) continue;
      if (now - Date.parse(q.asked_at) > PLAN_WAITS_MS) { forgetPlan(root, q.plan_hash); continue; }
      out.push(q);
    } catch { /* not a plan file */ }
  }
  return out.sort((a, b) => a.asked_at.localeCompare(b.asked_at));
}

/** Opens a session. An agent needs an approval token minted for this exact plan. */
export function openSession(req: PlanRequest & { approval?: string; askedBy?: 'agent' }, root: string, opts: SessionOpts = {}): Said {
  const by = opts.by ?? 'person';
  const env = opts.env ?? process.env;
  const made = makePlan(req, root, opts);
  if ('error' in made) return said(2, [made.error], { error: made.error });
  const { plan, hash } = made;
  const info = engineInfo(plan.engine)!;

  if (!info.implemented && !opts.engine) {
    const words = `the ${info.label} engine is named in the contract and not built yet; this build opens sessions on tmux`;
    return said(1, [words], { error: words, plan, plan_hash: hash });
  }
  if (plan.mode === 'read_only' && !info.capabilities.includes('approvals')) {
    const words = `the ${info.label} engine cannot enforce read_only, so it does not offer it; open in write mode, or use an engine that can enforce it`;
    return said(1, [words], { error: words, plan, plan_hash: hash });
  }
  const engine = engineOf(plan.engine, opts)!;
  const ready = engine.available();
  if (!ready.ok) return said(1, [ready.why ?? `${info.label} is not available here`], { error: ready.why ?? 'engine unavailable', plan, plan_hash: hash });

  let routeVars: Record<string, string> = {};
  let routeNames: string[] = [];
  if (plan.route) {
    const r = routeEnv(plan.route, opts.keys ?? env);
    if (r.missingKey) {
      const words = `the ${plan.route.endpoint} route needs ${r.missingKey}: save it (timmy keys, or the app's Models page) or set it in the environment Timmy runs in; nothing was started`;
      return said(1, [words], { error: words, plan, plan_hash: hash, missing_env: r.missingKey });
    }
    routeVars = r.env;
    routeNames = r.names;
  }

  // known before anything starts, and before an approval is spent on a start that cannot happen
  const rootReal = realpathSync(root);
  const notThere = engine.preflight?.({ program: plan.program, cwd: resolve(rootReal, plan.cwd), env: { ...env, ...routeVars } });
  if (notThere) {
    const words = `not opened: ${notThere}; nothing was started`;
    return said(1, [words], { error: notThere, plan, plan_hash: hash });
  }

  if (by === 'agent') {
    const approve = `timmy approve ${hash}`;
    if (!req.approval) {
      rememberPlan(root, plan, hash, opts);
      const receipt = sealEvent(root, opts, { event: 'open', plan, hash, status: 'denied', errorClass: 'approval', reason: 'an agent asked to open a session with no approval token' });
      const words = `not opened: an agent needs an approval a person minted for this plan (${approve}; they can read it first with timmy session pending); pass its token as approval_token`;
      return said(SESSION_REFUSED_EXIT, [words, ...planLines(plan, hash), `receipt ${receipt}`], { error: words, plan, plan_hash: hash, approve_command: approve, receipt });
    }
    const used = (opts.consume ?? consumeApproval)(req.approval, hash);
    if (!used.ok) {
      const receipt = sealEvent(root, opts, { event: 'open', plan, hash, status: 'denied', errorClass: 'approval', reason: `the approval token was refused: ${used.note ?? 'no reason given'}` });
      const words = `not opened: ${used.note ?? 'the approval token was refused'} (a token is for one plan, one use, five minutes: ${approve})`;
      return said(SESSION_REFUSED_EXIT, [words, `receipt ${receipt}`], { error: words, plan, plan_hash: hash, approve_command: approve, receipt });
    }
  }

  const now = (opts.now ?? Date.now)();
  const id = `s_${now.toString(36)}${randomBytes(4).toString('hex')}`;
  let ref: Record<string, string>;
  try {
    // (a task goes in here and nowhere else: the plan, the record and the receipts hold its size and hash)
    const started = plan.task ? plan.program.map((w) => (w === TASK_WORD ? String(req.task).trim() : w)) : plan.program;
    ref = engine.open({ id, program: started, cwd: resolve(rootReal, plan.cwd), env: { ...env, ...routeVars, TIMMY_SESSION_ID: id } });
  } catch (e) {
    const why = firstLine(e);
    const receipt = sealEvent(root, opts, { event: 'open', plan, hash, status: 'failed', errorClass: 'exec', more: { env_names: routeNames } });
    return said(1, [`not opened: ${info.label} said: ${why}`, `receipt ${receipt}`], { error: why, plan, plan_hash: hash, receipt });
  }
  // the record first: a terminal with no record could not be found again, so one whose record cannot be written is ended
  const rec: SessionRecord = {
    schema: SESSION_SCHEMA, id, plan, plan_hash: hash, opened_at: new Date(now).toISOString(), opened_by: by,
    state: 'open', sends: 0, engine_ref: ref, receipts: { open: '' },
  };
  try { writeRecord(root, rec); } catch (e) {
    engine.close(ref);
    const why = firstLine(e);
    const failed = sealEvent(root, opts, { event: 'open', plan, hash, status: 'failed', errorClass: 'exec', more: { env_names: routeNames } });
    return said(1, [`not opened: its record could not be written (${why}); the terminal that had started was ended`, `receipt ${failed}`], { error: why, plan, plan_hash: hash, receipt: failed });
  }
  const receipt = sealEvent(root, opts, {
    event: 'open', plan, hash, id, status: 'ok', more: { env_names: routeNames, engine_version: ready.version ?? null, ...(by === 'person' && req.askedBy === 'agent' ? { asked_by: 'agent' } : {}) },
    ...(by === 'agent' ? { reason: 'a person approved this exact plan' } : req.askedBy === 'agent' ? { reason: 'a person opened the plan an agent asked for' } : {}),
  });
  rec.receipts.open = receipt;
  writeRecord(root, rec);
  forgetPlan(root, hash);
  const lines = [
    `opened ${id} · ${plan.engine} · ${shown(programWords(plan))} · folder ${shown(plan.cwd)}`,
    ...(plan.route ? [`  route ${shown(plan.route.endpoint)}:${shown(plan.route.model)} (set for the program: ${routeNames.join(', ')}; whether it reads them is the program's own behavior)`] : []),
    `  watch or type into it yourself: ${engine.attachCommand(ref)}`,
    ...(plan.harness ? [`  note: ${LANE_HELPERS_WORDS}`] : []),
    `receipt ${receipt}`,
  ];
  return said(0, lines, { id, plan, plan_hash: hash, state: 'open', attach: engine.attachCommand(ref), env_names: routeNames, receipt });
}

// ── a plan an agent asked for (round R24, slice 2) ─────────────────────────────────────────────────────────────────────────

const noPlan = (hash: string): Said => said(1, [`no plan ${shown(String(hash).slice(0, 40))} waits in this project (it was opened, dismissed, or asked more than a day ago): timmy session pending`], { error: 'no such plan' });
const PLAN_HASH = /^[0-9a-f]{32}$/;

/**
 * An agent asks for a session. The plan is checked as an open would check it (the engine, the route's key, the program on
 * this machine) and kept for a person to read: the Master page shows it as a node, `timmy session pending` lists it. Nothing
 * starts, and nothing is sealed: an ask is not an act. Asking again for the same plan keeps one plan, asked now.
 */
export function proposeSession(req: PlanRequest & { note?: string }, root: string, opts: SessionOpts = {}): Said {
  const o: SessionOpts = { ...opts, by: 'agent' };
  const env = opts.env ?? process.env;
  const made = makePlan(req, root, o);
  if ('error' in made) return said(2, [`not asked: ${made.error}`], { error: made.error });
  const { plan, hash } = made;
  const info = engineInfo(plan.engine)!;
  if (!info.implemented && !opts.engine) {
    const words = `not asked: the ${info.label} engine is named in the contract and not built yet; this build opens sessions on tmux`;
    return said(1, [words], { error: words, plan, plan_hash: hash, startable: false });
  }
  const engine = engineOf(plan.engine, opts)!;
  const ready = engine.available();
  if (!ready.ok) return said(1, [`not asked: ${ready.why ?? `${info.label} is not available here`}`], { error: ready.why ?? 'engine unavailable', plan, plan_hash: hash, startable: false });
  let routeVars: Record<string, string> = {};
  if (plan.route) {
    const r = routeEnv(plan.route, opts.keys ?? env);
    if (r.missingKey) {
      const words = `not asked: the ${plan.route.endpoint} route needs ${r.missingKey} (save it with timmy keys or on the app's Models page, or set it in the environment Timmy runs in), so opening it would be refused`;
      return said(1, [words], { error: words, plan, plan_hash: hash, startable: false, missing_env: r.missingKey });
    }
    routeVars = r.env;
  }
  const notThere = planNotStartable(plan, root, { ...o, env: { ...env, ...routeVars } });
  if (notThere) return said(1, [`not asked: ${notThere}, so opening it would be refused`], { error: notThere, plan, plan_hash: hash, startable: false });
  const now = (opts.now ?? Date.now)();
  const waiting = pendingPlans(root, now);
  if (!waiting.some((p) => p.plan_hash === hash) && waiting.length >= PLANS_WAITING_MAX) {
    const words = `not asked: ${PLANS_WAITING_MAX} plans already wait for a person in this project; they open or dismiss one first (the Master page's nodes, or timmy session pending)`;
    return said(SESSION_REFUSED_EXIT, [words], { error: words, plan, plan_hash: hash, waiting: waiting.length });
  }
  const note = planNote(req.note);
  rememberPlan(root, plan, hash, opts, note);
  const lines = [
    `asked: nothing started. A person opens this plan from its node on the Master page, or dismisses it there (timmy session pending lists it)`,
    ...planLines(plan, hash),
  ];
  return said(0, lines, { plan, plan_hash: hash, startable: true, asked_at: new Date(now).toISOString(), ...(note ? { note } : {}) });
}

/** The request that stands for a kept plan, as a person would give it. */
const requestOf = (p: SessionPlan): PlanRequest => ({
  engine: p.engine, ...(p.harness ? { harness: p.harness } : { program: [...p.program] }), cwd: p.cwd, mode: p.mode,
  ...(p.route ? { route: `${p.route.endpoint}:${p.route.model}` } : {}), ttl: p.ttl_minutes, maxSends: p.max_sends, allowAgents: p.agents,
});

/**
 * A person opens a plan an agent asked for, as their own act. The plan is made again from what was kept and must come to
 * the same hash (what would start now is what was asked); the open is the person's, sealed as theirs, and its receipt says
 * an agent asked for it.
 */
export function openPlan(hash: string, root: string, opts: SessionOpts = {}): Said {
  if ((opts.by ?? 'person') !== 'person') {
    const words = 'not opened: a plan an agent asked for is opened by a person (the Master page, or timmy session open …), or with an approval a person minted (timmy approve)';
    return said(SESSION_REFUSED_EXIT, [words], { error: words });
  }
  if (!PLAN_HASH.test(hash)) return noPlan(hash);
  const kept = pendingPlans(root, (opts.now ?? Date.now)()).find((p) => p.plan_hash === hash);
  if (!kept) return noPlan(hash);
  const req = requestOf(kept.plan);
  const again = makePlan(req, root, { ...opts, by: 'person' });
  if ('error' in again) return said(1, [`not opened: the plan no longer stands (${again.error}); nothing was started`], { error: again.error, plan_hash: hash });
  if (again.hash !== hash) {
    const words = 'not opened: what would start now is not what was asked (the harness table or the folder changed since); nothing was started. Dismiss the plan and have it asked again';
    return said(1, [words], { error: words, plan_hash: hash, now_hash: again.hash });
  }
  const r = openSession({ ...req, askedBy: 'agent' }, root, { ...opts, by: 'person' });
  // (said right under the first line: a surface that shows only the first lines still says whose ask it was)
  return r.code === 0 ? said(0, [r.lines[0]!, `  an agent asked for this plan (${hash}); you opened it`, ...r.lines.slice(1)], { ...r.json, asked_by: 'agent' }) : r;
}

/** A person dismisses a plan an agent asked for: it is no longer kept, and the refusal is sealed. */
export function dismissPlan(hash: string, root: string, opts: SessionOpts = {}): Said {
  if ((opts.by ?? 'person') !== 'person') {
    const words = 'not dismissed: a plan is dismissed by a person';
    return said(SESSION_REFUSED_EXIT, [words], { error: words });
  }
  if (!PLAN_HASH.test(hash)) return noPlan(hash);
  const kept = pendingPlans(root, (opts.now ?? Date.now)()).find((p) => p.plan_hash === hash);
  if (!kept) return noPlan(hash);
  forgetPlan(root, hash);
  const receipt = sealEvent(root, opts, { event: 'open', plan: kept.plan, hash, status: 'denied', errorClass: 'approval', reason: 'a person dismissed the plan an agent asked for', more: { asked_by: 'agent' } });
  return said(0, [`dismissed plan ${hash} · ${shown(programWords(kept.plan))} · nothing was started · receipt ${receipt}`], { plan_hash: hash, state: 'dismissed', receipt });
}

export type PlanOutcome = { state: 'opened'; id: string } | { state: 'dismissed' } | { state: 'waiting' };

/**
 * What became of a plan asked at `since`: a session opened for that exact plan after it was asked (its id), no longer kept
 * (dismissed, or too old), or still waiting. Read from the project's own records: nothing is probed or started.
 */
export function planOutcome(hash: string, since: number, root: string, opts: SessionOpts = {}): PlanOutcome {
  let ids: string[] = [];
  try { ids = existsSync(sessionsDir(root)) ? readdirSync(sessionsDir(root)).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)) : []; } catch { ids = []; }
  let found: SessionRecord | undefined;
  for (const id of ids) {
    const rec = readRecord(root, id);
    // (the same plan opened BEFORE it was asked is another session, a person's own: the agent finds that one with session_list)
    if (rec && rec.plan_hash === hash && Date.parse(rec.opened_at) >= since && (!found || rec.opened_at > found.opened_at)) found = rec;
  }
  if (found) return { state: 'opened', id: found.id };
  return pendingPlans(root, (opts.now ?? Date.now)()).some((p) => p.plan_hash === hash) ? { state: 'waiting' } : { state: 'dismissed' };
}

/** Waits (at most `timeoutS` seconds) for a person to open or dismiss a plan; answers what it is then. */
export async function waitForPlan(hash: string, since: number, timeoutS: number, root: string, opts: SessionOpts = {}): Promise<PlanOutcome> {
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => { setTimeout(r, ms); }));
  const until = now() + Math.max(0, timeoutS) * 1000;
  for (;;) {
    const o = planOutcome(hash, since, root, opts);
    if (o.state !== 'waiting' || now() >= until) return o;
    await sleep(400);
  }
}

interface Live { rec: SessionRecord; engine: SessionEngine }

/** The record, refreshed from its engine: a program that ended is `ended`; a terminal that is gone is `lost`. */
function load(id: string, root: string, opts: SessionOpts): Live | Said {
  const rec = readRecord(root, id);
  if (!rec) return said(1, [`no session ${String(id).slice(0, 40)} in this project (timmy session ls)`], { error: 'no such session' });
  const engine = engineOf(rec.plan.engine, opts);
  if (!engine) return said(1, [`session ${id} is on an engine this build cannot reach`], { error: 'engine not built', id });
  if (rec.state === 'open') {
    const p = engine.probe(rec.engine_ref);
    if (!p.held) { rec.state = 'lost'; writeRecord(root, rec); }
    else if (p.exited) { rec.state = 'ended'; rec.exit_status = p.exit_status; writeRecord(root, rec); }
  }
  return { rec, engine };
}

const notOpenWords = (rec: SessionRecord): string =>
  rec.state === 'ended' ? `its program has ended${rec.exit_status === null || rec.exit_status === undefined ? '' : ` (status ${rec.exit_status})`}; read its last screen, then close it`
    : rec.state === 'lost' ? 'its terminal is gone (the machine restarted, or something outside Timmy ended it); close it'
      : 'it is closed';

/** Why an agent may not act on this session now, or null. `limits` also applies the time and send limits. */
function agentRefusal(rec: SessionRecord, opts: SessionOpts, limits: boolean): { words: string; errorClass: string } | null {
  if ((opts.by ?? 'person') !== 'agent') return null;
  if (!rec.plan.agents) return { words: 'this session was opened by a person for their own use (open one with --allow-agents to share it)', errorClass: 'session_person_only' };
  if (!limits) return null;
  const now = (opts.now ?? Date.now)();
  if (now > Date.parse(rec.opened_at) + rec.plan.ttl_minutes * 60_000) return { words: `its ${rec.plan.ttl_minutes} approved minutes are over; a person can still use or close it`, errorClass: 'session_ttl' };
  if (rec.plan.max_sends > 0 && rec.sends >= rec.plan.max_sends) return { words: `its ${rec.plan.max_sends} approved sends are used; a person can still use or close it`, errorClass: 'session_send_limit' };
  return null;
}

function act(id: string, root: string, opts: SessionOpts, event: 'send' | 'keys' | 'interrupt', more: Record<string, unknown>, counted: boolean, doIt: (l: Live) => void, okWords: string): Said {
  const live = load(id, root, opts);
  if ('code' in live) return live;
  const { rec } = live;
  const refused = agentRefusal(rec, opts, counted);
  if (refused) {
    const receipt = sealEvent(root, opts, { event, plan: rec.plan, hash: rec.plan_hash, id, status: 'denied', errorClass: refused.errorClass, reason: refused.words, more });
    return said(SESSION_REFUSED_EXIT, [`not done: ${refused.words}`, `receipt ${receipt}`], { error: refused.words, id, receipt });
  }
  if (rec.state !== 'open') return said(1, [`not done: ${notOpenWords(rec)}`], { error: notOpenWords(rec), id, state: rec.state });
  try { doIt(live); } catch (e) {
    const why = firstLine(e);
    const receipt = sealEvent(root, opts, { event, plan: rec.plan, hash: rec.plan_hash, id, status: 'failed', errorClass: 'exec', more });
    return said(1, [`not done: ${why}`, `receipt ${receipt}`], { error: why, id, receipt });
  }
  if (counted && (opts.by ?? 'person') === 'agent') { rec.sends += 1; writeRecord(root, rec); }
  const receipt = sealEvent(root, opts, { event, plan: rec.plan, hash: rec.plan_hash, id, status: 'ok', more });
  return said(0, [`${okWords} · receipt ${receipt}`], { id, state: rec.state, sends: rec.sends, receipt });
}

export function sendToSession(id: string, text: string, enter: boolean, root: string, opts: SessionOpts = {}): Said {
  if (typeof text !== 'string' || (text.length === 0 && !enter)) return said(2, ['say what to send: timmy session send <id> <text>'], { error: 'nothing to send' });
  const bytes = Buffer.byteLength(text, 'utf8');
  return act(id, root, opts, 'send', { text_sha256: sha256(text), bytes, enter }, true,
    (l) => l.engine.send(l.rec.engine_ref, text, enter), `sent to ${id} (${bytes} bytes${enter ? ', then Enter' : ''})`);
}

export function keysToSession(id: string, keys: string[], root: string, opts: SessionOpts = {}): Said {
  if (keys.length === 0 || keys.length > 32) return said(2, ['say 1 to 32 key names: timmy session keys <id> Enter'], { error: 'no keys' });
  return act(id, root, opts, 'keys', { keys }, true, (l) => l.engine.keys(l.rec.engine_ref, keys), `pressed ${keys.join(' ')} in ${id}`);
}

export function interruptSession(id: string, root: string, opts: SessionOpts = {}): Said {
  return act(id, root, opts, 'interrupt', {}, false, (l) => l.engine.interrupt(l.rec.engine_ref), `interrupted ${id}`);
}

export function readSession(id: string, lines: number, root: string, opts: SessionOpts = {}): Said {
  const live = load(id, root, opts);
  if ('code' in live) return live;
  const { rec, engine } = live;
  const refused = agentRefusal(rec, opts, false);
  if (refused) return said(SESSION_REFUSED_EXIT, [`not read: ${refused.words}`], { error: refused.words, id });
  if (rec.state === 'lost' || rec.state === 'closed') return said(1, [`nothing to read: ${notOpenWords(rec)}`], { error: notOpenWords(rec), id, state: rec.state });
  const n = Number.isInteger(lines) && lines > 0 ? Math.min(lines, 5000) : 40;
  let screen: string;
  try { screen = engine.read(rec.engine_ref, n); } catch (e) { return said(1, [`not read: ${firstLine(e)}`], { error: firstLine(e), id }); }
  return said(0, screen.split('\n'), { id, state: rec.state, lines: n, screen, ...(rec.state === 'ended' ? { exit_status: rec.exit_status ?? null } : {}) });
}

/** Waits until the screen is quiet, a pattern shows, or the program ends; whichever was asked comes first. */
export async function waitSession(id: string, w: WaitRequest, root: string, opts: SessionOpts = {}): Promise<Said> {
  const live = load(id, root, opts);
  if ('code' in live) return live;
  const { rec, engine } = live;
  const refused = agentRefusal(rec, opts, false);
  if (refused) return said(SESSION_REFUSED_EXIT, [`not waited: ${refused.words}`], { error: refused.words, id });
  if (rec.state === 'lost' || rec.state === 'closed') return said(1, [`nothing to wait for: ${notOpenWords(rec)}`], { error: notOpenWords(rec), id, state: rec.state });

  const timeoutS = w.timeoutS ?? 30;
  if (!Number.isFinite(timeoutS) || timeoutS < 1 || timeoutS > 600) return said(2, ['--timeout is seconds from 1 to 600'], { error: 'bad timeout' });
  let pattern: RegExp | undefined;
  if (w.match !== undefined) {
    if (w.match.length === 0 || w.match.length > 200) return said(2, ['--match is a pattern of 1 to 200 characters'], { error: 'bad pattern' });
    try { pattern = new RegExp(w.match); } catch { return said(2, ['--match is not a valid pattern'], { error: 'bad pattern' }); }
  }
  const quietMs = w.quietMs ?? (pattern || w.exit ? undefined : 1500);
  if (quietMs !== undefined && (!Number.isFinite(quietMs) || quietMs < 100 || quietMs > 60_000)) return said(2, ['--quiet is milliseconds from 100 to 60000'], { error: 'bad quiet' });

  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((ok) => setTimeout(ok, ms)));
  const started = now();
  let lastHash = '';
  let lastChange = started;
  let reason: 'quiet' | 'match' | 'exit' | 'timeout' | 'lost' = 'timeout';
  let exitStatus: number | null = null;
  for (;;) {
    const p = engine.probe(rec.engine_ref);
    if (!p.held) { reason = 'lost'; break; }
    let screen = '';
    try { screen = engine.read(rec.engine_ref, 200); } catch { /* a screen that cannot be read is treated as unchanged */ }
    if (pattern && pattern.test(screen)) { reason = 'match'; break; }
    // once the program has ended nothing more will change, so every wait ends here
    if (p.exited) { reason = 'exit'; exitStatus = p.exit_status; break; }
    const h = sha256(screen);
    if (h !== lastHash) { lastHash = h; lastChange = now(); }
    if (quietMs !== undefined && now() - lastChange >= quietMs) { reason = 'quiet'; break; }
    if (now() - started >= timeoutS * 1000) { reason = 'timeout'; break; }
    await sleep(200);
  }
  const waited = now() - started;
  if (reason === 'exit' && rec.state === 'open') { rec.state = 'ended'; rec.exit_status = exitStatus; writeRecord(root, rec); }
  if (reason === 'lost' && rec.state === 'open') { rec.state = 'lost'; writeRecord(root, rec); }
  const words = reason === 'quiet' ? `quiet for ${quietMs} ms`
    : reason === 'match' ? 'the pattern showed'
      : reason === 'exit' ? `the program ended${exitStatus === null ? '' : ` (status ${exitStatus})`}`
        : reason === 'lost' ? 'its terminal is gone'
          : `not yet after ${timeoutS} s`;
  const code = reason === 'timeout' || reason === 'lost' ? 1 : 0;
  return said(code, [`${id}: ${words} (waited ${waited} ms)`], { id, reason, waited_ms: waited, state: rec.state, ...(reason === 'exit' ? { exit_status: exitStatus } : {}) });
}

export function closeSession(id: string, root: string, opts: SessionOpts = {}): Said {
  const live = load(id, root, opts);
  if ('code' in live) return live;
  const { rec, engine } = live;
  const refused = agentRefusal(rec, opts, false);
  if (refused) {
    const receipt = sealEvent(root, opts, { event: 'close', plan: rec.plan, hash: rec.plan_hash, id, status: 'denied', errorClass: refused.errorClass, reason: refused.words });
    return said(SESSION_REFUSED_EXIT, [`not closed: ${refused.words}`, `receipt ${receipt}`], { error: refused.words, id, receipt });
  }
  if (rec.state === 'closed') return said(0, [`${id} was already closed`], { id, state: 'closed' });
  let screenHash: string | null = null;
  if (rec.state !== 'lost') { try { screenHash = sha256(engine.read(rec.engine_ref, 200)); } catch { screenHash = null; } }
  const was = rec.state;
  engine.close(rec.engine_ref);
  rec.state = 'closed';
  rec.closed_at = new Date((opts.now ?? Date.now)()).toISOString();
  const receipt = sealEvent(root, opts, {
    event: 'close', plan: rec.plan, hash: rec.plan_hash, id, status: 'ok',
    more: { was, last_screen_sha256: screenHash, sends: rec.sends, exit_status: rec.exit_status ?? null },
    ...(typeof rec.exit_status === 'number' ? { exitCode: rec.exit_status } : {}),
  });
  rec.receipts.close = receipt;
  writeRecord(root, rec);
  return said(0, [`closed ${id} (it was ${was}) · receipt ${receipt}`], { id, state: 'closed', was, receipt });
}

const summary = (rec: SessionRecord): Record<string, unknown> => ({
  id: rec.id, state: rec.state, engine: rec.plan.engine, harness: rec.plan.harness, program: rec.plan.program[0]!.split('/').pop(),
  folder: rec.plan.cwd, route: rec.plan.route, agents: rec.plan.agents, opened_at: rec.opened_at, opened_by: rec.opened_by,
  sends: rec.sends, ...(rec.exit_status !== undefined ? { exit_status: rec.exit_status } : {}), ...(rec.closed_at ? { closed_at: rec.closed_at } : {}),
});

const CLOSED_LISTED_MS = 24 * 60 * 60 * 1000;

/** This project's sessions. One closed more than a day ago is listed only when `all` is asked. */
export function listSessions(root: string, opts: SessionOpts = {}, all = false): Said {
  let ids: string[] = [];
  try { ids = existsSync(sessionsDir(root)) ? readdirSync(sessionsDir(root)).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)) : []; } catch { ids = []; }
  const recs: SessionRecord[] = [];
  for (const id of ids) {
    const live = load(id, root, opts);
    if (!('code' in live)) recs.push(live.rec);
  }
  recs.sort((a, b) => a.opened_at.localeCompare(b.opened_at));
  const now = (opts.now ?? Date.now)();
  const old = (r: SessionRecord): boolean => r.state === 'closed' && now - Date.parse(r.closed_at ?? r.opened_at) > CLOSED_LISTED_MS;
  const hidden = all ? 0 : recs.filter(old).length;
  const listed = all ? recs : recs.filter((r) => !old(r));
  const lines = recs.length === 0
    ? ['no sessions in this project (timmy session open --harness <id>, or a program after --)']
    : listed.map((r) => `${r.id}  ${r.state.padEnd(6)}  ${r.plan.engine}  ${shown(programWords(r.plan))}${r.plan.route ? `  ${shown(r.plan.route.endpoint)}:${shown(r.plan.route.model)}` : ''}  ${r.plan.agents ? 'agents may use it' : 'person only'}`);
  if (hidden > 0) lines.push(`${hidden} closed more than a day ago ${hidden === 1 ? 'is' : 'are'} not listed (timmy session ls --all)`);
  return said(0, lines, { sessions: listed.map(summary), not_listed: hidden });
}

export function showSession(id: string, root: string, opts: SessionOpts = {}): Said {
  const live = load(id, root, opts);
  if ('code' in live) return live;
  const { rec, engine } = live;
  const attach = rec.state === 'open' || rec.state === 'ended' ? engine.attachCommand(rec.engine_ref) : null;
  const lines = [
    `${rec.id} · ${rec.state}${rec.state === 'ended' && typeof rec.exit_status === 'number' ? ` (status ${rec.exit_status})` : ''} · opened ${rec.opened_at} by a${rec.opened_by === 'agent' ? 'n agent' : ' person'}`,
    ...planLines(rec.plan, rec.plan_hash),
    `  sends by agents: ${rec.sends}${rec.plan.max_sends > 0 ? ` of ${rec.plan.max_sends}` : ''}`,
    ...(attach ? [`  watch or type into it yourself: ${attach}`] : []),
    `  receipts: opened ${rec.receipts.open}${rec.receipts.close ? `, closed ${rec.receipts.close}` : ''}`,
  ];
  return said(0, lines, { ...summary(rec), plan: rec.plan, plan_hash: rec.plan_hash, attach, receipts: rec.receipts });
}

/** What `timmy session endpoints` says: each endpoint, whether its key variable is set (never its value). */
export function endpointRows(env: NodeJS.ProcessEnv = process.env): Array<Record<string, unknown>> {
  return ENDPOINTS.map(({ id }) => {
    const e = endpointFor(id, env)!;
    return {
      id: e.id, label: e.label, base_url: e.baseUrl, key_env: e.keyEnv, key_set: e.keyEnv ? Boolean(env[e.keyEnv]) : null, local: e.local, models: e.models,
      // (an id that goes into the address is named and said to be set or not; its value is never listed)
      ...(e.inUrl ? { url_env: e.inUrl, url_env_set: Boolean(env[e.inUrl]) } : {}),
    };
  });
}
