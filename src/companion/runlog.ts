/**
 * Round R24 (the operator's order of 2026-12-09, 15:15: "this has to have a logs page also … a logs section with live
 * logs"): the run log behind the app's Logs page.
 *
 * Nothing here is a second log. The page reads what the terminal Workbench's Logs tab reads (src/workbench/logs-tab.ts
 * readLogs: the project's receipts on the chain, its operations, its jobs' events and the store's other events), in the
 * same words. What was missing: a chat turn of the companion said its steps only to the page that started it. The
 * recorder below writes them to the store's event stream (src/bus publish), so every surface's log has them:
 *
 *   chat.turn.start   { turn, surface, model, where }
 *   chat.tool         { turn, call, name, status: asked | ran | refused | failed }
 *   chat.needs_you    { turn, ask, tool }           never what was asked: a NEEDS YOU can show text about to be typed
 *   chat.answer       { turn, ask, tool, choice, by: person | nobody }
 *   chat.turn.end     { turn, status, steps, model, receipt }
 *   chat.error        { turn, words }
 *
 * Each carries `words` (the log's one line) and `project_id` (so a shared store lists it for this project only, as the
 * reader's rule is). The answer's text is never written: the stream's deltas are not recorded.
 *
 *   GET  /api/master/log?sig=&max=  the log, oldest first, without the raw lines. `sig` is what the last answer gave:
 *                                   while the store's files have not changed the answer is { same: true } and nothing
 *                                   is read again, so a page may ask about once a second.
 *                                   Passing `?stream=1` or `Accept: text/event-stream` opens an SSE live stream.
 *   GET  /api/master/log/stream     SSE live stream of ingested/broadcast events (`event: log`).
 *   POST /api/master/log            ingest `{ v: 1, ts, kind, payload }`, append to `.timmy/receipts/runs.jsonl`,
 *                                   and broadcast immediately to connected SSE clients.
 *   GET  /api/master/log/row?key=   one row's raw line (the record it was read from), as the reader scrubbed it.
 *
 * Who may: the page's user, for their own project (the scope the companion gives every page).
 */
import express from 'express';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { busPath, publish, type BusEvent } from '../bus/index.js';
import { projectId } from '../project/index.js';
import { SESSION_VIA } from '../session/contract.js';
import { timmyHome } from '../setup/home.js';
import { sanitizePayloadForLog } from '../utils/agent-passport.js';
import { scrubHomes } from '../utils/home-scrub.js';
import { receiptsPath } from '../utils/receipts.js';
import { LOG_MAX_ASKED, readLogs, type ChainCheck, type LogEvent, type LogsData } from '../workbench/logs-tab.js';
import type { ChatRunTap, ChatUser } from './chat-run.js';

type Env = Record<string, string | undefined>;

export const RUN_LOG = '/api/master/log';
export const RUN_LOG_STREAM = '/api/master/log/stream';
export const RUN_LOG_ROW = '/api/master/log/row';
/** How many rows the page gets when it does not say. */
export const RUN_LOG_ROWS = 300;
/** A reading is made again after this long even when the store's files did not change (a job's events are in its own files). */
export const RUN_LOG_STALE_MS = 15_000;

const NO_PROJECT = 'No project is open for this page, so there is no log to read for it.';
const WORDS_MAX = 300;
const SSE_PING_MS = 25_000;

const cut = (v: unknown, max: number): string => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const short = (v: unknown): string => (typeof v === 'string' && v ? v.replace(/^sha256[:_]/, '').slice(0, 12) : '');

/**
 * The store a project's events are in, by the reader's own rule (src/workbench/logs-tab.ts readLogs): TIMMY_STORE of the
 * user's environment when it is set, else the project's own. The recorder writes where the reader reads.
 */
const storeDirOf = (root: string, env: Env): string | undefined => (env.TIMMY_STORE ? undefined : root);

// ── event validation for POST /api/master/log ───────────────────────────────────────────────────────────────────────────────

