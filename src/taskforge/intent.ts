/**
 * TaskForge `.intent` intake & Predict-Verify-Recode pipeline.
 *
 * Watches an `intents/` drop folder for structured `.intent` files (JSON, YAML-like
 * key/value, or frontmatter + prompt body), validates the contract, resolves any
 * requested credentials through Agent Pass (variable-only references, never raw keys),
 * and runs a bounded Predict -> Verify -> Recode loop via the OpenHands Predictor
 * adapter (with a deterministic local/dry-run fallback when OpenHands is unconfigured).
 *
 * Emits `agent.start`, `intent.predict`, `intent.verify`, `intent.recode` (on retry),
 * and `agent.done` / `agent.error` events to the append-only event bus and optionally
 * POSTs them to `/api/master/log`.
 */
import { createHash } from 'node:crypto';
import {
  closeSync,
  constants as fsConstants,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  watch,
  writeFileSync,
} from 'node:fs';
import { basename, extname, join } from 'node:path';
import { spawn } from 'node:child_process';
import { publish, type BusEvent } from '../bus/index.js';
import { appendReceipt } from '../utils/receipts.js';
import {
  buildIsolatedAgentEnv,
  passportSummary,
  redactPassportSecrets,
  resolveAgentPassport,
  sanitizePayloadForLog,
  type AgentPassport,
  type AgentPassportVault,
} from '../utils/agent-passport.js';

export type PredictorPreference = 'auto' | 'openhands' | 'local';

export interface IntentVerifySpec {
  readonly checks: readonly string[];
  readonly expectContains: readonly string[];
}

export interface IntentContract {
  readonly schema_version: 'taskforge.intent/0.1';
  readonly id: string;
  readonly goal: string;
  readonly agent: string;
  readonly credentials: readonly string[];
  readonly maxRecodes: number;
  readonly predictor: PredictorPreference;
  readonly verify: IntentVerifySpec;
  readonly target?: string;
  readonly context: Readonly<Record<string, unknown>>;
}

export type ParseIntentResult =
  | { ok: true; contract: IntentContract; format: 'json' | 'yaml' | 'frontmatter' }
  | { ok: false; errors: string[] };

export interface PredictionResult {
  readonly mode: 'openhands-http' | 'openhands-cli' | 'local-fallback';
  readonly attempt: number;
  readonly summary: string;
  readonly steps: readonly string[];
  readonly proposedOutput: string;
  readonly confidence: number;
  readonly recodeApplied: boolean;
}

export interface VerificationResult {
  readonly passed: boolean;
  readonly attempt: number;
  readonly checks: ReadonlyArray<{ check: string; passed: boolean; detail: string }>;
  readonly reason: string;
}

export interface OpenHandsPredictor {
  predict(input: {
    contract: IntentContract;
    attempt: number;
    previousPrediction?: PredictionResult;
    previousVerification?: VerificationResult;
    passport: AgentPassport;
    isolatedEnv: Record<string, string>;
  }): Promise<PredictionResult>;
}

export interface MasterLogPoster {
  url: string;
  token?: string;
  fetchImpl?: typeof fetch;
}

export interface IntentPipelineOptions {
  /** Project/store directory for receipts and bus events (`undefined` uses TIMMY_STORE when set). */
  dir?: string;
  /** Project directory for Agent Pass clearance lookup (defaults to `dir`). */
  clearanceDir?: string;
  /** Project identity stamped onto receipts and bus events for shared-store filtering. */
  projectId?: string;
  /** Output directory for `.intent-result.json` artifacts. */
  outDir?: string;
  /** Environment variables (for Agent Pass resolution and OpenHands endpoint config). */
  env?: Record<string, string | undefined>;
  /** Custom Agent Pass vault (optional, for test isolation). */
  vault?: AgentPassportVault;
  /** Real OpenHands HTTP API URL (overrides env.OPENHANDS_API_URL). */
  openhandsUrl?: string;
  /** Real OpenHands CLI binary/command (overrides env.OPENHANDS_CLI). */
  openhandsCli?: string;
  /** Custom predictor override (e.g. test double). */
  predictor?: OpenHandsPredictor;
  /** Custom verifier override (e.g. test double or command verifier). */
  verifier?: (input: {
    contract: IntentContract;
    prediction: PredictionResult;
    attempt: number;
  }) => Promise<VerificationResult> | VerificationResult;
  /** POST emitted `{ v: 1, ts, kind, payload }` envelopes to `/api/master/log`. */
  masterLog?: MasterLogPoster;
  /** Optional direct event callback (invoked for every emitted event). */
  onEvent?: (ev: BusEvent) => void;
  /** Source file label (relative, never a host absolute path). */
  sourceFile?: string;
}

