/**
 * Round R23 (the operator's order of 2026-12-09: "a repl style timmy tui agent chat … in a dual master screen: left side
 * pane is agentic chat, right side pane is tldraw node overview of what you are doing in the chat. it shows terminals with
 * the orchestrators youve called"): the Master page's routes.
 *
 * The left pane is the project's real chat: the Chat's own /api/chat/* routes, unchanged. These routes are what the right
 * pane needs, and nothing here is a second implementation of anything:
 *
 *   GET  /api/master/state                    the engines, harnesses and model routes a session can use (each said to be here
 *                                             or not: found on the PATH, a key variable set; never a path, never a value),
 *                                             this project's sessions, the plans agents asked for, the project's skills and
 *                                             the session receipts on its runs chain
 *   POST /api/master/sessions                 { harness | program: [argv…], route?, agents?, ttl?, maxSends? } → opens one
 *   GET  /api/master/sessions/:id/screen      its screen now, and when this companion last saw it change
 *   POST /api/master/sessions/:id/send        { text, enter? }      types into it
 *   POST /api/master/sessions/:id/keys        { keys: [name…] }     presses named keys
 *   POST /api/master/sessions/:id/interrupt
 *   POST /api/master/sessions/:id/close
 *   GET  /api/master/skills/:id               one skill's text (cut at SKILL_TEXT_MAX), for the `/` palette to attach
 *   POST /api/master/plans/:hash/open         round R24 (slice 2): a person opens the plan an agent asked for (the chat agent's
 *                                             session_propose, or timmy_session_plan on Timmy's MCP), as their own act
 *   POST /api/master/plans/:hash/dismiss      a person dismisses it: it is no longer kept, and the refusal is sealed
 *
 * Every session act goes through src/session/service.ts as a PERSON's (the CLI's own code, each act and each refusal sealed
 * there with the hash and size of what was typed, never the text). So what the page opens, `timmy session ls` lists, and an
 * agent on Timmy's MCP or in the chat may use it only when it was opened to agents, within that plan's minutes and sends.
 *
 * Who may: a session is a program started on this computer with the companion's own rights, so these routes answer only
 * the operator (the launch token; a signed-in account of a hosted companion is refused in words), and everything that
 * starts, types into or ends a program is taken only from a page on this computer: a request that came through a tunnel,
 * a proxy or another machine's address is refused, and says where sessions are opened instead.
 *
 * tmux cannot know what a program is doing, only whether it still runs and whether its screen changed. So a screen's
 * `changed_at` is this companion's own observation (the first time it saw the screen's current hash), and the page's word
 * for it is "screen changing" or "quiet", never a status the program did not report.
 */
import type express from 'express';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { join, sep } from 'node:path';
import { ENGINE_INFO, SESSION_ID, SESSION_VIA, TASK_MAX } from '../session/contract.js';
import { TmuxEngine } from '../session/engines/tmux.js';
import { harnessProfiles } from '../session/harnesses.js';
import { programFound } from '../session/program.js';
import {
  closeSession, dismissPlan, endpointRows, interruptSession, keysToSession, listSessions, openPlan, openSession, pendingPlans, planLines, readSession,
  sendToSession, showSession, shown, type Said, type SessionOpts,
} from '../session/service.js';
import { scrubHomes } from '../utils/home-scrub.js';
import { readChain, receiptsPath } from '../utils/receipts.js';

type Env = Record<string, string | undefined>;

export interface MasterScope {
  principal: string; operator: boolean; project: { name: string; root: string };
  /** what a session's program is started with (and its route's variables) */
  env: Env;
  /** where a route's key is looked up and reported as set (SessionOpts.keys); never handed to a program. Absent: `env`. */
  keys?: Env;
}
export interface MasterContext {
  withToken: express.RequestHandler;
  withUser: express.RequestHandler;
  json: express.RequestHandler;
  scopeOf: (req: express.Request) => MasterScope | null;
  /** the session engine instead of tmux (a test's) */
  sessionOpts?: Pick<SessionOpts, 'engine' | 'storeDir' | 'now'>;
  /** whether a request came from a page on this computer (a test's); fromThisComputer when absent */
  here?: (req: express.Request) => boolean;
}

export const MASTER_STATE = '/api/master/state';
/** The most of a skill a message carries: under what the Chat's view shows of one saved message (TEXT_MAX), so the page can fold it back. */
export const SKILL_TEXT_MAX = 12_000;
const SKILL_FILE_MAX = 256 * 1024;
const SCREEN_LINES_MAX = 400;