export type ValidateIngestResult =
  | { ok: true; event: BusEvent }
  | { ok: false; error: string };

/**
 * Validate a POST /api/master/log JSON payload of shape `{ v: 1, ts?, kind, payload? }`.
 */
export function validateIngestEvent(body: unknown, now: () => number = Date.now): ValidateIngestResult {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Body must be a JSON object of shape { v: 1, ts, kind, payload }.' };
  }
  const o = body as Record<string, unknown>;
  if (o.v !== 1) {
    return { ok: false, error: 'Invalid event version: expected v === 1.' };
  }
  if (typeof o.kind !== 'string' || !o.kind.trim() || o.kind.length > 120 || /[\u0000-\u001f\u007f]/.test(o.kind)) {
    return { ok: false, error: 'Invalid event kind: expected a non-empty string (<= 120 chars, no control chars).' };
  }
  let ts: string;
  if (o.ts === undefined || o.ts === null || o.ts === '') {
    ts = new Date(now()).toISOString();
  } else if (typeof o.ts === 'string' && Number.isFinite(Date.parse(o.ts))) {
    ts = o.ts;
  } else {
    return { ok: false, error: 'Invalid event timestamp: expected an ISO-8601 date string.' };
  }
  let payload: Record<string, unknown>;
  if (o.payload === undefined || o.payload === null) {
    payload = {};
  } else if (typeof o.payload === 'object' && !Array.isArray(o.payload)) {
    payload = o.payload as Record<string, unknown>;
  } else {
    return { ok: false, error: 'Invalid event payload: expected a JSON object.' };
  }
  return { ok: true, event: { v: 1, ts, kind: o.kind.trim(), payload } };
}

// ── the recorder ────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface RecorderOptions {
  /** where the events are written instead of the project's store (a test's) */
  dir?: (root: string) => string | undefined;
  /** the writer instead of the bus's publish (a test's) */
  write?: (kind: string, payload: Record<string, unknown>, dir: string | undefined) => void;
}

/**
 * A recorder for the companion's chat turns (src/companion/chat-run.ts `tap`): one closure per turn, which keeps the
 * turn's route and id so each event names them.
 */
export function chatRecorder(o: RecorderOptions = {}): (turn: { user: ChatUser; root: string; env: Env }) => ChatRunTap {
  const write = o.write ?? ((kind, payload, dir) => { publish(kind, payload, dir); });
  return ({ root, env }) => {
    const dir = o.dir ? o.dir(root) : storeDirOf(root, env);
    let project = '';
    try { project = projectId(root); } catch { project = ''; }
    let turn: string | null = null;
    let route: { model: string | null; where: string } = { model: null, where: '' };
    const say = (kind: string, payload: Record<string, unknown>): void => {
      // (an error's words can name a file under the home: no home path is written to the store)
      const words = typeof payload.words === 'string' ? { words: scrubHomes(payload.words, env as NodeJS.ProcessEnv) } : {};
      write(kind, { surface: 'companion', ...(project ? { project_id: project } : {}), ...(turn ? { turn } : {}), ...payload, ...words }, dir);
    };
    return (event, data) => {
      switch (event) {
        case 'route':
          route = { model: typeof data.model === 'string' ? data.model : null, where: cut(data.where ?? data.label, 80) };
          return;
        case 'turn':
          turn = typeof data.id === 'string' ? data.id : null;
          say('chat.turn.start', { model: route.model, where: route.where, words: `turn started · ${route.model ?? 'no model'}${route.where ? ` · ${route.where}` : ''}` });
          return;
        case 'tool': {
          const status = cut(data.status, 16);
          const name = cut(data.name, 64);
          say('chat.tool', { call: cut(data.call, 80), name, status, words: status === 'asked' ? `${name}: the model asked for it` : status === 'ran' ? `${name} ran` : status === 'refused' ? `${name} did not run: denied` : `${name} failed` });
          return;
        }
        case 'needs-you':
          say('chat.needs_you', { ask: cut(data.id, 80), tool: cut(data.tool, 64), words: `NEEDS YOU: ${cut(data.tool, 64)} waits for a person` });
          return;
        case 'answer':
          say('chat.answer', { ask: cut(data.id, 80), tool: cut(data.tool, 64), choice: cut(data.choice, 16), by: data.by === 'nobody' ? 'nobody' : 'person', words: cut(data.words, 160) });
          return;
        case 'done': {
          if (typeof data.turn === 'string' && !turn) turn = data.turn;
          const status = cut(data.status, 24) || 'ended';
          const steps = Number.isInteger(data.steps) ? (data.steps as number) : 0;
          const receipt = short(data.receipt);
          const model = typeof data.model === 'string' ? data.model : route.model;
          say('chat.turn.end', { status, steps, model, ...(receipt ? { receipt } : {}), words: `turn ${status} · ${steps} ${steps === 1 ? 'step' : 'steps'}${model ? ` · ${model}` : ''}${receipt ? ` · receipt ${receipt}` : ''}` });
          return;
        }
        case 'error':
          say('chat.error', { words: cut(data.words, WORDS_MAX) || 'the turn did not run' });
          return;
        default:
      }
    };
  };
}