export interface IntentPipelineResult {
  readonly ok: boolean;
  readonly runId: string;
  readonly intentId: string;
  readonly agentId: string;
  readonly passportId: string;
  readonly credentialRefs: Readonly<Record<string, string>>;
  readonly attempts: number;
  readonly recodes: number;
  readonly verified: boolean;
  readonly prediction: PredictionResult | null;
  readonly verification: VerificationResult | null;
  readonly events: readonly BusEvent[];
  readonly receipt?: string;
  readonly outPath?: string;
  readonly error?: string;
}

const stripQuotes = (raw: string): string => {
  const s = raw.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  return s;
};

const parseInlineArray = (raw: string): string[] | null => {
  const s = raw.trim();
  if (!s.startsWith('[') || !s.endsWith(']')) return null;
  const inner = s.slice(1, -1).trim();
  if (!inner) return [];
  return inner.split(',').map((part) => stripQuotes(part)).filter(Boolean);
};

/**
 * Dependency-free parser for flat & 1-level nested YAML-like `.intent` files.
 */
function parseSimpleYaml(text: string): Record<string, unknown> {
  const root: Record<string, unknown> = {};
  const lines = text.split(/\r?\n/);
  let currentKey: string | null = null;
  let currentSubKey: string | null = null;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const indent = rawLine.length - rawLine.trimStart().length;

    // List item under current key or nested subkey
    if (trimmed.startsWith('- ')) {
      const val = stripQuotes(trimmed.slice(2));
      if (currentKey && currentSubKey && root[currentKey] && typeof root[currentKey] === 'object' && !Array.isArray(root[currentKey])) {
        const obj = root[currentKey] as Record<string, unknown>;
        if (!Array.isArray(obj[currentSubKey])) obj[currentSubKey] = [];
        (obj[currentSubKey] as unknown[]).push(val);
      } else if (currentKey) {
        if (!Array.isArray(root[currentKey])) root[currentKey] = [];
        (root[currentKey] as unknown[]).push(val);
      }
      continue;
    }

    const colon = trimmed.indexOf(':');
    if (colon <= 0) continue;
    const key = trimmed.slice(0, colon).trim();
    const rest = trimmed.slice(colon + 1).trim();

    if (indent >= 2 && currentKey) {
      if (!root[currentKey] || typeof root[currentKey] !== 'object' || Array.isArray(root[currentKey])) {
        root[currentKey] = {};
      }
      const parent = root[currentKey] as Record<string, unknown>;
      if (!rest) {
        currentSubKey = key;
        parent[key] = [];
      } else {
        currentSubKey = null;
        parent[key] = parseScalarOrInline(rest);
      }
      continue;
    }

    currentSubKey = null;
    if (!rest) {
      currentKey = key;
      root[key] = {};
    } else {
      currentKey = key;
      root[key] = parseScalarOrInline(rest);
    }
  }
  return root;
}

function parseScalarOrInline(raw: string): unknown {
  const arr = parseInlineArray(raw);
  if (arr !== null) return arr;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  if (/^-?\d+(?:\.\d+)?$/.test(raw)) return Number(raw);
  return stripQuotes(raw);
}

const sanitizeId = (raw: string): string =>
  raw.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);

const stringArray = (v: unknown): string[] => {
  if (Array.isArray(v)) return v.map((x) => String(x ?? '').trim()).filter(Boolean);
  if (typeof v === 'string' && v.trim()) return [v.trim()];
  return [];
};

/**
 * Parse and validate a `.intent` file's contents (JSON, YAML-like, or frontmatter + body).
 */
