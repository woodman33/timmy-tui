import { randomBytes } from 'node:crypto';
import { accessSync, constants, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync, watch } from 'fs';
import { join, basename, dirname } from 'path';
import { homedir } from 'os';
import { appendReceipt } from '../utils/receipts.js';
import { createPlan, armPlan, type DispatchPlan } from '../utils/dispatch.js';
import { issueApproval } from '../utils/approvals.js';
import { publish, type BusEvent } from '../bus/index.js';
import { hashFile } from '../project/intake.js';
import { sameFolder } from '../project/index.js';
import {
  buildIsolatedAgentEnv,
  passportSummary,
  redactPassportSecrets,
  resolveAgentPassport,
  sanitizePayloadForLog,
  type AgentPassport,
  type AgentPassportVault,
} from '../utils/agent-passport.js';
import {
  postToMasterLog,
  processIntentFile,
  type IntentDropOutcome,
  type MasterLogPoster,
  type OpenHandsPredictor,
} from '../taskforge/intent.js';
import { logger } from '../utils/logger.js';
import {
  DropRateLimiter,
  isChecksumCompanion,
  lockInboxPermissions,
  toRateLimiter,
  verifyPayloadChecksum,
  type ChecksumOptions,
  type ChecksumVerdict,
  type DropRateLimitConfig,
  type DropRejection,
} from './security.js';

// CONTROL PLANE (ORDER control-plane-k3e7) — HOT-DROP. ~/timmy/drop/<lane>/ is
// a watched inbox; folder name = lane; .rules.cue per folder maps glob -> plan
// template. On drop: drop.intake receipt (path, sha, lane) -> dispatch ->
// result to ~/timmy/out/<lane>/ + a board shape via the slate compiler.
//
// Folder-convention agent spawning:
//   ~/timmy/drop/inbox-<agentId>/<file>  -> folder name IS the agent identity;
//   credentials resolve through Agent Pass ($AGENT_PASS_<NAME> / scoped proxy tokens,
//   never raw API keys); emits agent.start, drop.result, agent.done to bus + /api/master/log.
//   ~/timmy/drop/intents/<task>.intent   -> TaskForge Predict-Verify-Recode pipeline.
export const dropRoot = (): string => process.env.TIMMY_DROP_ROOT || join(homedir(), 'timmy', 'drop');
export const outRoot = (): string => process.env.TIMMY_OUT_ROOT || join(homedir(), 'timmy', 'out');

export const INBOX_PREFIX = 'inbox-';
export const INTENTS_FOLDER = 'intents';

const INBOX_FOLDER_RE = /^inbox-([a-z0-9][a-z0-9._-]{0,62})$/i;

/**
 * Extract the agent identity from a folder-convention inbox name (`inbox-sam` -> `sam`).
 * Returns null if the folder does not follow the `inbox-<agentId>` convention.
 */
export function parseInboxAgentFolder(folderName: string): string | null {
  const m = INBOX_FOLDER_RE.exec(folderName.trim());
  return m ? m[1].toLowerCase() : null;
}

export const SHIPPED_RULES: Record<string, string> = {
  defold: `// defold lane: Spine/rive sources trigger a build\n"*.riv": "defold-build"\n"*.spine": "defold-build"\n`,
  houdini: `// houdini lane: reference sheets feed SceneForge\n"*.png": "houdini-sceneforge"\n"*.jpg": "houdini-sceneforge"\n`,
  observer: `// observer lane: stills/clips go to Roboflow detection (honest not_configured without key)\n"*.png": "observer-roboflow"\n"*.mp4": "observer-roboflow"\n`,
};

export function ensureDropLanes(dir?: string): string[] {
  const root = dir ?? dropRoot();
  const lanes = Object.keys(SHIPPED_RULES);
  for (const lane of lanes) {
    const d = join(root, lane);
    mkdirSync(d, { recursive: true });
    const rp = join(d, '.rules.cue');
    if (!existsSync(rp)) writeFileSync(rp, SHIPPED_RULES[lane], 'utf8');
  }
  return lanes;
}

export function loadRules(lane: string, dir?: string): { glob: string; template: string }[] {
  const rp = join(dir ?? dropRoot(), lane, '.rules.cue');
  if (!existsSync(rp)) return [];
  return parseRules(readFileSync(rp, 'utf8'));
}

/** A lane's rules: its .rules.cue, or the shipped rules while a shipped lane has not been made yet. */
export function laneRules(lane: string, dir?: string): { glob: string; template: string }[] {
  if (existsSync(join(dir ?? dropRoot(), lane, '.rules.cue')) || !SHIPPED_RULES[lane]) return loadRules(lane, dir);
  return parseRules(SHIPPED_RULES[lane]);
}

/** The lanes: the shipped ones and every visible folder of the drop root that has a .rules.cue. */
export function laneNames(dir?: string): string[] {
  const root = dir ?? dropRoot();
  const own = readFileSyncDir(root).filter(n => !n.startsWith('.') && existsSync(join(root, n, '.rules.cue')));
  return [...new Set([...Object.keys(SHIPPED_RULES), ...own])].sort();
}