// ── the routes ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface RunLogScope { project: { name: string; root: string }; env: Env }
export interface RunLogContext {
  withToken: express.RequestHandler;
  withUser: express.RequestHandler;
  scopeOf: (req: express.Request) => RunLogScope | null;
  now?: () => number;
  json?: express.RequestHandler;
}

export interface RunLogHandle {
  /** Broadcast an event immediately to all SSE clients watching `projectRoot`. */
  broadcast: (projectRoot: string, event: BusEvent) => number;
  /** Close all active SSE streams cleanly (called on server shutdown). */
  closeAll: () => void;
  /** Count currently connected SSE clients (optionally for a given project root). */
  clientCount: (projectRoot?: string) => number;
}

export interface LogRow {
  key: string;
  source: LogEvent['source'];
  at: string;
  seq?: number;
  tag: string;
  summary: string;
  word: string;
  tone: LogEvent['status']['tone'];
  operation?: string;
  job?: string;
  hash?: string;
  /** which record the row was read from (a file and a line, from the project or ~) */
  where: string;
  /**
   * Round R24 (slice 2): what the row is about, from its own record, so a node of the Master board lists its own lines: a
   * chat step's turn, tool and call; a session receipt's session, event and who did it; or a live spawned agent/intent event.
   */
  ref?: LogRef;
}

export interface LogRef {
  turn?: string;
  tool?: string;
  call?: string;
  status?: string;
  session?: string;
  event?: string;
  by?: string;
  plan?: string;
  agent?: string;
  run?: string;
  folder?: string;
  intent?: string;
  stage?: string;
  passport?: string;
  attempt?: number;
}

const idText = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v) ? v : undefined);