export function parseIntentText(raw: string, fallbackName = 'intent'): ParseIntentResult {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return { ok: false, errors: ['intent file is empty'] };

  let obj: Record<string, unknown> | null = null;
  let format: 'json' | 'yaml' | 'frontmatter' = 'json';

  if (trimmed.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ok: false, errors: ['JSON .intent must be an object'] };
      }
      obj = parsed as Record<string, unknown>;
      format = 'json';
    } catch (e) {
      return { ok: false, errors: [`invalid JSON in .intent: ${e instanceof Error ? e.message : String(e)}`] };
    }
  } else if (trimmed.startsWith('---')) {
    const end = trimmed.indexOf('\n---', 3);
    if (end > 0) {
      const head = trimmed.slice(3, end).trim();
      const body = trimmed.slice(end + 4).trim();
      obj = parseSimpleYaml(head);
      if (body && !obj.goal && !obj.objective && !obj.task) obj.goal = body;
      format = 'frontmatter';
    } else {
      obj = parseSimpleYaml(trimmed);
      format = 'yaml';
    }
  } else {
    obj = parseSimpleYaml(trimmed);
    format = 'yaml';
  }

  return validateIntentObject(obj, fallbackName, format);
}

export function validateIntentObject(
  obj: Record<string, unknown>,
  fallbackName = 'intent',
  format: 'json' | 'yaml' | 'frontmatter' = 'json',
): ParseIntentResult {
  const errors: string[] = [];
  const rawGoal = [obj.goal, obj.objective, obj.task, obj.title].find((v) => typeof v === 'string' && v.trim().length > 0);
  if (typeof rawGoal !== 'string') {
    errors.push('missing required field: goal (or objective / task / title)');
  }

  const rawMax = obj.max_recodes ?? obj.maxRecodes ?? obj.max_retries ?? 1;
  const maxRecodes = Number(rawMax);
  if (!Number.isInteger(maxRecodes) || maxRecodes < 0 || maxRecodes > 5) {
    errors.push('max_recodes must be an integer between 0 and 5');
  }

  const rawPred = typeof obj.predictor === 'string' ? obj.predictor.trim().toLowerCase() : 'auto';
  if (rawPred !== 'auto' && rawPred !== 'openhands' && rawPred !== 'local') {
    errors.push(`unsupported predictor "${rawPred}": expected auto, openhands, or local`);
  }

  if (errors.length > 0) return { ok: false, errors };

  const stem = sanitizeId(basename(fallbackName, extname(fallbackName))) || 'intent';
  const digest = createHash('sha256').update(String(rawGoal)).digest('hex').slice(0, 8);
  const id = typeof obj.id === 'string' && sanitizeId(obj.id) ? sanitizeId(obj.id) : `${stem}-${digest}`;
  const agent = typeof obj.agent === 'string' && sanitizeId(obj.agent) ? sanitizeId(obj.agent) : `intent-${stem}`;
  const credentials = stringArray(obj.credentials);

  const verifyRaw = obj.verify && typeof obj.verify === 'object' && !Array.isArray(obj.verify)
    ? (obj.verify as Record<string, unknown>)
    : {};
  const checks = [
    ...stringArray(verifyRaw.checks),
    ...stringArray(obj.acceptance),
    ...(Array.isArray(obj.verify) ? stringArray(obj.verify) : []),
  ];
  const expectContains = stringArray(verifyRaw.expectContains ?? verifyRaw.expect_contains);

  const context = obj.context && typeof obj.context === 'object' && !Array.isArray(obj.context)
    ? (obj.context as Record<string, unknown>)
    : {};

  const target = typeof obj.target === 'string' && obj.target.trim()
    ? obj.target.trim()
    : typeof obj.workspace === 'string' && obj.workspace.trim()
      ? obj.workspace.trim()
      : undefined;

  return {
    ok: true,
    format,
    contract: Object.freeze({
      schema_version: 'taskforge.intent/0.1',
      id,
      goal: String(rawGoal).trim(),
      agent,
      credentials: Object.freeze(credentials),
      maxRecodes,
      predictor: rawPred as PredictorPreference,
      verify: Object.freeze({
        checks: Object.freeze(checks),
        expectContains: Object.freeze(expectContains),
      }),
      ...(target ? { target } : {}),
      context: Object.freeze(context),
    }),
  };
}

