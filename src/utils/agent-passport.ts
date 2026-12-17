/**
 * AgentPass Passport — variable-only credential pass-through and secret isolation.
 *
 * Spawned agents NEVER receive raw API keys directly in their environment, prompts,
 * logs, or receipts. Instead, each credential is resolved into:
 *   1. A variable reference (`$AGENT_PASS_<NAME>`) for prompts/configs.
 *   2. An opaque, scoped, expiring proxy token (`ap_tok_<hex>`) stored in the
 *      process-local sealed vault, usable only by the trusted broker/proxy boundary.
 *
 * Integrates with existing clearance config in `./agentpass.js` (T0–T4 tiers).
 */
import { createHmac, randomBytes } from 'node:crypto';
import { clearanceFor, detectProvider, type ClearanceProvider } from './agentpass.js';

/** Default credential environment variables eligible for variable-only pass-through. */
export const DEFAULT_CREDENTIAL_KEYS: readonly string[] = Object.freeze([
  'OPENROUTER_API_KEY',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'ROBOFLOW_API_KEY',
  'OPENHANDS_API_KEY',
  'TASKFORGE_API_KEY',
  'CLOUDFLARE_API_TOKEN',
  'GITHUB_TOKEN',
]);

/** Patterns matching common API key prefixes that must never leak into logs/receipts. */
const RAW_SECRET_PATTERNS: readonly RegExp[] = Object.freeze([
  /\bsk-or-v1-[A-Za-z0-9_-]{12,}\b/g,
  /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{16,}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{16,}\b/g,
  /\bBearer\s+[A-Za-z0-9._-]{24,}\b/g,
]);

export interface AgentPassportOptions {
  /** Specific credential env variable names to expose as pass-through references. */
  requestedKeys?: readonly string[];
  /** Passport TTL in milliseconds (default: 15 minutes). */
  ttlMs?: number;
  /** Project directory used to look up clearance tier in `.timmy/agentpass.json`. */
  dir?: string;
  /** Custom vault instance (defaults to the shared process-local vault). */
  vault?: AgentPassportVault;
  /** Optional clock for deterministic testing. */
  now?: () => number;
}

export interface AgentPassport {
  readonly schema_version: 'agent-passport/0.1';
  readonly passportId: string;
  readonly agentId: string;
  readonly clearance: string;
  readonly provider: ClearanceProvider;
  readonly issuedAt: string;
  readonly expiresAt: string;
  /** Map of logical credential name -> variable reference (e.g. OPENROUTER_API_KEY -> "$AGENT_PASS_OPENROUTER_API_KEY"). */
  readonly envRefs: Readonly<Record<string, string>>;
  /** Map of pass-through env var name -> opaque scoped proxy token (e.g. AGENT_PASS_OPENROUTER_API_KEY -> "ap_tok_..."). */
  readonly proxyTokens: Readonly<Record<string, string>>;
  /** Scoped credential names that were actually present and bound to proxy tokens. */
  readonly boundKeys: readonly string[];
}

interface VaultEntry {
  readonly passportId: string;
  readonly agentId: string;
  readonly keyName: string;
  readonly secretValue: string;
  readonly expiresAtMs: number;
}

/**
 * In-memory sealed vault mapping opaque proxy tokens to raw secret values.
 * Entries are never serialized to JSON (`toJSON` returns only non-secret counts).
 */
export class AgentPassportVault {
  private readonly tokens = new Map<string, VaultEntry>();
  private readonly secrets = new Set<string>();
  private readonly hmacSecret = randomBytes(32);

  mint(agentId: string, passportId: string, keyName: string, secretValue: string, expiresAtMs: number): string {
    const nonce = randomBytes(12).toString('hex');
    const digest = createHmac('sha256', this.hmacSecret)
      .update(`${passportId}:${agentId}:${keyName}:${nonce}`)
      .digest('hex')
      .slice(0, 32);
    const token = `ap_tok_${digest}`;
    this.tokens.set(token, { passportId, agentId, keyName, secretValue, expiresAtMs });
    if (secretValue.length >= 6) this.secrets.add(secretValue);
    return token;
  }

  /**
   * Resolve a scoped proxy token inside the trusted broker boundary.
   * Returns null if unknown, expired, or bound to a different agent.
   */
  resolve(token: string, expectedAgentId?: string, nowMs: number = Date.now()): { keyName: string; value: string; agentId: string; passportId: string } | null {
    const entry = this.tokens.get(token);
    if (!entry) return null;
    if (nowMs > entry.expiresAtMs) {
      this.tokens.delete(token);
      return null;
    }
    if (expectedAgentId && entry.agentId !== expectedAgentId) return null;
    return { keyName: entry.keyName, value: entry.secretValue, agentId: entry.agentId, passportId: entry.passportId };
  }