/** What a row is about, read from the record it came from (the reader's own scrubbed line); nothing when it is not one of ours. */
export function refOf(e: LogEvent): LogRef | undefined {
  const chat = e.source === 'bus' && e.tag.startsWith('chat.');
  const liveAgent = e.source === 'bus' && (e.tag.startsWith('agent.') || e.tag.startsWith('intent.') || e.tag.startsWith('drop.'));
  if (!chat && !liveAgent && e.source !== 'receipt') return undefined;
  let o: Record<string, unknown>;
  try { const parsed: unknown = JSON.parse(e.raw.text); if (!parsed || typeof parsed !== 'object') return undefined; o = parsed as Record<string, unknown>; } catch { return undefined; }
  const ref: LogRef = {};
  if (chat) {
    const p = (o.payload && typeof o.payload === 'object' ? o.payload : {}) as Record<string, unknown>;
    const turn = idText(p.turn, 80); if (turn) ref.turn = turn;
    const tool = idText(p.name ?? p.tool, 64); if (tool) ref.tool = tool;
    const call = idText(p.call ?? p.ask, 80); if (call) ref.call = call;
    const status = idText(p.status ?? p.choice, 24); if (status) ref.status = status;
  } else if (liveAgent) {
    const p = (o.payload && typeof o.payload === 'object' ? o.payload : {}) as Record<string, unknown>;
    const agent = idText(p.agentId ?? p.agent, 80); if (agent) ref.agent = agent;
    const run = idText(p.runId ?? p.run, 120); if (run) ref.run = run;
    const folder = idText(p.folder ?? p.lane, 80); if (folder) ref.folder = folder;
    const intent = idText(p.intentId ?? p.intent, 80); if (intent) ref.intent = intent;
    const passport = idText(p.passportId, 80); if (passport) ref.passport = passport;
    const status = idText(p.status, 24); if (status) ref.status = status;
    if (Number.isInteger(p.attempt) && (p.attempt as number) >= 0) ref.attempt = p.attempt as number;
    const stage = idText(e.tag.split('.').slice(1).join('.'), 32); if (stage) ref.stage = stage;
  } else {
    if (o.via !== SESSION_VIA) return undefined;
    const src = (Array.isArray(o.sources) && o.sources[0] && typeof o.sources[0] === 'object' ? o.sources[0] : {}) as Record<string, unknown>;
    const session = idText(src.session, 40); if (session) ref.session = session;
    const event = idText(src.event, 24); if (event) ref.event = event;
    const by = idText(src.by, 16); if (by) ref.by = by;
    const plan = idText(o.plan_hash, 40); if (plan) ref.plan = plan;
    const status = idText(o.status, 16); if (status) ref.status = status;
  }
  return Object.keys(ref).length ? ref : undefined;
}

const rowOf = (e: LogEvent): LogRow => {
  const ref = refOf(e);
  return {
    key: e.key, source: e.source, at: e.at, ...(e.seq !== undefined ? { seq: e.seq } : {}), tag: e.tag, summary: e.summary,
    word: e.status.word, tone: e.status.tone, ...(e.operation ? { operation: e.operation } : {}), ...(e.job ? { job: e.job } : {}),
    ...(e.hash ? { hash: e.hash.replace(/^sha256[:_]/, '').slice(0, 12) } : {}), where: e.raw.where, ...(ref ? { ref } : {}),
  };
};

/** The chain's state in the page's words: verified only when verifyChain verified it in this reading. */
export function chainWords(ch: ChainCheck): { state: ChainCheck['state']; words: string; count: number } {
  const n = (k: number): string => `${k.toLocaleString('en-US')} receipt${k === 1 ? '' : 's'}`;
  const bad = ch.incidents.map((x) => `epoch ${x.epoch} does not verify: ${x.reason}`).join('; ');
  const words = ch.state === 'verified' ? `chain verified: ${n(ch.count)}, in this reading`
    : ch.state === 'partial' ? `epoch ${ch.current.epoch} verified: ${n(ch.current.count)}; ${bad}`
      : ch.state === 'broken' ? `chain does not verify${ch.brokenAt ? ` at ${ch.brokenAt}` : ''}: ${ch.reason ?? 'no reason given'}`
        : ch.state === 'empty' ? 'no receipts yet'
          : `the store could not be read: ${ch.reason ?? 'no reason given'}`;
  return { state: ch.state, words, count: ch.count };
}