export function parseIntentFile(filePath: string): ParseIntentResult {
  try {
    const lst = lstatSync(filePath);
    if (lst.isSymbolicLink()) {
      return { ok: false, errors: ['refused symbolic link: .intent must be a regular file'] };
    }
    if (!lst.isFile()) {
      return { ok: false, errors: ['refused non-regular file: .intent must be a regular file'] };
    }
    const flags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0);
    const fd = openSync(filePath, flags);
    try {
      const fst = fstatSync(fd);
      if (!fst.isFile()) {
        return { ok: false, errors: ['refused non-regular file: .intent must be a regular file'] };
      }
      const raw = readFileSync(fd, 'utf8');
      return parseIntentText(raw, basename(filePath));
    } finally {
      closeSync(fd);
    }
  } catch (e) {
    const code = (e as NodeJS.ErrnoException | undefined)?.code;
    if (code === 'ELOOP') {
      return { ok: false, errors: ['refused symbolic link: .intent must be a regular file'] };
    }
    return { ok: false, errors: [`could not read .intent file: ${e instanceof Error ? e.message : String(e)}`] };
  }
}

/**
 * Deterministic local / dry-run OpenHands predictor fallback.
 * On recode attempts (`attempt > 1`), incorporates verification feedback directly into the proposed output.
 */
export function localFallbackPredict(input: {
  contract: IntentContract;
  attempt: number;
  previousVerification?: VerificationResult;
}): PredictionResult {
  const { contract, attempt, previousVerification } = input;
  const recodeApplied = attempt > 1;
  const missingTokens = recodeApplied
    ? contract.verify.expectContains.filter((tok) => !(previousVerification?.reason ?? '').includes(`matched:${tok}`))
    : contract.verify.expectContains;
  const steps = [
    `Parse intent ${contract.id}: ${contract.goal.slice(0, 120)}`,
    ...(contract.target ? [`Inspect target ${contract.target}`] : []),
    ...(recodeApplied ? [`Recode attempt ${attempt} using verification feedback: ${previousVerification?.reason ?? 'retry'}`] : ['Synthesize bounded change plan']),
    `Verify against ${Math.max(1, contract.verify.checks.length + contract.verify.expectContains.length)} criteria`,
  ];
  const outputLines = [
    `Intent: ${contract.id}`,
    `Goal: ${contract.goal}`,
    `Attempt: ${attempt}`,
    ...(contract.verify.checks.map((c) => `Check: ${c}`)),
    ...(missingTokens.map((t) => `Satisfies: ${t}`)),
    ...(recodeApplied && previousVerification ? [`RecodeFeedback: ${previousVerification.reason}`] : []),
  ];
  return {
    mode: 'local-fallback',
    attempt,
    summary: recodeApplied
      ? `Recoded plan for ${contract.id} (attempt ${attempt})`
      : `Predicted plan for ${contract.id} (local fallback)`,
    steps,
    proposedOutput: outputLines.join('\n'),
    confidence: recodeApplied ? 0.9 : 0.8,
    recodeApplied,
  };
}

/**
 * OpenHands Predictor adapter:
 *   1. If `openhandsUrl` (or `env.OPENHANDS_API_URL`) is set and `predictor !== 'local'`,
 *      calls `POST <url>/predict` with the intent contract + Agent Pass scoped passport header
 *      (never raw API keys in prompts/bodies).
 *   2. Else if `openhandsCli` (or `env.OPENHANDS_CLI`) is set and `predictor !== 'local'`,
 *      invokes the CLI with `isolatedEnv` (Agent Pass proxy tokens only).
 *   3. Otherwise falls back deterministically to `localFallbackPredict`.
 */