  /** Revoke all proxy tokens belonging to a passport. */
  revokePassport(passportId: string): number {
    let removed = 0;
    for (const [tok, entry] of this.tokens.entries()) {
      if (entry.passportId === passportId) {
        this.tokens.delete(tok);
        removed += 1;
      }
    }
    return removed;
  }

  /** Return all currently tracked raw secret values (for redaction only). */
  trackedSecrets(): readonly string[] {
    return [...this.secrets];
  }

  toJSON(): { activeTokens: number } {
    return { activeTokens: this.tokens.size };
  }
}

export const sharedPassportVault = new AgentPassportVault();

const sanitizeEnvKey = (name: string): string =>
  name.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_').replace(/^_+/, '') || 'CREDENTIAL';

const sanitizeAgentId = (id: string): string =>
  id.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '-').slice(0, 64) || 'agent';

/**
 * Resolve credentials for a spawned agent through Agent Pass.
 * Only variable references (`$AGENT_PASS_<NAME>`) and opaque proxy tokens (`ap_tok_...`)
 * are returned; raw secrets remain sealed inside the vault.
 */
export function resolveAgentPassport(
  agentId: string,
  env: Record<string, string | undefined> = process.env,
  options: AgentPassportOptions = {},
): AgentPassport {
  const now = options.now ?? Date.now;
  const nowMs = now();
  const ttlMs = Math.max(1000, options.ttlMs ?? 15 * 60_000);
  const expiresAtMs = nowMs + ttlMs;
  const cleanAgent = sanitizeAgentId(agentId);
  const passportId = `ap_pass_${randomBytes(6).toString('hex')}`;
  const vault = options.vault ?? sharedPassportVault;

  const candidateKeys = new Set<string>(DEFAULT_CREDENTIAL_KEYS);
  for (const k of options.requestedKeys ?? []) {
    if (typeof k === 'string' && k.trim()) candidateKeys.add(sanitizeEnvKey(k));
  }
  // Also recognize any pre-declared AGENT_PASS_* variables in the host environment.
  for (const k of Object.keys(env)) {
    if (k.startsWith('AGENT_PASS_') && k.length > 'AGENT_PASS_'.length) {
      candidateKeys.add(sanitizeEnvKey(k.slice('AGENT_PASS_'.length)));
    }
  }

  const envRefs: Record<string, string> = {};
  const proxyTokens: Record<string, string> = {};
  const boundKeys: string[] = [];

  for (const key of candidateKeys) {
    const raw = env[key] ?? env[`AGENT_PASS_${key}`];
    if (typeof raw !== 'string' || !raw.trim()) continue;
    const varName = `AGENT_PASS_${key}`;
    const token = vault.mint(cleanAgent, passportId, key, raw.trim(), expiresAtMs);
    envRefs[key] = `$${varName}`;
    proxyTokens[varName] = token;
    boundKeys.push(key);
  }

  const clearance = clearanceFor(cleanAgent, options.dir);
  const provider = detectProvider().provider;

  return Object.freeze({
    schema_version: 'agent-passport/0.1',
    passportId,
    agentId: cleanAgent,
    clearance,
    provider,
    issuedAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(expiresAtMs).toISOString(),
    envRefs: Object.freeze(envRefs),
    proxyTokens: Object.freeze(proxyTokens),
    boundKeys: Object.freeze(boundKeys),
  });
}

/** Safe non-secret host environment variables permitted in isolated spawned agent environments (Unix + Windows). */
export const SAFE_HOST_ENV_KEYS: readonly string[] = Object.freeze([
  'PATH',
  'HOME',
  'TMPDIR',
  'TEMP',
  'TMP',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'TERM',
  'NO_COLOR',
  'CI',
  'TZ',
  'SHELL',
  'USER',
  'LOGNAME',
  'NODE_ENV',
  'SYSTEMROOT',
  'WINDIR',
  'COMSPEC',
  'PATHEXT',
  'USERPROFILE',
  'APPDATA',
  'LOCALAPPDATA',
  'HOMEDRIVE',
  'HOMEPATH',
]);

/**
 * Build a sanitized environment object for a spawned agent process.
 * Uses a strict allowlist of safe non-secret host variables (Unix + Windows, matched case-insensitively
 * while preserving original host variable casing) and exposes ONLY Agent Pass metadata + opaque scoped
 * proxy tokens (`AGENT_PASS_<NAME>=ap_tok_...`).
 */