export function mountRunLog(app: express.Express, ctx: RunLogContext): RunLogHandle {
  const now = ctx.now ?? Date.now;
  const jsonParser = ctx.json ?? express.json({ limit: '64kb' });
  /** the last reading of each project, kept while the store's files and the clock's window say nothing changed */
  const kept = new Map<string, { sig: string; data: LogsData; rows: LogRow[] }>();
  /** connected SSE clients per project root */
  const streams = new Map<string, Set<express.Response>>();

  const sigOf = (scope: RunLogScope, max: number): string => {
    const root = scope.project.root;
    const dir = storeDirOf(root, scope.env);
    const files = [...new Set([receiptsPath('runs', dir), busPath(dir)])];
    const parts = files.map((f) => { try { const st = statSync(f); return `${st.size}:${Math.floor(st.mtimeMs)}`; } catch { return 'none'; } });
    return createHash('sha256').update(`${root}\n${parts.join('|')}\n${Math.floor(now() / RUN_LOG_STALE_MS)}\n${max}`).digest('hex').slice(0, 20);
  };
  const reading = (scope: RunLogScope, max: number, sig: string): { sig: string; data: LogsData; rows: LogRow[] } => {
    const had = kept.get(scope.project.root);
    if (had && had.sig === sig) return had;
    const data = readLogs({ home: timmyHome(scope.env as NodeJS.ProcessEnv), root: scope.project.root, env: scope.env as NodeJS.ProcessEnv, max, now: now() });
    // (the reader lists the newest first; a log reads downward, the newest last)
    const made = { sig, data, rows: data.events.slice().reverse().map(rowOf) };
    kept.set(scope.project.root, made);
    return made;
  };
  const send = (res: express.Response, scope: RunLogScope, status: number, body: unknown): void => {
    res.status(status).set('Cache-Control', 'no-store').type('application/json').send(scrubHomes(JSON.stringify(body), scope.env as NodeJS.ProcessEnv));
  };
  const maxOf = (req: express.Request): number => {
    const asked = Number.parseInt(String(req.query.max ?? ''), 10);
    return Number.isInteger(asked) && asked > 0 ? Math.min(asked, LOG_MAX_ASKED) : RUN_LOG_ROWS;
  };

  const broadcast = (projectRoot: string, event: BusEvent): number => {
    kept.delete(projectRoot);
    const set = streams.get(projectRoot);
    if (!set || set.size === 0) return 0;
    const frame = `event: log\ndata: ${JSON.stringify(event)}\n\n`;
    let sent = 0;
    for (const res of [...set]) {
      if (res.writableEnded || res.destroyed) {
        set.delete(res);
        continue;
      }
      try {
        res.write(frame);
        sent += 1;
      } catch {
        set.delete(res);
      }
    }
    if (set.size === 0) streams.delete(projectRoot);
    return sent;
  };

  const openSse = (req: express.Request, res: express.Response): void => {
    const scope = ctx.scopeOf(req);
    if (!scope) { res.status(404).json({ ok: false, error: NO_PROJECT }); return; }
    const root = scope.project.root;
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write(`event: ready\ndata: ${JSON.stringify({ ok: true, project: scope.project.name })}\n\n`);

    let set = streams.get(root);
    if (!set) { set = new Set(); streams.set(root, set); }
    set.add(res);

    const ping = setInterval(() => {
      if (res.writableEnded || res.destroyed) return;
      try { res.write(': ping\n\n'); } catch { /* closed */ }
    }, SSE_PING_MS);
    ping.unref();

    const cleanup = (): void => {
      clearInterval(ping);
      const current = streams.get(root);
      if (current) {
        current.delete(res);
        if (current.size === 0) streams.delete(root);
      }
    };
    req.on('close', cleanup);
    res.on('close', cleanup);
  };

  app.get(RUN_LOG_STREAM, ctx.withToken, ctx.withUser, openSse);

  app.get(RUN_LOG, ctx.withToken, ctx.withUser, (req, res) => {
    const accept = String(req.headers.accept ?? '');
    if (req.query.stream === '1' || (accept.includes('text/event-stream') && !accept.includes('application/json'))) {
      openSse(req, res);
      return;
    }
    res.set('Cache-Control', 'no-store');
    const scope = ctx.scopeOf(req);
    if (!scope) { res.status(404).json({ ok: false, error: NO_PROJECT }); return; }
    const max = maxOf(req);
    const sig = sigOf(scope, max);
    if (typeof req.query.sig === 'string' && req.query.sig === sig) { res.json({ ok: true, same: true, sig }); return; }
    let r: ReturnType<typeof reading>;
    try { r = reading(scope, max, sig); } catch (e) { send(res, scope, 500, { ok: false, error: `The log could not be read: ${e instanceof Error ? e.message : String(e)}` }); return; }
    send(res, scope, 200, {
      ok: true, sig, at: r.data.at, project: { name: scope.project.name }, chain: { ...chainWords(r.data.chain), store: r.data.chain.store },
      events: r.rows, listed: r.rows.length, more: r.data.more, notes: r.data.notes.slice(0, 5),
    });
  });

  app.post(RUN_LOG, ctx.withToken, ctx.withUser, jsonParser, (req, res) => {
    res.set('Cache-Control', 'no-store');
    const scope = ctx.scopeOf(req);
    if (!scope) { res.status(404).json({ ok: false, error: NO_PROJECT }); return; }
    const validated = validateIngestEvent(req.body, now);
    if (!validated.ok) {
      res.status(400).json({ ok: false, error: validated.error });
      return;
    }
    const dir = storeDirOf(scope.project.root, scope.env);
    let pid = '';
    try { pid = projectId(scope.project.root); } catch { pid = ''; }
    const scrubbedPayload = sanitizePayloadForLog(
      JSON.parse(scrubHomes(JSON.stringify(validated.event.payload), scope.env as NodeJS.ProcessEnv)) as Record<string, unknown>,
      { env: scope.env },
    );
    const envelope: BusEvent = {
      v: 1,
      ts: validated.event.ts,
      kind: validated.event.kind,
      payload: dir === undefined && pid && !scrubbedPayload.project_id
        ? { ...scrubbedPayload, project_id: pid }
        : scrubbedPayload,
    };
    try {
      const target = busPath(dir);
      mkdirSync(dirname(target), { recursive: true });
      appendFileSync(target, JSON.stringify(envelope) + '\n', 'utf8');
    } catch (e) {
      send(res, scope, 500, { ok: false, error: `The event could not be appended: ${e instanceof Error ? e.message : String(e)}` });
      return;
    }
    const clients = broadcast(scope.project.root, envelope);
    send(res, scope, 201, { ok: true, event: envelope, clients });
  });

  app.get(RUN_LOG_ROW, ctx.withToken, ctx.withUser, (req, res) => {
    res.set('Cache-Control', 'no-store');
    const scope = ctx.scopeOf(req);
    if (!scope) { res.status(404).json({ ok: false, error: NO_PROJECT }); return; }
    const key = typeof req.query.key === 'string' ? req.query.key.slice(0, 400) : '';
    if (!key) { res.status(400).json({ ok: false, error: 'Say which row: ?key=<the row’s key>.' }); return; }
    const max = maxOf(req);
    let r: ReturnType<typeof reading>;
    try { r = reading(scope, max, sigOf(scope, max)); } catch (e) { send(res, scope, 500, { ok: false, error: `The log could not be read: ${e instanceof Error ? e.message : String(e)}` }); return; }
    const e = r.data.events.find((x) => x.key === key);
    if (!e) { res.status(404).json({ ok: false, error: 'That row is not among the rows this reading lists (it may be older than the newest listed).' }); return; }
    send(res, scope, 200, { ok: true, key, where: e.raw.where, raw: e.raw.text });
  });

  const closeAll = (): void => {
    for (const set of streams.values()) {
      for (const res of set) {
        try { res.end(); } catch { /* closed */ }
      }
      set.clear();
    }
    streams.clear();
  };

  const clientCount = (projectRoot?: string): number => {
    if (projectRoot) return streams.get(projectRoot)?.size ?? 0;
    let total = 0;
    for (const set of streams.values()) total += set.size;
    return total;
  };

  return { broadcast, closeAll, clientCount };
}