export function createOpenHandsPredictor(opts: {
  openhandsUrl?: string;
  openhandsCli?: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
} = {}): OpenHandsPredictor {
  const env = opts.env ?? process.env;
  const endpoint = (opts.openhandsUrl ?? env.OPENHANDS_API_URL ?? '').trim().replace(/\/+$/, '');
  const cliBin = (opts.openhandsCli ?? env.OPENHANDS_CLI ?? '').trim();
  const fetchFn = opts.fetchImpl ?? fetch;

  return {
    async predict(input) {
      if (input.contract.predictor === 'local') {
        return localFallbackPredict(input);
      }
      const requireOpenHands = input.contract.predictor === 'openhands';
      if (!endpoint && !cliBin) {
        if (requireOpenHands) {
          throw new Error('OpenHands predictor requested, but neither OPENHANDS_API_URL nor OPENHANDS_CLI is configured');
        }
        return localFallbackPredict(input);
      }

      let lastError: Error | null = null;

      if (endpoint) {
        try {
          const headers: Record<string, string> = {
            'Content-Type': 'application/json',
            'X-Agent-Pass-Id': input.passport.passportId,
            'X-Agent-Pass-Agent': input.passport.agentId,
          };
          const ohProxyTok = input.passport.proxyTokens.AGENT_PASS_OPENHANDS_API_KEY;
          if (ohProxyTok) headers['X-Agent-Pass-Token'] = ohProxyTok;

          const body = {
            intent: input.contract,
            attempt: input.attempt,
            passport: passportSummary(input.passport),
            previousVerification: input.previousVerification ?? null,
          };
          const res = await fetchFn(`${endpoint}/predict`, {
            method: 'POST',
            headers,
            body: JSON.stringify(body),
          });
          if (res.ok) {
            const data = (await res.json()) as Record<string, unknown>;
            return {
              mode: 'openhands-http',
              attempt: input.attempt,
              summary: typeof data.summary === 'string' && data.summary.trim()
                ? data.summary.trim()
                : `OpenHands prediction for ${input.contract.id} (attempt ${input.attempt})`,
              steps: Array.isArray(data.steps) ? data.steps.map(String) : [`OpenHands attempt ${input.attempt}`],
              proposedOutput: typeof data.proposedOutput === 'string'
                ? data.proposedOutput
                : typeof data.output === 'string'
                  ? data.output
                  : JSON.stringify(data),
              confidence: typeof data.confidence === 'number' ? data.confidence : 0.85,
              recodeApplied: input.attempt > 1,
            };
          }
          lastError = new Error(`OpenHands HTTP predictor failed with status ${res.status}`);
        } catch (err) {
          lastError = err instanceof Error ? err : new Error(String(err));
        }
      }

      if (cliBin) {
        const cliResult = await runOpenHandsCliPredictor(cliBin, input);
        if (cliResult) return cliResult;
        lastError = lastError ?? new Error('OpenHands CLI predictor failed to produce a prediction');
      }

      if (requireOpenHands) {
        throw lastError ?? new Error('OpenHands predictor failed');
      }

      return localFallbackPredict(input);
    },
  };
}

const CLI_SAFE_ENV_KEYS = new Set([
  'PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'TERM', 'LANG', 'TZ',
  'TMPDIR', 'TMP', 'TEMP', 'NO_COLOR', 'FORCE_COLOR',
  'SYSTEMROOT', 'COMSPEC', 'PATHEXT',
]);

function buildCliSpawnEnv(isolatedEnv: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(isolatedEnv)) {
    if (k.startsWith('AGENT_PASS_') || CLI_SAFE_ENV_KEYS.has(k) || k.startsWith('LC_') || k.startsWith('XDG_')) {
      out[k] = v;
    }
  }
  return out;
}

function runOpenHandsCliPredictor(
  cliBin: string,
  input: Parameters<OpenHandsPredictor['predict']>[0],
): Promise<PredictionResult | null> {
  return new Promise((resolve) => {
    try {
      const child = spawn(cliBin, ['--predict', '--intent-id', input.contract.id], {
        env: buildCliSpawnEnv(input.isolatedEnv),
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      let stdout = '';
      child.stdout.on('data', (chunk) => { stdout += String(chunk); });
      child.on('error', () => resolve(null));
      const timer = setTimeout(() => {
        try { child.kill('SIGTERM'); } catch { /* exited */ }
        resolve(null);
      }, 15_000);
      timer.unref();
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code !== 0 || !stdout.trim()) { resolve(null); return; }
        try {
          const parsed = JSON.parse(stdout) as Record<string, unknown>;
          resolve({
            mode: 'openhands-cli',
            attempt: input.attempt,
            summary: typeof parsed.summary === 'string' ? parsed.summary : `OpenHands CLI prediction (attempt ${input.attempt})`,
            steps: Array.isArray(parsed.steps) ? parsed.steps.map(String) : ['openhands-cli'],
            proposedOutput: typeof parsed.proposedOutput === 'string' ? parsed.proposedOutput : stdout.trim(),
            confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.85,
            recodeApplied: input.attempt > 1,
          });
        } catch {
          resolve({
            mode: 'openhands-cli',
            attempt: input.attempt,
            summary: `OpenHands CLI prediction (attempt ${input.attempt})`,
            steps: ['openhands-cli'],
            proposedOutput: stdout.trim(),
            confidence: 0.8,
            recodeApplied: input.attempt > 1,
          });
        }
      });
      child.stdin.end(JSON.stringify({ intent: input.contract, attempt: input.attempt, passport: passportSummary(input.passport) }));
    } catch {
      resolve(null);
    }
  });
}