export function buildIsolatedAgentEnv(
  passport: AgentPassport,
  baseEnv: Record<string, string | undefined> = {},
  allowEnvKeys: readonly string[] = [],
): Record<string, string> {
  const out: Record<string, string> = {};
  const blockedUpper = new Set<string>([...DEFAULT_CREDENTIAL_KEYS, ...passport.boundKeys].map((k) => k.toUpperCase()));
  const allowedUpper = new Set<string>([...SAFE_HOST_ENV_KEYS, ...allowEnvKeys].map((k) => k.toUpperCase()));
  for (const [k, v] of Object.entries(baseEnv)) {
    if (typeof v !== 'string') continue;
    const upper = k.toUpperCase();
    if (!allowedUpper.has(upper)) continue;
    if (blockedUpper.has(upper) || /(?:_API_KEY|_SECRET|_TOKEN|_PASSWORD|_PASSWD|_PRIVATE_KEY|_CREDENTIAL|DATABASE_URL|AUTH)/i.test(k)) continue;
    out[k] = v;
  }
  out.AGENT_PASS_ID = passport.passportId;
  out.AGENT_PASS_AGENT = passport.agentId;
  out.AGENT_PASS_CLEARANCE = passport.clearance;
  for (const [varName, tok] of Object.entries(passport.proxyTokens)) {
    out[varName] = tok;
  }
  return out;
}

/**
 * Scrub any raw secrets (known to the vault, present in env, or matching secret prefixes)
 * from a text string before writing it to prompts, logs, receipts, or HTTP payloads.
 */
export function redactPassportSecrets(
  text: string,
  opts: { env?: Record<string, string | undefined>; vault?: AgentPassportVault; extraSecrets?: readonly string[] } = {},
): string {
  if (!text) return text;
  let scrubbed = text;
  const vault = opts.vault ?? sharedPassportVault;
  const candidates = new Set<string>(vault.trackedSecrets());
  for (const s of opts.extraSecrets ?? []) {
    if (typeof s === 'string' && s.trim().length >= 6) candidates.add(s.trim());
  }
  if (opts.env) {
    for (const k of DEFAULT_CREDENTIAL_KEYS) {
      const v = opts.env[k];
      if (typeof v === 'string' && v.trim().length >= 6) candidates.add(v.trim());
    }
    for (const [k, v] of Object.entries(opts.env)) {
      if (typeof v !== 'string' || v.trim().length < 6) continue;
      if (/(?:_API_KEY|_SECRET_KEY|_ACCESS_TOKEN|_PRIVATE_KEY)$/i.test(k)) candidates.add(v.trim());
    }
  }
  // Replace longer secrets first so partial overlaps don't leave trailing fragments.
  const ordered = [...candidates].sort((a, b) => b.length - a.length);
  for (const secret of ordered) {
    if (scrubbed.includes(secret)) {
      scrubbed = scrubbed.split(secret).join('[REDACTED:AGENT_PASS]');
    }
  }
  for (const pattern of RAW_SECRET_PATTERNS) {
    scrubbed = scrubbed.replace(pattern, '[REDACTED:AGENT_PASS]');
  }
  return scrubbed;
}

/**
 * Recursively redact any raw secrets from a JSON-serializable payload object.
 */
export function sanitizePayloadForLog<T>(
  value: T,
  opts: { env?: Record<string, string | undefined>; vault?: AgentPassportVault; extraSecrets?: readonly string[] } = {},
): T {
  if (typeof value === 'string') return redactPassportSecrets(value, opts) as unknown as T;
  if (Array.isArray(value)) return value.map((item) => sanitizePayloadForLog(item, opts)) as unknown as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = sanitizePayloadForLog(v, opts);
    }
    return out as T;
  }
  return value;
}

/**
 * Safe summary of an AgentPassport suitable for receipts, logs, and SSE broadcasts.
 * Never includes proxy tokens or raw secrets — only variable references (`$AGENT_PASS_*`).
 */
export function passportSummary(passport: AgentPassport): {
  passportId: string;
  agentId: string;
  clearance: string;
  provider: ClearanceProvider;
  credentialRefs: Readonly<Record<string, string>>;
  expiresAt: string;
} {
  return {
    passportId: passport.passportId,
    agentId: passport.agentId,
    clearance: passport.clearance,
    provider: passport.provider,
    credentialRefs: passport.envRefs,
    expiresAt: passport.expiresAt,
  };
}