export const NOT_OPERATOR = 'Sessions start programs on the computer Timmy runs on, so they are the operator\'s: an account of a hosted Timmy does not open, read or type into them.';
export const NOT_HERE = 'Not done: a session starts, types into and ends a program on the computer Timmy runs on, so that is taken only from a page on that computer (or from its terminal: timmy session …). This request came from somewhere else.';
const NO_PROJECT = 'No project is open for this page, so there are no sessions to read for it.';

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const LOCAL_HOST = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/;
const FORWARDED = ['x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'x-forwarded-port', 'x-forwarded-server', 'forwarded', 'x-real-ip', 'true-client-ip', 'cf-connecting-ip', 'cf-ray', 'tailscale-user-login', 'ngrok-trace-id', 'via'];

/**
 * A request from a page on this computer: the socket's other end is this machine, the address the page used names this
 * machine, and no proxy or tunnel says it carried the request here.
 */
export function fromThisComputer(req: express.Request): boolean {
  const addr = req.socket?.remoteAddress ?? '';
  const host = typeof req.headers.host === 'string' ? req.headers.host : '';
  return LOOPBACK.has(addr) && LOCAL_HOST.test(host) && !FORWARDED.some((h) => req.headers[h] !== undefined);
}

const sha256 = (b: Buffer | string): string => createHash('sha256').update(b).digest('hex');

// ── the project's skills (the `/` palette) ──────────────────────────────────────────────────────────────────────────────────

/** Where a project keeps skills: Timmy's own folder, and the two the `skills` installer writes (skills-lock.json names them). */
export const SKILL_DIRS = ['skills', '.agents/skills', '.claude/skills'] as const;
const SKILL_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export interface SkillRow {
  id: string;
  title: string;
  about: string;
  /** the folder it is in, relative to the project; null when only skills-lock.json names it */
  where: string | null;
  present: boolean;
  bytes: number | null;
  sha256: string | null;
  /** where skills-lock.json says it came from, when it lists it */
  source: string | null;
}

/** A SKILL.md's own name and description: its front matter's, else its first heading and first line of text. */
export function skillWords(text: string, fallback: string): { title: string; about: string } {
  let title = '';
  let about = '';
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (fm) {
    for (const line of fm[1]!.split(/\r?\n/)) {
      const m = /^(name|description):\s*(.*)$/.exec(line);
      if (!m) continue;
      const v = m[2]!.trim().replace(/^["']|["']$/g, '');
      if (m[1] === 'name' && !title) title = v;
      if (m[1] === 'description' && !about) about = v;
    }
  }
  const body = fm ? text.slice(fm[0].length) : text;
  if (!title) title = (/^#\s+(.+)$/m.exec(body)?.[1] ?? '').trim();
  if (!about) about = (body.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#')) ?? '');
  const clean = (s: string, max: number): string => s.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  return { title: clean(title, 80) || fallback, about: clean(about, 240) };
}

/** A regular file inside the project (never a link, never outside it), or null. */
function fileInside(root: string, rel: string, max: number): Buffer | null {
  try {
    const rootReal = realpathSync(root);
    const file = join(rootReal, rel);
    const st = lstatSync(file);
    if (!st.isFile() || st.size > max) return null;
    const real = realpathSync(file);
    if (real !== file && !real.startsWith(rootReal + sep)) return null;
    return readFileSync(real);
  } catch { return null; }
}

function lockSources(root: string): Map<string, string> {
  const out = new Map<string, string>();
  const raw = fileInside(root, 'skills-lock.json', 512 * 1024);
  if (!raw) return out;
  try {
    const skills = (JSON.parse(raw.toString('utf8')) as { skills?: Record<string, { source?: unknown }> }).skills;
    if (skills && typeof skills === 'object') {
      for (const [name, v] of Object.entries(skills)) if (SKILL_NAME.test(name)) out.set(name, typeof v?.source === 'string' ? v.source.slice(0, 120) : '');
    }
  } catch { /* not a lock file this reads */ }
  return out;
}

/** The project's skills: each folder with a SKILL.md in the three places, then the names only skills-lock.json has. */
export function projectSkills(root: string): SkillRow[] {
  const lock = lockSources(root);
  const rows: SkillRow[] = [];
  for (const dir of SKILL_DIRS) {
    let names: string[] = [];
    try { names = readdirSync(join(root, dir), { withFileTypes: true }).filter((d) => d.isDirectory() && SKILL_NAME.test(d.name)).map((d) => d.name).sort(); } catch { names = []; }
    for (const name of names) {
      if (rows.some((r) => r.id === name)) continue;
      const raw = fileInside(root, join(dir, name, 'SKILL.md'), SKILL_FILE_MAX);
      if (!raw) continue;
      const w = skillWords(raw.toString('utf8'), name);
      rows.push({ id: name, title: w.title, about: w.about, where: `${dir}/${name}`, present: true, bytes: raw.length, sha256: sha256(raw), source: lock.has(name) ? lock.get(name)! || null : null });
    }
  }
  for (const [name, source] of lock) {
    if (rows.some((r) => r.id === name)) continue;
    rows.push({ id: name, title: name, about: 'Named in skills-lock.json; its SKILL.md is not in this project on this computer.', where: null, present: false, bytes: null, sha256: null, source: source || null });
  }
  return rows.slice(0, 200);
}

/** One skill's text for a turn: at most SKILL_TEXT_MAX characters, and whether it was cut. */
export function readSkill(root: string, id: string): { ok: true; id: string; title: string; where: string; text: string; bytes: number; sha256: string; truncated: boolean } | { ok: false; error: string } {
  if (!SKILL_NAME.test(id)) return { ok: false, error: 'A skill is named by its folder: letters, digits, dots, dashes and underscores.' };
  const row = projectSkills(root).find((r) => r.id === id);
  if (!row || !row.present || !row.where) return { ok: false, error: `This project has no skill ${JSON.stringify(id.slice(0, 64))} on this computer.` };
  const raw = fileInside(root, join(row.where, 'SKILL.md'), SKILL_FILE_MAX);
  if (!raw) return { ok: false, error: `${row.where}/SKILL.md could not be read.` };
  const text = raw.toString('utf8');
  return { ok: true, id, title: row.title, where: row.where, text: text.slice(0, SKILL_TEXT_MAX), bytes: raw.length, sha256: sha256(raw), truncated: text.length > SKILL_TEXT_MAX };
}

// ── the sessions ────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface SessionReceiptRow { id: string; ts: string; event: string; session: string | null; by: string; status: string; subject: string }

/** The session receipts on the project's runs chain, newest last (what `timmy op` reads: TIMMY_STORE when set, else the project's). */
export function sessionReceipts(root: string, limit = 40, storeDir?: string): SessionReceiptRow[] {
  let chain: ReturnType<typeof readChain> = [];
  try { chain = readChain('runs', storeDir ?? (process.env.TIMMY_STORE ? undefined : root)); } catch { chain = []; }
  const rows: SessionReceiptRow[] = [];
  for (const r of chain) {
    const x = r as unknown as { via?: string; hash?: string; ts?: string; status?: string; subject?: string; sources?: Array<{ session?: string | null; event?: string; by?: string }> };
    if (x.via !== SESSION_VIA) continue;
    const s = Array.isArray(x.sources) && x.sources[0] ? x.sources[0] : {};
    rows.push({
      id: typeof x.hash === 'string' ? x.hash.slice(7, 15) : '', ts: String(x.ts ?? ''), event: String(s.event ?? ''), session: typeof s.session === 'string' ? s.session : null,
      by: String(s.by ?? ''), status: String(x.status ?? ''), subject: String(x.subject ?? '').slice(0, 160),
    });
  }
  return rows.slice(-limit);
}

const text = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length <= max ? v : null);
const whole = (v: unknown): number | undefined => (typeof v === 'number' && Number.isInteger(v) ? v : undefined);

export function mountMaster(app: express.Express, ctx: MasterContext): void {
  const here = ctx.here ?? fromThisComputer;
  /** the last hash this companion saw on each session's screen, and when it first saw it */
  const seen = new Map<string, { hash: string; at: number }>();
  const guards = [ctx.withToken, ctx.withUser] as const;
  /**
   * The project's session receipts, read again only when its runs chain changed (the page asks for the state every few
   * seconds, and a chain grows by appends, so the file's size and time say whether there is anything new to read).
   */
  const receiptsKept = new Map<string, { sig: string; rows: SessionReceiptRow[] }>();
  const receiptsOf = (root: string): SessionReceiptRow[] => {
    const dir = ctx.sessionOpts?.storeDir ?? (process.env.TIMMY_STORE ? undefined : root);
    let sig = 'none';
    try { const st = statSync(receiptsPath('runs', dir)); sig = `${st.size}:${st.mtimeMs}`; } catch { sig = 'none'; }
    const kept = receiptsKept.get(root);
    if (kept && kept.sig === sig) return kept.rows;
    const rows = sessionReceipts(root, 40, ctx.sessionOpts?.storeDir);
    receiptsKept.set(root, { sig, rows });
    return rows;
  };
  const optsOf = (scope: MasterScope): SessionOpts => ({ by: 'person', env: scope.env as NodeJS.ProcessEnv, ...(scope.keys ? { keys: scope.keys as NodeJS.ProcessEnv } : {}), ...(ctx.sessionOpts ?? {}) });
  const send = (res: express.Response, scope: MasterScope, status: number, body: unknown): void => {
    // no home path leaves the companion in a route's own words. A screen is the terminal's own text: it is sent as the
    // terminal has it (the operator's own, on a route only the operator reads), so its hash is the hash of what is shown.
    const { screen, ...rest } = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    const words = JSON.parse(scrubHomes(JSON.stringify(typeof screen === 'string' ? rest : body), scope.env as NodeJS.ProcessEnv)) as Record<string, unknown>;
    res.status(status).set('Cache-Control', 'no-store').json(typeof screen === 'string' ? { ...words, screen } : words);
  };
  /** The operator's scope, or the refusal already answered. `act`: the request starts, types into or ends a program. */
  const operator = (req: express.Request, res: express.Response, act: boolean): MasterScope | null => {
    res.set('Cache-Control', 'no-store');
    const scope = ctx.scopeOf(req);
    if (!scope) { res.status(404).json({ ok: false, error: NO_PROJECT }); return null; }
    if (!scope.operator) { res.status(403).json({ ok: false, error: NOT_OPERATOR }); return null; }
    if (act && !here(req)) { res.status(403).json({ ok: false, error: NOT_HERE }); return null; }
    return scope;
  };
  const answer = (res: express.Response, scope: MasterScope, r: Said): void => {
    // the service's own exit codes: 0 done, 2 a request that names nothing to do, 20 a refusal, 1 anything that did not happen
    send(res, scope, r.code === 0 ? 200 : r.code === 2 ? 400 : r.code === 20 ? 403 : 409, { ...r.json, words: r.lines.join('\n') });
  };
  const idOf = (req: express.Request, res: express.Response): string | null => {
    const id = String(req.params.id ?? '');
    if (!SESSION_ID.test(id)) { res.status(400).json({ ok: false, error: 'A session is named by its id (s_…).' }); return null; }
    return id;
  };

  app.get(MASTER_STATE, ...guards, (req, res) => {
    res.set('Cache-Control', 'no-store');
    const scope = ctx.scopeOf(req);
    if (!scope) { res.status(404).json({ ok: false, error: NO_PROJECT }); return; }
    const root = scope.project.root;
    const skills = projectSkills(root);
    if (!scope.operator) {
      send(res, scope, 200, { ok: true, project: { name: scope.project.name }, operator: false, here: false, sessionsRefused: NOT_OPERATOR, engines: [], harnesses: [], endpoints: [], sessions: [], pending: [], receipts: [], skills });
      return;
    }
    const opts = optsOf(scope);
    const env = scope.env as NodeJS.ProcessEnv;
    const tmux = (ctx.sessionOpts?.engine ?? new TmuxEngine()).available();
    const engines = ENGINE_INFO.map((e) => ({
      id: e.id, label: e.label, implemented: e.implemented, capabilities: e.capabilities, about: e.about,
      // (only an engine this build starts is asked whether this machine has it)
      ...(e.id === 'tmux' ? { available: tmux.ok, ...(tmux.version ? { version: tmux.version } : {}), ...(tmux.why ? { why: tmux.why } : {}) } : { available: false }),
    }));
    // (`task`: the words of its one-task form, when it has one: a note's Branch starts that; the others are opened and typed into)
    const harnesses = harnessProfiles().map((h) => ({ id: h.id, label: h.label, program: h.program[0]!.split('/').pop(), evidence: h.evidence, about: h.about, found: programFound(h.program[0]!, env, root), ...(h.task ? { task: h.task.join(' ') } : {}) }));
    const listed = listSessions(root, opts, false);
    const sessions = ((listed.json.sessions as Array<{ id: string }> | undefined) ?? []).map((s) => {
      const shown = showSession(s.id, root, opts).json as Record<string, unknown>;
      const plan = (shown.plan ?? {}) as { ttl_minutes?: number; max_sends?: number; mode?: string; task?: { sha256: string; chars: number } };
      const at = seen.get(s.id);
      // (`task`: it was started with one task; its size and the head of its hash, never its text)
      return { ...s, ttl_minutes: plan.ttl_minutes ?? null, max_sends: plan.max_sends ?? null, mode: plan.mode ?? null, task: plan.task ? { chars: plan.task.chars, sha256: plan.task.sha256.slice(0, 12) } : null, plan_hash: typeof shown.plan_hash === 'string' ? shown.plan_hash : null, attach: shown.attach ?? null, receipts: shown.receipts ?? null, ...(at ? { changed_at: new Date(at.at).toISOString() } : {}) };
    });
    // the plans agents asked for: each with the service's own lines (what a person reads before opening), the asker's own
    // words beside them, and its parts for the board's node
    const pending = pendingPlans(root).map((p) => ({
      plan_hash: p.plan_hash, asked_at: p.asked_at, lines: planLines(p.plan, p.plan_hash), approve: `timmy approve ${p.plan_hash}`,
      // (a plan nobody has approved yet: its program's name is given as a person reads it, every hidden character written out)
      harness: p.plan.harness, program: shown(p.plan.program[0]!.split('/').pop() ?? ''), route: p.plan.route, folder: p.plan.cwd, mode: p.plan.mode,
      ttl_minutes: p.plan.ttl_minutes, max_sends: p.plan.max_sends, ...(p.note ? { note: p.note } : {}),
    }));
    send(res, scope, 200, {
      ok: true, project: { name: scope.project.name }, operator: true, here: here(req),
      engines, harnesses, endpoints: endpointRows((scope.keys ?? env) as NodeJS.ProcessEnv), sessions, not_listed: listed.json.not_listed ?? 0, pending,
      receipts: receiptsOf(root), skills,
    });
  });

  app.get('/api/master/skills/:id', ...guards, (req, res) => {
    res.set('Cache-Control', 'no-store');
    const scope = ctx.scopeOf(req);
    if (!scope) { res.status(404).json({ ok: false, error: NO_PROJECT }); return; }
    const r = readSkill(scope.project.root, String(req.params.id ?? ''));
    send(res, scope, r.ok ? 200 : 404, r);
  });

  app.post('/api/master/sessions', ...guards, ctx.json, (req, res) => {
    const scope = operator(req, res, true);
    if (!scope) return;
    const b = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const harness = b.harness === undefined ? undefined : text(b.harness, 32);
    const program = b.program === undefined ? undefined : Array.isArray(b.program) && b.program.every((w) => typeof w === 'string') ? (b.program as string[]) : null;
    const route = b.route === undefined || b.route === '' ? undefined : text(b.route, 260);
    // round R24 (slice 4): one task for the program (a note's Branch). Its text is handed to the program and kept nowhere.
    if (b.task !== undefined && (typeof b.task !== 'string' || !b.task.trim() || b.task.length > TASK_MAX + 200)) { res.status(400).json({ ok: false, error: `Not opened: a task is text of at most ${TASK_MAX} characters.` }); return; }
    const task = typeof b.task === 'string' ? b.task : undefined;
    if (harness === null || program === null || route === null) { res.status(400).json({ ok: false, error: 'Say what to open: { harness: <id> } or { program: [words…] }, and optionally { route: "<endpoint>:<model>" }.' }); return; }
    // a limit that is not a whole number is refused, never read as "the default": the person asked for some limit
    for (const k of ['ttl', 'maxSends'] as const) {
      if (b[k] !== undefined && whole(b[k]) === undefined) { res.status(400).json({ ok: false, error: `Not opened: ${k} is a whole number (${k === 'ttl' ? 'minutes the session lasts' : 'sends an agent may make'}).` }); return; }
    }
    if (b.agents !== undefined && typeof b.agents !== 'boolean') { res.status(400).json({ ok: false, error: 'Not opened: agents is true or false (whether agents may use the session).' }); return; }
    answer(res, scope, openSession({
      ...(harness !== undefined ? { harness } : {}), ...(program !== undefined ? { program } : {}), ...(route !== undefined ? { route } : {}),
      ...(task !== undefined ? { task } : {}),
      allowAgents: b.agents === true, ...(whole(b.ttl) !== undefined ? { ttl: whole(b.ttl)! } : {}), ...(whole(b.maxSends) !== undefined ? { maxSends: whole(b.maxSends)! } : {}),
    }, scope.project.root, optsOf(scope)));
  });

  // round R24 (slice 2): a plan an agent asked for. Opening starts a program, so it is the operator's, from a page on this
  // computer, like every other open; dismissing is taken there too (it answers the agent's ask).
  const hashOf = (req: express.Request, res: express.Response): string | null => {
    const hash = String(req.params.hash ?? '');
    if (!/^[0-9a-f]{32}$/.test(hash)) { res.status(400).json({ ok: false, error: 'A plan is named by its hash (32 hex characters).' }); return null; }
    return hash;
  };
  app.post('/api/master/plans/:hash/open', ...guards, ctx.json, (req, res) => {
    const scope = operator(req, res, true);
    if (!scope) return;
    const hash = hashOf(req, res);
    if (!hash) return;
    answer(res, scope, openPlan(hash, scope.project.root, optsOf(scope)));
  });
  app.post('/api/master/plans/:hash/dismiss', ...guards, ctx.json, (req, res) => {
    const scope = operator(req, res, true);
    if (!scope) return;
    const hash = hashOf(req, res);
    if (!hash) return;
    answer(res, scope, dismissPlan(hash, scope.project.root, optsOf(scope)));
  });

  app.get('/api/master/sessions/:id/screen', ...guards, (req, res) => {
    const scope = operator(req, res, false);
    if (!scope) return;
    const id = idOf(req, res);
    if (!id) return;
    const asked = Number.parseInt(String(req.query.lines ?? ''), 10);
    const lines = Number.isInteger(asked) && asked > 0 ? Math.min(asked, SCREEN_LINES_MAX) : 120;
    const r = readSession(id, lines, scope.project.root, optsOf(scope));
    if (r.code === 0 && typeof r.json.screen === 'string') {
      const hash = sha256(r.json.screen);
      const now = (ctx.sessionOpts?.now ?? Date.now)();
      const last = seen.get(id);
      if (!last || last.hash !== hash) seen.set(id, { hash, at: now });
      const at = seen.get(id)!;
      send(res, scope, 200, { ...r.json, screen_sha256: hash, changed_at: new Date(at.at).toISOString(), quiet_ms: Math.max(0, now - at.at), observed_by: 'this companion, since it first read this screen' });
      return;
    }
    // a closed or lost session has no terminal left: that is its state, not a failed request (the page asks once more
    // between a Close and the next state it reads), so it answers with no screen and the service's own words
    if (r.json.state === 'closed' || r.json.state === 'lost') { seen.delete(id); send(res, scope, 200, { ok: true, schema: r.json.schema, id, state: r.json.state, screen: null, words: r.lines.join('\n') }); return; }
    answer(res, scope, r);
  });

  app.post('/api/master/sessions/:id/send', ...guards, ctx.json, (req, res) => {
    const scope = operator(req, res, true);
    if (!scope) return;
    const id = idOf(req, res);
    if (!id) return;
    const b = (req.body && typeof req.body === 'object' ? req.body : {}) as { text?: unknown; enter?: unknown };
    const typed = text(b.text, 16 * 1024);
    if (typed === null) { res.status(400).json({ ok: false, error: 'Say what to type: { text, enter? } (at most 16 KB).' }); return; }
    answer(res, scope, sendToSession(id, typed, b.enter !== false, scope.project.root, optsOf(scope)));
  });

  app.post('/api/master/sessions/:id/keys', ...guards, ctx.json, (req, res) => {
    const scope = operator(req, res, true);
    if (!scope) return;
    const id = idOf(req, res);
    if (!id) return;
    const keys = (req.body && typeof req.body === 'object' ? (req.body as { keys?: unknown }).keys : null);
    if (!Array.isArray(keys) || !keys.every((k) => typeof k === 'string' && k.length <= 16)) { res.status(400).json({ ok: false, error: 'Say which keys: { keys: ["Enter", "C-c", …] }.' }); return; }
    answer(res, scope, keysToSession(id, keys as string[], scope.project.root, optsOf(scope)));
  });

  app.post('/api/master/sessions/:id/interrupt', ...guards, ctx.json, (req, res) => {
    const scope = operator(req, res, true);
    if (!scope) return;
    const id = idOf(req, res);
    if (!id) return;
    answer(res, scope, interruptSession(id, scope.project.root, optsOf(scope)));
  });

  app.post('/api/master/sessions/:id/close', ...guards, ctx.json, (req, res) => {
    const scope = operator(req, res, true);
    if (!scope) return;
    const id = idOf(req, res);
    if (!id) return;
    const r = closeSession(id, scope.project.root, optsOf(scope));
    if (r.code === 0) seen.delete(id);
    answer(res, scope, r);
  });
}