/**
 * Default deterministic verifier for Predict-Verify-Recode.
 */
export function defaultIntentVerifier(input: {
  contract: IntentContract;
  prediction: PredictionResult;
  attempt: number;
}): VerificationResult {
  const { contract, prediction, attempt } = input;
  const checks: Array<{ check: string; passed: boolean; detail: string }> = [];

  const nonEmpty = prediction.proposedOutput.trim().length > 0 && prediction.steps.length > 0;
  checks.push({
    check: 'prediction.non_empty',
    passed: nonEmpty,
    detail: nonEmpty ? `${prediction.steps.length} steps produced` : 'prediction output or steps empty',
  });

  for (const needle of contract.verify.expectContains) {
    const found = prediction.proposedOutput.includes(needle);
    checks.push({
      check: `contains:${needle}`,
      passed: found,
      detail: found ? `matched:${needle}` : `missing expected token "${needle}"`,
    });
  }

  for (const declared of contract.verify.checks) {
    const needle = declared.toLowerCase();
    const found =
      prediction.proposedOutput.toLowerCase().includes(needle) ||
      prediction.steps.some((step) => step.toLowerCase().includes(needle));
    checks.push({
      check: declared,
      passed: found,
      detail: found ? 'criteria addressed in prediction' : `criteria "${declared}" not addressed`,
    });
  }

  const passed = checks.every((c) => c.passed);
  const failed = checks.filter((c) => !c.passed).map((c) => c.detail);
  return {
    passed,
    attempt,
    checks,
    reason: passed ? `all ${checks.length} verification checks passed` : failed.join('; '),
  };
}

/**
 * POST a `{ v: 1, ts, kind, payload }` event envelope to `/api/master/log`.
 * Never throws on transport errors so local event bus / receipts stay resilient.
 */