/** Visible `inbox-<agentId>` folders currently under the drop root. */
export function inboxFolders(dir?: string): string[] {
  const root = dir ?? dropRoot();
  return readFileSyncDir(root)
    .filter((n) => !n.startsWith('.') && parseInboxAgentFolder(n) !== null)
    .filter((n) => {
      try { return lstatSync(join(root, n)).isDirectory(); } catch { return false; }
    })
    .sort();
}

function parseRules(text: string): { glob: string; template: string }[] {
  return text
    .split('\n')
    .map(l => l.trim())
    .filter(l => l && !l.startsWith('//'))
    .map(l => {
      const m = l.match(/^"([^"]+)"\s*:\s*"([^"]+)"/);
      return m ? { glob: m[1], template: m[2] } : null;
    })
    .filter((x): x is { glob: string; template: string } => Boolean(x));
}

const globToRe = (g: string): RegExp =>
  new RegExp('^' + g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i');

/** The first rule of the lane whose glob takes the file's name. */
export function matchRule(lane: string, file: string, dir?: string): { glob: string; template: string } | null {
  for (const r of loadRules(lane, dir)) {
    if (globToRe(r.glob).test(basename(file))) return r;
  }
  return null;
}

export function matchTemplate(lane: string, file: string, dir?: string): string | null {
  return matchRule(lane, file, dir)?.template ?? null;
}

// Read in pieces, so a large drop is never held whole.
const shaOfFile = (p: string): string => hashFile(p);

// What each shipped template's tool needs before it could run. No drop rule starts its tool yet (there is no runner),
// so a tool that is set up is reported as not started.
const TOOLS: Record<string, { id: 'roboflow' | 'sceneforge' | 'defold'; label: string; ready: () => boolean; unset: string }> = {
  'observer-roboflow': { id: 'roboflow', label: 'Roboflow detection', ready: () => Boolean(process.env.ROBOFLOW_API_KEY), unset: 'Roboflow detection needs ROBOFLOW_API_KEY' },
  // SceneForge is in the forge lane, inert unless TIMMY_FORGE=1 (DOCTRINE §1, decisions.md D1). It used to count as
  // ready whenever the working folder held src/forge/sheet.ts, which said nothing about the tool.
  'houdini-sceneforge': { id: 'sceneforge', label: 'SceneForge', ready: () => process.env.TIMMY_FORGE === '1', unset: 'SceneForge is in the forge lane, which is off unless TIMMY_FORGE=1 (decisions.md D1)' },
  'defold-build': { id: 'defold', label: 'a Defold build', ready: () => Boolean(process.env.TIMMY_DEFOLD_BUILD), unset: 'a Defold build needs TIMMY_DEFOLD_BUILD' },
};

/** What became of the work a drop's rule or folder-convention handler took. */
export type DropStatus = 'unrouted' | 'not_configured' | 'not_started' | 'spawned' | 'spawn_failed' | 'intent_done' | 'intent_failed'
  /** Security hardening (./security.ts): silently skipped by the per-agent rate limiter. */
  | 'rate_limited'
  /** Security hardening (./security.ts): payload SHA-256 failed pre-spawn verification; no agent was spawned. */
  | 'checksum_mismatch';

export interface SpawnedInboxAgentContext {
  readonly agentId: string;
  readonly runId: string;
  readonly folder: string;
  readonly file: string;
  readonly relativePath: string;
  readonly sha: string;
  readonly passport: AgentPassport;
  readonly isolatedEnv: Record<string, string>;
  readonly promptPreview: string;
}

export interface ResolvedDropStore {
  /** Directory passed to appendReceipt/publish (undefined uses TIMMY_STORE when set). */
  receiptDir: string | undefined;
  /** Optional project id stamped on events/receipts so shared TIMMY_STORE attributes them cleanly. */
  projectId?: string;
  /** Project root used to route SSE broadcasts consistently with the written log. */
  broadcastRoot?: string;
}

export interface DropRuntimeOptions {
  /** Override store directory for receipts/bus events (defaults to drop dir or cwd). */
  receiptDir?: string;
  /** Optional project id stamped on events/receipts (for shared TIMMY_STORE mode). */
  projectId?: string;
  /** Dynamic per-operation store/project resolver so writes and broadcasts stay aligned across project switches. */
  resolveStore?: () => ResolvedDropStore;
  /** Environment variables used for Agent Pass resolution. */
  env?: Record<string, string | undefined>;
  /** Custom Agent Pass vault (optional, for test isolation). */
  vault?: AgentPassportVault;
  /** Optional POST target for `/api/master/log`. */
  masterLog?: MasterLogPoster;
  /** Optional event hook called for every published bus event (with the operation's broadcastRoot when resolved). */
  onEvent?: (ev: BusEvent, broadcastRoot?: string) => void;
  /** Optional custom spawned-agent runner for `inbox-<agentId>` drops. */
  spawnAgent?: (ctx: SpawnedInboxAgentContext) => Promise<{ ok: boolean; summary?: string; error?: string }> | { ok: boolean; summary?: string; error?: string };
  /** Optional callback for TaskForge `.intent` drop outcomes. */
  onIntentOutcome?: (outcome: IntentDropOutcome) => void;
  /** Optional OpenHands HTTP API URL for `.intent` prediction. */
  openhandsUrl?: string;
  /** Optional OpenHands CLI binary for `.intent` prediction. */
  openhandsCli?: string;
  /** Optional custom predictor for `.intent` drops. */
  predictor?: OpenHandsPredictor;
  /**
   * Per-agent drop rate limit for `inbox-<agentId>` drops. A DropRateLimiter instance (shared state), a config, or
   * false to disable. Unset: the process-wide limiter from TIMMY_DROP_RATE_MAX (default 30) per
   * TIMMY_DROP_RATE_WINDOW_MS (default 60000) with TIMMY_DROP_RATE_COOLDOWN_MS cooldown (default = window).
   * Excess drops are skipped silently: no agent.start, no bus event, no throw.
   */
  rateLimit?: DropRateLimiter | DropRateLimitConfig | false;
  /** Pre-spawn payload SHA-256 verification (sidecar `<file>.sha256`, SHA256SUMS manifest, explicit map, TOCTOU re-hash). */
  checksum?: ChecksumOptions;
  /** Called for every refused inbox drop (rate-limited or checksum mismatch), for audit hooks. */
  onRejection?: (rejection: DropRejection) => void;
}

/** Rate-limit gate: a silent, side-effect-free skip result when the agent is over its threshold, else null. */
function rateLimitedResult(file: string, agentId: string, opts: DropRuntimeOptions): DropResult | null {
  const limiter = toRateLimiter(opts.rateLimit);
  if (!limiter) return null;
  const d = limiter.check(agentId);
  if (d.allowed) return null;
  const lane = basename(dirname(file));
  const at = `${lane}/${basename(file)}`;
  const why = `rate limited: agent ${agentId} is over ${limiter.max} drops per ${limiter.windowMs} ms; retry in ${d.retryAfterMs} ms`;
  try { opts.onRejection?.({ kind: 'rate_limited', agentId, path: file, at, reason: why, retryAfterMs: d.retryAfterMs }); } catch { /* audit hooks never break the watcher */ }
  return {
    lane, file, sha: '', template: `inbox-agent:${agentId}`, status: 'rate_limited', rule: '*', why, armed: false,
    receipts: { intake: '', result: '' }, agentId,
  };
}

/**
 * Checksum refusal: seals a failed drop.result receipt (error_class checksum_mismatch), publishes `drop.rejected`
 * on the bus (which the companion broadcasts on the master log SSE stream) and writes a structured warn log line.
 * Returns the result and the bus event; the caller posts the event to /api/master/log.
 */
function recordChecksumRejection(
  file: string, agentId: string, runId: string, passportId: string, verdict: ChecksumVerdict,
  opts: DropRuntimeOptions, target: { receiptDir: string | undefined; projectId?: string; broadcastRoot?: string },
  intakeHash: string,
): { result: DropResult; ev: BusEvent } {
  const lane = basename(dirname(file));
  const at = `${lane}/${basename(file)}`;
  const reason = verdict.reason ?? 'checksum mismatch';
  const rejection: DropRejection = {
    kind: 'checksum_mismatch', agentId, runId, path: file, at, reason,
    intakeSha: verdict.intakeSha, actualSha: verdict.actualSha, expectedSha: verdict.expectedSha, source: verdict.source,
  };
  const result = appendReceipt('runs', {
    kind: 'run', subject: `drop.rejected ${at}`, policy: 'auto', status: 'failed', error_class: 'checksum_mismatch',
    ...(target.projectId ? { project_id: target.projectId } : {}),
    lane, agent_id: agentId, passport_id: passportId, sha: verdict.intakeSha, actual_sha: verdict.actualSha,
    expected_sha: verdict.expectedSha ?? null, checksum_source: verdict.source ?? null, reason, spans: [], artifacts: [],
  } as unknown as Parameters<typeof appendReceipt>[1], target.receiptDir);
  const ev = publish('drop.rejected', {
    lane, agentId, runId, path: at, sha: verdict.intakeSha, actualSha: verdict.actualSha, expectedSha: verdict.expectedSha ?? null,
    source: verdict.source ?? null, status: 'checksum_mismatch', reason, passportId, receipt: result.hash,
    words: `refused to spawn ${agentId}: ${reason}`,
    ...(target.projectId ? { project_id: target.projectId } : {}),
  }, target.receiptDir);
  if (opts.onEvent) opts.onEvent(ev, target.broadcastRoot);
  logger.warn('[drop] checksum rejection', JSON.stringify(rejection));
  try { opts.onRejection?.(rejection); } catch { /* audit hooks never break the watcher */ }
  return {
    ev,
    result: {
      lane, file, sha: verdict.intakeSha, template: `inbox-agent:${agentId}`, status: 'checksum_mismatch', rule: '*',
      why: `refused to spawn ${agentId}: ${reason}`, armed: false, receipts: { intake: intakeHash, result: result.hash },
      agentId, runId, passportId,
    },
  };
}

export interface DropResult {
  lane: string; file: string; sha: string; template: string | null; status: DropStatus; out?: string;
  /** The glob of the rule that took the file (`*.png`), or null. */
  rule: string | null;
  /** The status in plain words. */
  why: string;
  /** Whether the dispatch plan was armed. Its draft is refused by schemas/dispatch.cue, so false. */
  armed: boolean;
  /** The two receipts sealed for the drop. */
  receipts: { intake: string; result: string };
  /** Agent identity when spawned from an `inbox-<agentId>` folder or `.intent` contract. */
  agentId?: string;
  /** Unique run identifier for live board tracking. */
  runId?: string;
  /** Agent Pass passport identifier (never contains raw credentials). */
  passportId?: string;
  /** Variable-only credential references (`$AGENT_PASS_<NAME>`). */
  credentialRefs?: Readonly<Record<string, string>>;
}

function readSafePreview(file: string, redactOpts: { env?: Record<string, string | undefined>; vault?: AgentPassportVault }): string {
  try {
    const raw = readFileSync(file, 'utf8').slice(0, 2048);
    return redactPassportSecrets(raw, redactOpts).replace(/\s+/g, ' ').trim().slice(0, 240);
  } catch {
    return '';
  }
}

/**
 * Folder-convention agent drop (`inbox-<agentId>/<file>`):
 *   - Folder name IS the agent identity.
 *   - Credentials resolve strictly through Agent Pass (`$AGENT_PASS_<NAME>` + scoped proxy tokens).
 *   - Emits `agent.start`, `drop.result`, and `agent.done` (or `agent.error`) to the event bus and POSTs to `/api/master/log`.
 */
export async function processInboxDropAsync(
  file: string,
  agentId: string,
  dir?: string,
  opts: DropRuntimeOptions = {},
): Promise<DropResult> {
  const target = opts.resolveStore ? opts.resolveStore() : { receiptDir: opts.receiptDir ?? dir, projectId: opts.projectId };
  const receiptDir = target.receiptDir;
  const projectTag = target.projectId;
  const broadcastRoot = target.broadcastRoot;
  const env = opts.env ?? process.env;
  const limited = rateLimitedResult(file, agentId, opts);
  if (limited) return limited;
  const lane = basename(dirname(file));
  const name = basename(file);
  const at = `${lane}/${name}`;
  const sha = shaOfFile(file);
  const runId = `drop_${agentId}_${sha.slice(0, 8)}_${randomBytes(3).toString('hex')}`;

  const passport = resolveAgentPassport(agentId, env, { dir: broadcastRoot ?? receiptDir, vault: opts.vault });
  const isolatedEnv = buildIsolatedAgentEnv(passport, env);
  const redactOpts = { env, vault: opts.vault };
  const promptPreview = readSafePreview(file, redactOpts);

  const emit = async (kind: string, payload: Record<string, unknown>): Promise<BusEvent> => {
    const withProject = projectTag && !payload.project_id ? { ...payload, project_id: projectTag } : payload;
    const clean = sanitizePayloadForLog(withProject, redactOpts);
    const ev = publish(kind, clean, receiptDir);
    if (opts.onEvent) opts.onEvent(ev, broadcastRoot);
    await postToMasterLog(ev, opts.masterLog);
    return ev;
  };

  const intake = appendReceipt('runs', {
    kind: 'run',
    subject: `drop.intake ${at}`,
    policy: 'auto',
    status: 'ok',
    ...(projectTag ? { project_id: projectTag } : {}),
    path: at,
    sha,
    lane,
    agent_id: agentId,
    passport_id: passport.passportId,
    spans: [],
    artifacts: [],
  } as unknown as Parameters<typeof appendReceipt>[1], receiptDir);

  await emit('drop.intake', { lane, agentId, runId, path: at, sha, passportId: passport.passportId });

  // Pre-spawn integrity: re-hash (catches tampering since intake) and check any declared checksum.
  const verdict = verifyPayloadChecksum(file, sha, opts.checksum);
  if (!verdict.ok) {
    const { result: refused, ev } = recordChecksumRejection(file, agentId, runId, passport.passportId, verdict, opts, target, intake.hash);
    await postToMasterLog(ev, opts.masterLog);
    return refused;
  }

  await emit('agent.start', {
    agentId,
    runId,
    folder: lane,
    file: name,
    path: at,
    sha,
    passportId: passport.passportId,
    clearance: passport.clearance,
    credentialRefs: passport.envRefs,
    status: 'working',
    words: `agent ${agentId} spawned from ${at}`,
  });

  let execOk = true;
  let execSummary = `spawned ${agentId} for ${name} via Agent Pass (${passport.passportId})`;
  let execError = '';

  if (opts.spawnAgent) {
    try {
      const res = await opts.spawnAgent({
        agentId,
        runId,
        folder: lane,
        file,
        relativePath: at,
        sha,
        passport,
        isolatedEnv,
        promptPreview,
      });
      execOk = Boolean(res.ok);
      if (res.summary) execSummary = redactPassportSecrets(res.summary, redactOpts);
      if (res.error) execError = redactPassportSecrets(res.error, redactOpts);
    } catch (err) {
      execOk = false;
      execError = redactPassportSecrets(err instanceof Error ? err.message : String(err), redactOpts);
    }
  }

  const dropStatus: DropStatus = execOk ? 'spawned' : 'spawn_failed';
  const outDir = join(outRoot(), lane);
  mkdirSync(outDir, { recursive: true });
  const board = sanitizePayloadForLog({
    lane,
    agentId,
    runId,
    file: name,
    sha,
    template: `inbox-agent:${agentId}`,
    rule: '*',
    status: dropStatus,
    why: execOk ? execSummary : execError || `agent ${agentId} failed`,
    armed: false,
    tool: 'agent-pass',
    passport: passportSummary(passport),
    nodes: [{ id: `live-${agentId}-${sha.slice(0, 8)}`, type: 'live', agentId, runId, lane, sha }],
  }, redactOpts);
  const outPath = join(outDir, `${name}.board.json`);
  writeFileSync(outPath, JSON.stringify(board, null, 2), 'utf8');
  const outAt = `${lane}/${name}.board.json`;

  const result = appendReceipt('runs', {
    kind: 'run',
    subject: `drop.result ${at}`,
    policy: 'auto',
    status: execOk ? 'ok' : 'failed',
    ...(projectTag ? { project_id: projectTag } : {}),
    ...(execOk ? {} : { error_class: 'agent_error' }),
    lane,
    agent_id: agentId,
    passport_id: passport.passportId,
    sha,
    template: `inbox-agent:${agentId}`,
    rule: '*',
    out: outAt,
    spans: [{ name: `inbox-agent ${agentId}`, kind: 'invoke_agent' }],
    artifacts: [outAt],
  } as unknown as Parameters<typeof appendReceipt>[1], receiptDir);

  await emit('drop.result', {
    lane,
    agentId,
    runId,
    sha,
    status: dropStatus,
    passportId: passport.passportId,
    credentialRefs: passport.envRefs,
    out: outAt,
    words: execOk ? execSummary : execError || `agent ${agentId} failed`,
  });

  if (execOk) {
    await emit('agent.done', {
      agentId,
      runId,
      folder: lane,
      file: name,
      path: at,
      sha,
      passportId: passport.passportId,
      credentialRefs: passport.envRefs,
      receipt: result.hash,
      status: 'ok',
      words: execSummary,
    });
  } else {
    await emit('agent.error', {
      agentId,
      runId,
      folder: lane,
      file: name,
      path: at,
      sha,
      passportId: passport.passportId,
      receipt: result.hash,
      status: 'failed',
      error: execError || 'spawned agent failed',
      words: `agent ${agentId} error: ${execError || 'failed'}`,
    });
  }

  return {
    lane,
    file,
    sha,
    template: `inbox-agent:${agentId}`,
    status: dropStatus,
    out: outPath,
    rule: '*',
    why: execOk ? execSummary : execError || `agent ${agentId} failed`,
    armed: false,
    receipts: { intake: intake.hash, result: result.hash },
    agentId,
    runId,
    passportId: passport.passportId,
    credentialRefs: passport.envRefs,
  };
}

/** Synchronous wrapper for folder-convention `inbox-<agentId>` drops (for CLI & sync callers). */
export function processInboxDrop(
  file: string,
  agentId: string,
  dir?: string,
  opts: DropRuntimeOptions = {},
): DropResult {
  const target = opts.resolveStore ? opts.resolveStore() : { receiptDir: opts.receiptDir ?? dir, projectId: opts.projectId };
  const receiptDir = target.receiptDir;
  const projectTag = target.projectId;
  const broadcastRoot = target.broadcastRoot;
  const env = opts.env ?? process.env;
  const limited = rateLimitedResult(file, agentId, opts);
  if (limited) return limited;
  const lane = basename(dirname(file));
  const name = basename(file);
  const at = `${lane}/${name}`;
  const sha = shaOfFile(file);
  const runId = `drop_${agentId}_${sha.slice(0, 8)}_${randomBytes(3).toString('hex')}`;

  const passport = resolveAgentPassport(agentId, env, { dir: broadcastRoot ?? receiptDir, vault: opts.vault });
  const redactOpts = { env, vault: opts.vault };
  const summary = `spawned ${agentId} for ${name} via Agent Pass (${passport.passportId})`;

  const emitSync = (kind: string, payload: Record<string, unknown>): void => {
    const withProject = projectTag && !payload.project_id ? { ...payload, project_id: projectTag } : payload;
    const clean = sanitizePayloadForLog(withProject, redactOpts);
    const ev = publish(kind, clean, receiptDir);
    if (opts.onEvent) opts.onEvent(ev, broadcastRoot);
    if (opts.masterLog) void postToMasterLog(ev, opts.masterLog);
  };

  const intake = appendReceipt('runs', {
    kind: 'run',
    subject: `drop.intake ${at}`,
    policy: 'auto',
    status: 'ok',
    ...(projectTag ? { project_id: projectTag } : {}),
    path: at,
    sha,
    lane,
    agent_id: agentId,
    passport_id: passport.passportId,
    spans: [],
    artifacts: [],
  } as unknown as Parameters<typeof appendReceipt>[1], receiptDir);

  emitSync('drop.intake', { lane, agentId, runId, path: at, sha, passportId: passport.passportId });

  const verdict = verifyPayloadChecksum(file, sha, opts.checksum);
  if (!verdict.ok) {
    const { result: refused, ev } = recordChecksumRejection(file, agentId, runId, passport.passportId, verdict, opts, target, intake.hash);
    if (opts.masterLog) void postToMasterLog(ev, opts.masterLog);
    return refused;
  }

  emitSync('agent.start', {
    agentId,
    runId,
    folder: lane,
    file: name,
    path: at,
    sha,
    passportId: passport.passportId,
    clearance: passport.clearance,
    credentialRefs: passport.envRefs,
    status: 'working',
    words: `agent ${agentId} spawned from ${at}`,
  });

  const outDir = join(outRoot(), lane);
  mkdirSync(outDir, { recursive: true });
  const board = sanitizePayloadForLog({
    lane,
    agentId,
    runId,
    file: name,
    sha,
    template: `inbox-agent:${agentId}`,
    rule: '*',
    status: 'spawned' as DropStatus,
    why: summary,
    armed: false,
    tool: 'agent-pass',
    passport: passportSummary(passport),
    nodes: [{ id: `live-${agentId}-${sha.slice(0, 8)}`, type: 'live', agentId, runId, lane, sha }],
  }, redactOpts);
  const outPath = join(outDir, `${name}.board.json`);
  writeFileSync(outPath, JSON.stringify(board, null, 2), 'utf8');
  const outAt = `${lane}/${name}.board.json`;

  const result = appendReceipt('runs', {
    kind: 'run',
    subject: `drop.result ${at}`,
    policy: 'auto',
    status: 'ok',
    ...(projectTag ? { project_id: projectTag } : {}),
    lane,
    agent_id: agentId,
    passport_id: passport.passportId,
    sha,
    template: `inbox-agent:${agentId}`,
    rule: '*',
    out: outAt,
    spans: [{ name: `inbox-agent ${agentId}`, kind: 'invoke_agent' }],
    artifacts: [outAt],
  } as unknown as Parameters<typeof appendReceipt>[1], receiptDir);

  emitSync('drop.result', {
    lane,
    agentId,
    runId,
    sha,
    status: 'spawned',
    passportId: passport.passportId,
    credentialRefs: passport.envRefs,
    out: outAt,
    words: summary,
  });
  emitSync('agent.done', {
    agentId,
    runId,
    folder: lane,
    file: name,
    path: at,
    sha,
    passportId: passport.passportId,
    credentialRefs: passport.envRefs,
    receipt: result.hash,
    status: 'ok',
    words: summary,
  });

  return {
    lane,
    file,
    sha,
    template: `inbox-agent:${agentId}`,
    status: 'spawned',
    out: outPath,
    rule: '*',
    why: summary,
    armed: false,
    receipts: { intake: intake.hash, result: result.hash },
    agentId,
    runId,
    passportId: passport.passportId,
    credentialRefs: passport.envRefs,
  };
}

export function processDrop(file: string, dir?: string, opts?: DropRuntimeOptions): DropResult {
  const root = dir ?? dropRoot();
  const lane = basename(dirname(file));
  const inboxAgent = parseInboxAgentFolder(lane);
  if (inboxAgent) {
    return processInboxDrop(file, inboxAgent, dir, opts);
  }
  const target = opts?.resolveStore ? opts.resolveStore() : { receiptDir: opts?.receiptDir ?? dir, projectId: opts?.projectId };
  const receiptDir = target.receiptDir;
  const projectTag = target.projectId;
  const broadcastRoot = target.broadcastRoot;
  const name = basename(file);
  // Receipts and events name the file by where it sits in the drop folder (lane/name), never by a full path.
  const at = `${lane}/${name}`;
  const sha = shaOfFile(file);
  const intake = appendReceipt('runs', { kind: 'run', subject: `drop.intake ${at}`, policy: 'human-gated', status: 'ok', ...(projectTag ? { project_id: projectTag } : {}), path: at, sha, lane, spans: [], artifacts: [] } as unknown as Parameters<typeof appendReceipt>[1], receiptDir);
  const intakeEv = publish('drop.intake', { lane, path: at, sha, ...(projectTag ? { project_id: projectTag } : {}) }, receiptDir);
  if (opts?.onEvent) opts.onEvent(intakeEv, broadcastRoot);
  if (opts?.masterLog) void postToMasterLog(intakeEv, opts.masterLog);
  const rule = matchRule(lane, file, root);
  const template = rule?.template ?? null;
  const outDir = join(outRoot(), lane);
  mkdirSync(outDir, { recursive: true });
  const tool = template ? TOOLS[template] ?? null : null;
  // dispatch (plan -> approval -> arm) so the drop is on the governed spine
  const plan = {
    schema_version: 'dispatch/0.1',
    objective: `hot-drop ${lane}: ${basename(file)} via ${template ?? 'unrouted'}`,
    deliverables: [basename(file)],
    acceptance_tests: ['true'],
    harnesses: ['local'],
    workspace: { kind: 'host-ephemeral' },
  } as unknown as DispatchPlan;
  const cp = createPlan(plan, receiptDir);
  let armed: { ok: boolean; note?: string } = { ok: false, note: 'no plan' };
  if (cp.ok && cp.id && cp.plan_hash) {
    const ap = issueApproval(cp.plan_hash);
    armed = armPlan(cp.id, ap.token, receiptDir);
  }
  // Said plainly. Nothing is started from a drop, armed or not: no rule has a runner, and no armed plan is launched.
  const status: DropStatus = !template ? 'unrouted' : tool && !tool.ready() ? 'not_configured' : 'not_started';
  const why = !template ? `no rule in the ${lane} lane takes ${name}`
    : status === 'not_configured' ? tool!.unset
    : `nothing starts ${tool?.label ?? template} from a drop yet`;
  // board shape via the slate compiler (ForgeSheet), honest about tool state
  const board = { lane, file: name, sha, template, rule: rule?.glob ?? null, status, why, armed: armed.ok, tool: tool?.id ?? 'none', nodes: [{ id: `drop-${sha.slice(0, 8)}`, type: 'drop', lane, sha }] };
  const outPath = join(outDir, `${name}.board.json`);
  writeFileSync(outPath, JSON.stringify(board, null, 2), 'utf8');
  const outAt = `${lane}/${name}.board.json`; // under the out folder
  const result = appendReceipt('runs', { kind: 'run', subject: `drop.result ${at}`, policy: 'auto', status: 'failed', error_class: status, ...(projectTag ? { project_id: projectTag } : {}), lane, sha, template, rule: rule?.glob ?? null, out: outAt, spans: [], artifacts: [outAt] } as unknown as Parameters<typeof appendReceipt>[1], receiptDir);
  const resEv = publish('drop.result', { lane, sha, status, out: outAt, ...(projectTag ? { project_id: projectTag } : {}) }, receiptDir);
  if (opts?.onEvent) opts.onEvent(resEv, broadcastRoot);
  if (opts?.masterLog) void postToMasterLog(resEv, opts.masterLog);
  return { lane, file, sha, template, status, out: outPath, rule: rule?.glob ?? null, why, armed: armed.ok, receipts: { intake: intake.hash, result: result.hash } };
}

/** A file handed to the drop processor: its result, or why it was not processed (nothing is sealed for a refusal). */
export type DropOutcome = { ok: true; result: DropResult } | { ok: false; file: string; reason: string };

/** Plain words for a file that cannot be read. */
export function cannotRead(err: unknown): string {
  const code = (err as NodeJS.ErrnoException | undefined)?.code;
  return `cannot be read (${code === 'EACCES' || code === 'EPERM' ? 'permission denied' : code ?? 'error'})`;
}

/**
 * The one way a file in a lane folder is processed, for `timmy drop` and for the watched folder alike: a visible,
 * readable regular file directly inside a lane folder (or `inbox-<agentId>` folder) of the drop root goes to
 * processDrop. Anything else is refused: left as it is, with nothing sealed.
 */
export function dropInPlace(file: string, dir?: string, opts?: DropRuntimeOptions): DropOutcome {
  const root = dir ?? dropRoot();
  const name = basename(file);
  const lane = basename(dirname(file));
  const refuse = (reason: string): DropOutcome => ({ ok: false, file, reason });
  let st;
  try { st = lstatSync(file); } catch { return refuse('no such file'); }
  if (st.isSymbolicLink()) return refuse('a symbolic link: a lane folder takes the file itself');
  if (st.isDirectory()) return refuse('a folder: a lane folder takes files');
  if (!st.isFile()) return refuse('not a regular file');
  if (name.startsWith('.')) return refuse('a hidden file: the drop folders skip hidden files');
  if (!sameFolder(dirname(dirname(file)), root)) return refuse('not in a lane folder of the drop folder');
  try { accessSync(file, constants.R_OK); } catch (err) { return refuse(cannotRead(err)); }
  const isInbox = parseInboxAgentFolder(lane) !== null;
  if (isInbox && isChecksumCompanion(name)) return refuse('a checksum sidecar or manifest: it travels with its payload and is not a drop');
  if (!isInbox && !matchRule(lane, file, root)) return refuse(`no rule in the ${lane} lane takes ${name}`);
  try { return { ok: true, result: processDrop(file, dir, opts) }; } catch (err) {
    return refuse(`could not be processed (${(err as NodeJS.ErrnoException).code ?? (err instanceof Error ? err.message : String(err))})`);
  }
}

export interface DropWatcherOptions extends DropRuntimeOptions {
  settleMs?: number;
  /** Also ensure `intents/` exists under the drop root when starting the watcher. */
  ensureIntentsDir?: boolean;
  /**
   * Lock the drop root and every inbox folder to 0700 (files 0600) at start and whenever a new inbox folder appears,
   * so only the watcher's OS user can read drops (see setupWatcherIsolation in ./security.ts).
   */
  lockInboxes?: boolean;
}

/**
 * Watches the lane folders, folder-convention `inbox-<agentId>` directories, and `intents/`
 * under the drop root. Hands each new or changed file to its processor once it has stopped
 * changing for `settleMs`. Hidden files (.rules.cue, .DS_Store) and nested folders are skipped.
 */
export function startDropWatcher(
  cb: (r: DropOutcome) => void,
  dir?: string,
  opts: DropWatcherOptions = {},
): { stop(): void; root: string } {
  const root = dir ?? dropRoot();
  ensureDropLanes(root);
  if (opts.ensureIntentsDir) {
    mkdirSync(join(root, INTENTS_FOLDER), { recursive: true });
  }
  const settleMs = opts.settleMs ?? 300;
  // One limiter per watcher (unless the caller shares one), so per-agent counts survive across scans.
  const limiter = opts.rateLimit === undefined ? new DropRateLimiter() : toRateLimiter(opts.rateLimit);
  const runOpts: DropWatcherOptions = { ...opts, rateLimit: limiter ?? false };
  const locked = new Set<string>();
  const lockIfAsked = (): void => {
    if (!opts.lockInboxes) return;
    try {
      const folders = [root, ...inboxFolders(root).map((n) => join(root, n))];
      if (folders.every((f) => locked.has(f))) return;
      lockInboxPermissions(root);
      for (const f of folders) locked.add(f);
    } catch (err) {
      logger.warn('[drop] could not lock inbox permissions', err instanceof Error ? err.message : String(err));
    }
  };
  lockIfAsked();
  const handed = new Map<string, string>(); // file -> the size:mtime it was handed on at
  const seen = new Map<string, { sig: string; since: number }>(); // file -> its size:mtime, unchanged since `since`
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  const later = (ms: number) => { if (!stopped && !timer) timer = setTimeout(() => { timer = null; scan(); }, ms); };

  const scan = () => {
    if (stopped) return;
    lockIfAsked();
    let wait = Infinity;
    const folders = new Set<string>([...laneNames(root), ...inboxFolders(root)]);
    const intentsDir = join(root, INTENTS_FOLDER);
    if (existsSync(intentsDir)) folders.add(INTENTS_FOLDER);

    for (const lane of folders) {
      const d = join(root, lane);
      const inboxAgent = parseInboxAgentFolder(lane);
      const isIntents = lane === INTENTS_FOLDER;
      for (const f of readFileSyncDir(d)) {
        if (f.startsWith('.')) continue;
        if (isIntents && !f.toLowerCase().endsWith('.intent')) continue;
        if (inboxAgent && isChecksumCompanion(f)) continue; // a sidecar/manifest rides along with its payload
        const p = join(d, f);
        let st;
        try { st = lstatSync(p); } catch { continue; }
        if (st.isDirectory()) continue;
        const sig = `${st.size}:${st.mtimeMs}`;
        if (handed.get(p) === sig) continue;
        const now = Date.now();
        const s = seen.get(p);
        if (!s || s.sig !== sig) { seen.set(p, { sig, since: now }); wait = Math.min(wait, settleMs); continue; }
        // Whatever woke this scan (a change elsewhere, or the timer), a file goes on only after settleMs unchanged.
        if (now - s.since < settleMs) { wait = Math.min(wait, s.since + settleMs - now); continue; }
        seen.delete(p);
        handed.set(p, sig);

        if (isIntents) {
          if (st.isSymbolicLink()) { cb({ ok: false, file: p, reason: 'a symbolic link: the intents folder takes the file itself' }); continue; }
          if (!st.isFile()) { cb({ ok: false, file: p, reason: 'not a regular file' }); continue; }
          try { accessSync(p, constants.R_OK); } catch (err) { cb({ ok: false, file: p, reason: cannotRead(err) }); continue; }
          const store = opts.resolveStore ? opts.resolveStore() : { receiptDir: opts.receiptDir ?? dir, projectId: opts.projectId };
          void processIntentFile(p, {
            dir: store.receiptDir,
            projectDir: store.broadcastRoot ?? store.receiptDir,
            projectId: store.projectId,
            outDir: join(outRoot(), INTENTS_FOLDER),
            env: opts.env,
            vault: opts.vault,
            masterLog: opts.masterLog,
            onEvent: opts.onEvent ? (ev) => opts.onEvent!(ev, store.broadcastRoot) : undefined,
            openhandsUrl: opts.openhandsUrl,
            openhandsCli: opts.openhandsCli,
            predictor: opts.predictor,
          }).then((outcome) => {
            if (stopped) return;
            if (opts.onIntentOutcome) opts.onIntentOutcome(outcome);
            if (outcome.ok) {
              const r = outcome.result;
              cb({
                ok: true,
                result: {
                  lane: INTENTS_FOLDER,
                  file: p,
                  sha: shaOfFile(p),
                  template: 'taskforge-intent',
                  status: r.verified ? 'intent_done' : 'intent_failed',
                  out: r.outPath,
                  rule: '*.intent',
                  why: r.verified
                    ? `intent ${r.intentId} verified in ${r.attempts} attempt${r.attempts === 1 ? '' : 's'}`
                    : r.error || `intent ${r.intentId} failed verification after ${r.attempts} attempt${r.attempts === 1 ? '' : 's'}`,
                  armed: false,
                  receipts: { intake: r.receipt ?? '', result: r.receipt ?? '' },
                  agentId: r.agentId,
                  runId: r.runId,
                  passportId: r.passportId,
                  credentialRefs: r.credentialRefs,
                },
              });
            } else {
              cb({ ok: false, file: p, reason: outcome.errors.join('; ') });
            }
          });
          continue;
        }

        if (inboxAgent) {
          if (st.isSymbolicLink()) { cb({ ok: false, file: p, reason: 'a symbolic link: a lane folder takes the file itself' }); continue; }
          if (!st.isFile()) { cb({ ok: false, file: p, reason: 'not a regular file' }); continue; }
          try { accessSync(p, constants.R_OK); } catch (err) { cb({ ok: false, file: p, reason: cannotRead(err) }); continue; }
          void processInboxDropAsync(p, inboxAgent, dir, runOpts)
            .then((result) => { if (!stopped) cb({ ok: true, result }); })
            .catch((err) => { if (!stopped) cb({ ok: false, file: p, reason: err instanceof Error ? err.message : String(err) }); });
          continue;
        }

        cb(dropInPlace(p, dir, runOpts));
      }
    }
    if (wait !== Infinity) later(wait);
  };
  const w = watch(root, { recursive: true }, () => later(50));
  return {
    root,
    stop: () => { stopped = true; if (timer) clearTimeout(timer); w.close(); },
  };
}

function readFileSyncDir(d: string): string[] { try { return readdirSync(d); } catch { return []; } }