export async function postToMasterLog(ev: BusEvent, poster?: MasterLogPoster): Promise<boolean> {
  if (!poster || !poster.url) return false;
  const fetchFn = poster.fetchImpl ?? fetch;
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (poster.token) headers.Authorization = `Bearer ${poster.token}`;
    const res = await fetchFn(poster.url, {
      method: 'POST',
      headers,
      body: JSON.stringify(ev),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Run a validated `.intent` contract through the Predict -> Verify -> Recode pipeline.
 */
export async function runIntentPipeline(
  contract: IntentContract,
  options: IntentPipelineOptions = {},
): Promise<IntentPipelineResult> {
  const env = options.env ?? process.env;
  const passport = resolveAgentPassport(contract.agent, env, {
    requestedKeys: contract.credentials,
    dir: options.clearanceDir ?? options.dir,
    vault: options.vault,
  });
  const isolatedEnv = buildIsolatedAgentEnv(passport, env);
  const redactOpts = { env, vault: options.vault };
  const runId = `intent_${contract.id}_${createHash('sha256').update(`${contract.id}:${Date.now()}:${Math.random()}`).digest('hex').slice(0, 8)}`;
  const events: BusEvent[] = [];

  const emit = async (kind: string, payload: Record<string, unknown>): Promise<BusEvent> => {
    const withProject = options.projectId && !payload.project_id ? { ...payload, project_id: options.projectId } : payload;
    const cleanPayload = sanitizePayloadForLog(withProject, redactOpts);
    const ev = publish(kind, cleanPayload, options.dir);
    events.push(ev);
    if (options.onEvent) options.onEvent(ev);
    await postToMasterLog(ev, options.masterLog);
    return ev;
  };

  const predictor = options.predictor ?? createOpenHandsPredictor({
    openhandsUrl: options.openhandsUrl,
    openhandsCli: options.openhandsCli,
    env,
  });
  const verifyFn = options.verifier ?? defaultIntentVerifier;

  let lastPrediction: PredictionResult | null = null;
  let lastVerification: VerificationResult | null = null;
  let attempts = 0;
  let recodes = 0;

  try {
    await emit('agent.start', {
      agentId: contract.agent,
      runId,
      intentId: contract.id,
      folder: 'intents',
      ...(options.sourceFile ? { file: options.sourceFile } : {}),
      goal: redactPassportSecrets(contract.goal, redactOpts).slice(0, 240),
      passportId: passport.passportId,
      clearance: passport.clearance,
      credentialRefs: passport.envRefs,
      status: 'working',
      words: `intent ${contract.id} started (${contract.agent})`,
    });

    const maxAttempts = 1 + contract.maxRecodes;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      attempts = attempt;
      if (attempt > 1) {
        recodes += 1;
        await emit('intent.recode', {
          agentId: contract.agent,
          runId,
          intentId: contract.id,
          attempt,
          reason: lastVerification?.reason ?? 'verification failed',
          status: 'working',
          words: `intent ${contract.id} recode #${recodes}: ${lastVerification?.reason ?? 'retrying'}`,
        });
      }

      const rawPrediction = await predictor.predict({
        contract,
        attempt,
        previousPrediction: lastPrediction ?? undefined,
        previousVerification: lastVerification ?? undefined,
        passport,
        isolatedEnv,
      });
      lastPrediction = {
        ...rawPrediction,
        summary: redactPassportSecrets(rawPrediction.summary, redactOpts),
        proposedOutput: redactPassportSecrets(rawPrediction.proposedOutput, redactOpts),
        steps: rawPrediction.steps.map((s) => redactPassportSecrets(s, redactOpts)),
      };

      await emit('intent.predict', {
        agentId: contract.agent,
        runId,
        intentId: contract.id,
        attempt,
        mode: lastPrediction.mode,
        confidence: lastPrediction.confidence,
        steps: lastPrediction.steps.length,
        recodeApplied: lastPrediction.recodeApplied,
        summary: lastPrediction.summary,
        status: 'predicted',
        words: `intent ${contract.id} predicted (${lastPrediction.mode}, attempt ${attempt})`,
      });

      const rawVerification = await verifyFn({ contract, prediction: lastPrediction, attempt });
      lastVerification = {
        ...rawVerification,
        reason: redactPassportSecrets(rawVerification.reason, redactOpts),
        checks: rawVerification.checks.map((c) => ({
          ...c,
          detail: redactPassportSecrets(c.detail, redactOpts),
        })),
      };

      await emit('intent.verify', {
        agentId: contract.agent,
        runId,
        intentId: contract.id,
        attempt,
        passed: lastVerification.passed,
        checksCount: lastVerification.checks.length,
        reason: lastVerification.reason,
        status: lastVerification.passed ? 'verified' : 'failed',
        words: `intent ${contract.id} verify ${lastVerification.passed ? 'passed' : 'failed'} (attempt ${attempt}): ${lastVerification.reason}`,
      });

      if (lastVerification.passed) break;
    }

    const verified = Boolean(lastVerification?.passed);
    let outPath: string | undefined;
    if (options.outDir) {
      mkdirSync(options.outDir, { recursive: true });
      outPath = join(options.outDir, `${contract.id}.intent-result.json`);
      const artifact = sanitizePayloadForLog({
        schema_version: 'taskforge.intent-result/0.1',
        runId,
        intentId: contract.id,
        agentId: contract.agent,
        passport: passportSummary(passport),
        attempts,
        recodes,
        verified,
        prediction: lastPrediction,
        verification: lastVerification,
      }, redactOpts);
      writeFileSync(outPath, JSON.stringify(artifact, null, 2) + '\n', 'utf8');
    }

    const receipt = appendReceipt('runs', {
      kind: 'run',
      subject: `intent.result ${contract.id} · ${verified ? 'verified' : 'failed'} (${attempts} attempt${attempts === 1 ? '' : 's'})`,
      policy: 'auto',
      status: verified ? 'ok' : 'failed',
      ...(options.projectId ? { project_id: options.projectId } : {}),
      ...(verified ? {} : { error_class: 'intent_verify_failed' }),
      spans: [{ name: `taskforge.intent ${contract.id}`, kind: 'invoke_agent' }],
      artifacts: outPath ? [`intents/${basename(outPath)}`] : [],
    }, options.dir);

    await emit('agent.done', {
      agentId: contract.agent,
      runId,
      intentId: contract.id,
      passportId: passport.passportId,
      credentialRefs: passport.envRefs,
      attempts,
      recodes,
      verified,
      mode: lastPrediction?.mode ?? 'local-fallback',
      receipt: receipt.hash,
      status: verified ? 'ok' : 'failed',
      words: `intent ${contract.id} ${verified ? 'done' : 'failed'} (${attempts} attempt${attempts === 1 ? '' : 's'})`,
    });

    return {
      ok: verified,
      runId,
      intentId: contract.id,
      agentId: contract.agent,
      passportId: passport.passportId,
      credentialRefs: passport.envRefs,
      attempts,
      recodes,
      verified,
      prediction: lastPrediction,
      verification: lastVerification,
      events,
      receipt: receipt.hash,
      ...(outPath ? { outPath } : {}),
    };
  } catch (err) {
    const msg = redactPassportSecrets(err instanceof Error ? err.message : String(err), redactOpts);
    await emit('agent.error', {
      agentId: contract.agent,
      runId,
      intentId: contract.id,
      passportId: passport.passportId,
      status: 'failed',
      error: msg,
      words: `intent ${contract.id} error: ${msg}`,
    });
    return {
      ok: false,
      runId,
      intentId: contract.id,
      agentId: contract.agent,
      passportId: passport.passportId,
      credentialRefs: passport.envRefs,
      attempts,
      recodes,
      verified: false,
      prediction: lastPrediction,
      verification: lastVerification,
      events,
      error: msg,
    };
  }
}

export type IntentDropOutcome =
  | { ok: true; file: string; result: IntentPipelineResult }
  | { ok: false; file: string; errors: string[] };

/**
 * Parse and execute a single `.intent` file dropped in `intents/`.
 */
export async function processIntentFile(
  filePath: string,
  options: IntentPipelineOptions = {},
): Promise<IntentDropOutcome> {
  const parsed = parseIntentFile(filePath);
  if (!parsed.ok) {
    return { ok: false, file: filePath, errors: parsed.errors };
  }
  const result = await runIntentPipeline(parsed.contract, {
    ...options,
    sourceFile: `intents/${basename(filePath)}`,
  });
  return { ok: true, file: filePath, result };
}

export interface IntentWatcherOptions extends IntentPipelineOptions {
  settleMs?: number;
}

/**
 * Watch an `intents/` folder for new or updated `.intent` files and dispatch them
 * through the Predict-Verify-Recode pipeline once settled.
 */
export function startIntentWatcher(
  cb: (outcome: IntentDropOutcome) => void,
  intentsDir: string,
  opts: IntentWatcherOptions = {},
): { stop(): void } {
  mkdirSync(intentsDir, { recursive: true });
  const settleMs = opts.settleMs ?? 200;
  const handed = new Map<string, string>();
  const seen = new Map<string, { sig: string; since: number }>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  const later = (ms: number): void => {
    if (!stopped && !timer) {
      timer = setTimeout(() => { timer = null; scan(); }, ms);
    }
  };

  const scan = (): void => {
    if (stopped) return;
    let wait = Infinity;
    let entries: string[] = [];
    try { entries = readdirSync(intentsDir); } catch { return; }
    for (const f of entries) {
      if (f.startsWith('.') || !f.toLowerCase().endsWith('.intent')) continue;
      const p = join(intentsDir, f);
      let st;
      try { st = lstatSync(p); } catch { continue; }
      if (!st.isFile() || st.isSymbolicLink()) continue;
      const sig = `${st.size}:${st.mtimeMs}`;
      if (handed.get(p) === sig) continue;
      const now = Date.now();
      const s = seen.get(p);
      if (!s || s.sig !== sig) {
        seen.set(p, { sig, since: now });
        wait = Math.min(wait, settleMs);
        continue;
      }
      if (now - s.since < settleMs) {
        wait = Math.min(wait, s.since + settleMs - now);
        continue;
      }
      seen.delete(p);
      handed.set(p, sig);
      void processIntentFile(p, opts).then((outcome) => {
        if (!stopped) cb(outcome);
      });
    }
    if (wait !== Infinity) later(wait);
  };

  const w = watch(intentsDir, () => later(50));
  return {
    stop: () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      w.close();
    },
  };
}
