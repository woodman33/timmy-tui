/**
 * Round R26 (the operator's order of 2026-12-17: "why … does openrouter our main harness not even work or let me enter an
 * api? or ollama cloud or hugging face or orca router or anonrouter etc"): the other keys a person gives Timmy in its own UI,
 * kept where the two chat keys already are: providers.json in the Timmy home (0600; ./provider-keys.ts writes it). One table
 * says, for each, the field it is kept in and the variable Timmy's code reads it from.
 *
 * The environment wins: a variable that is already set is never replaced. `timmy app` fills the ones that are not set from
 * the Timmy home when it starts (applyHomeKeys), and again when a key is saved or forgotten on the page, so the tldraw
 * licence, Roboflow and the harness routes (Hugging Face, OrcaRouter, AnonRouter, Venice, Cloudflare) work from a plain
 * `timmy app`: no launcher script, no shell profile.
 *
 * A value never enters a word this module returns, an error or a log: only the variable's name, where the value is kept
 * and, for a key, its fingerprint ("key <12 hex>"). An id that is not a secret (Cloudflare's account id) is shown as it is.
 *
 * The two chat keys (OpenRouter, Ollama Cloud) are not in this table: their lookup has an order of its own
 * (./provider-keys.ts keyInUse; src/utils/model-key.ts) and routes of their own. savedKeysFor() gives a session the same
 * two keys the chat would use, so a harness route finds what the chat finds.
 */
import { keyFingerprint, keyInUse, KEY_ENV, providersFile, readBody, writeBody } from './provider-keys.js';
import type { Env } from './home.js';

export type HomeKeyKind = 'key' | 'id';

export interface HomeKey {
  id: string;
  /** the name a person reads */
  name: string;
  /** what it is called inside a sentence ("the Hugging Face token") */
  noun: string;
  /**
   * Whether Timmy's own code reads this variable in its process (VoxVision, the boards' licence, the agent passport). Only
   * these are put into `timmy app`'s own environment (applyHomeKeys). The rest are a route's key and nothing else: a
   * session looks them up when it opens on that route, and they are never in the process's environment.
   */
  inProcess: boolean;
  /** the variable Timmy's code reads */
  env: string;
  /** where it is kept in providers.json */
  field: string;
  /** a key (a secret: never shown) or an id (not a secret: shown) */
  kind: HomeKeyKind;
  /** what in Timmy uses it */
  uses: string;
  /** the provider's own page for making one, where that address is known */
  page?: string;
}

export const HOME_KEYS: readonly HomeKey[] = [
  { id: 'huggingface', name: 'Hugging Face', noun: 'Hugging Face token', env: 'HF_TOKEN', field: 'hf_token', kind: 'key', inProcess: true, uses: 'Harness terminals on the Hugging Face route (huggingface:<model>).', page: 'https://huggingface.co/settings/tokens' },
  { id: 'orcarouter', name: 'OrcaRouter', noun: 'OrcaRouter key', env: 'ORCAROUTER_API_KEY', field: 'orcarouter_api_key', kind: 'key', inProcess: false, uses: 'Harness terminals on the OrcaRouter route (orcarouter:<model>).' },
  { id: 'anonrouter', name: 'AnonRouter', noun: 'AnonRouter key', env: 'ANONROUTER_API_KEY', field: 'anonrouter_api_key', kind: 'key', inProcess: false, uses: 'Harness terminals on the AnonRouter route (anonrouter:<model>).' },
  { id: 'venice', name: 'Venice', noun: 'Venice key', env: 'VENICE_API_KEY', field: 'venice_api_key', kind: 'key', inProcess: false, uses: 'Harness terminals on the Venice route (venice:<model>).' },
  { id: 'cloudflare', name: 'Cloudflare API token', noun: 'Cloudflare API token', env: 'CLOUDFLARE_API_TOKEN', field: 'cloudflare_api_token', kind: 'key', inProcess: true, uses: 'Harness terminals on the Cloudflare Workers AI route (cloudflare:<model>); needs the account id too.', page: 'https://dash.cloudflare.com/profile/api-tokens' },
  { id: 'cloudflare-account', name: 'Cloudflare account id', noun: 'Cloudflare account id', env: 'CLOUDFLARE_ACCOUNT_ID', field: 'cloudflare_account_id', kind: 'id', inProcess: true, uses: 'Part of the Cloudflare Workers AI address. An id, not a secret.' },
  { id: 'roboflow', name: 'Roboflow', noun: 'Roboflow key', env: 'ROBOFLOW_API_KEY', field: 'roboflow_api_key', kind: 'key', inProcess: true, uses: 'VoxVision and the vision tools.' },
  { id: 'tldraw', name: 'tldraw licence', noun: 'tldraw licence', env: 'TLDRAW_LICENSE_KEY', field: 'tldraw_license_key', kind: 'key', inProcess: true, uses: 'The boards. Without it tldraw shows its own notice on them.' },
];

export const homeKey = (id: string): HomeKey | undefined => HOME_KEYS.find((k) => k.id === id);

const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

// what applyHomeKeys put into an environment, by that environment: the name and the value it set (never listed, never logged)
const applied = new WeakMap<object, Map<string, string>>();
const mineOf = (env: Env): Map<string, string> => { let m = applied.get(env); if (!m) { m = new Map(); applied.set(env, m); } return m; };

/** Whether `name` in this environment holds what an earlier applyHomeKeys put there (and nothing has set it since). */
export const isHomeApplied = (env: Env, name: string): boolean => {
  const v = applied.get(env)?.get(name);
  return v !== undefined && env[name] === v;
};

const savedBody = (env: Env): Record<string, unknown> | null => {
  const r = readBody(providersFile(env));
  return 'body' in r ? r.body : null;
};

/**
 * Fills the variables of HOME_KEYS that Timmy's own code reads in its process (inProcess) and that this environment does
 * not set, from the Timmy home, and takes back the ones an earlier call filled that the Timmy home no longer holds. A variable the environment itself sets is never touched.
 * Returns names only.
 */
export function applyHomeKeys(env: Env = process.env): { applied: string[]; kept: string[]; removed: string[] } {
  const out = { applied: [] as string[], kept: [] as string[], removed: [] as string[] };
  const body = savedBody(env);
  if (!body) return out;
  const mine = mineOf(env);
  for (const k of HOME_KEYS) {
    const now = text(env[k.env]);
    const wasMine = isHomeApplied(env, k.env);
    if (now && !wasMine) { mine.delete(k.env); out.kept.push(k.env); continue; }
    // (a key only a route uses is looked up by the session that opens on that route; it is not put here)
    const saved = k.inProcess ? text(body[k.field]) : '';
    if (saved) { env[k.env] = saved; mine.set(k.env, saved); out.applied.push(k.env); }
    else if (wasMine) { delete env[k.env]; mine.delete(k.env); out.removed.push(k.env); }
  }
  return out;
}

/**
 * This environment without the variables applyHomeKeys filled in: what the person's own environment set, and nothing Timmy
 * added from the Timmy home. A program Timmy starts for a session is given this (and its route's own variables), so a key
 * saved for one provider is not readable by a program that runs on another. A new object.
 */
export function withoutHomeApplied(env: Env): Env {
  const out: Env = { ...env };
  for (const k of HOME_KEYS) if (isHomeApplied(env, k.env)) delete out[k.env];
  return out;
}

/**
 * This environment with the keys of HOME_KEYS the Timmy home holds and the environment does not set (the licence the app's
 * config hands the page is read this way). A new object: nothing is written to `env`.
 */
export function withHomeKeys(env: Env): Env {
  const out: Env = { ...env };
  const body = savedBody(env);
  if (body) for (const k of HOME_KEYS) { if (!text(out[k.env])) { const saved = text(body[k.field]); if (saved) out[k.env] = saved; } }
  return out;
}

/**
 * Where a session LOOKS UP its route's key (never the program's own environment: src/session/service.ts hands the program
 * its route's variables only). This environment with the saved keys the environment does not set: the keys of
 * HOME_KEYS from the Timmy home, and the two chat keys as the chat itself would find them. A new object: nothing is
 * written to `env`. The environment's own variables win.
 */
export function savedKeysFor(env: Env, cwd: string): Env {
  const out = withHomeKeys(env);
  for (const id of ['openrouter', 'ollama-cloud'] as const) {
    if (text(out[KEY_ENV[id]])) continue;
    let k: ReturnType<typeof keyInUse> = null;
    try { k = keyInUse(id, env, cwd); } catch { k = null; }
    if (k) out[KEY_ENV[id]] = k.key;
  }
  return out;
}

export interface HomeKeyRow {
  id: string;
  name: string;
  env: string;
  kind: HomeKeyKind;
  uses: string;
  page: string | null;
  /** whether Timmy has a value to use now */
  set: boolean;
  /** where the value in use is kept */
  from: 'environment' | 'providers.json' | null;
  /** whether the Timmy home holds one (it may not be the one in use: the environment wins) */
  saved: boolean;
  /** a key's fingerprint, never the key */
  fingerprint: string | null;
  /** an id's value (kind "id" only: not a secret) */
  value: string | null;
  words: string;
}

function rowOf(k: HomeKey, env: Env, body: Record<string, unknown> | null): HomeKeyRow {
  const saved = body ? text(body[k.field]) : undefined;
  const now = text(env[k.env]);
  const fromEnv = Boolean(now) && !isHomeApplied(env, k.env);
  const used = fromEnv ? now : saved;
  const from: HomeKeyRow['from'] = fromEnv ? 'environment' : saved ? 'providers.json' : null;
  const words = fromEnv ? `${k.env} is set in the environment Timmy was started from${saved ? '; the one saved in the Timmy home is not used while it is' : ''}.`
    : saved ? 'Saved in the Timmy home (providers.json, 0600).' : 'Not set.';
  return {
    id: k.id, name: k.name, env: k.env, kind: k.kind, uses: k.uses, page: k.page ?? null,
    set: Boolean(used), from, saved: Boolean(saved),
    fingerprint: used && k.kind === 'key' ? keyFingerprint(used) : null,
    value: used && k.kind === 'id' ? used : null,
    words,
  };
}

/** Each key of the table as a page may show it: set or not, where it is kept, a fingerprint. Never a key. */
export function homeKeyRows(env: Env = process.env): HomeKeyRow[] {
  const body = savedBody(env);
  return HOME_KEYS.map((k) => rowOf(k, env, body));
}

/** An id that goes into an address: letters, digits, dashes and underscores (as src/session/routes.ts takes it). */
const ID_SHAPE = /^[A-Za-z0-9_-]{1,64}$/;

/** A pasted value as it is kept (trimmed), or why it is not taken. The words never repeat what was pasted. */
export function checkHomeKeyShape(k: HomeKey, raw: unknown): { value: string } | { why: string } {
  if (typeof raw !== 'string' || !raw.trim()) return { why: `nothing was pasted: paste the ${k.name}${k.page ? ` from ${k.page}` : ''}` };
  const value = raw.trim();
  if (k.kind === 'id') return ID_SHAPE.test(value) ? { value } : { why: `that is not a ${k.name}: it is 1 to 64 letters, digits, dashes or underscores` };
  if (/[\s\x00-\x1f\x7f-\x9f]/.test(value)) return { why: `that is not one ${k.name}: it holds a space, a line break or a control character (paste it alone)` };
  if (!/^[\x21-\x7e]+$/.test(value)) return { why: `that is not a ${k.name}: it is plain letters, digits and punctuation` };
  if (value.includes('://')) return { why: `that is an address, not a ${k.name}` };
  if (value.length < 8 || value.length > 4096) return { why: `that is not a ${k.name}: it is 8 to 4096 characters, and this is ${value.length}` };
  return { value };
}

export type HomeKeyResult = { ok: true; row: HomeKeyRow; words: string } | { ok: false; status: 400 | 404 | 500; why: string };

const NO_SUCH = `no such key: ${HOME_KEYS.map((k) => k.id).join(', ')}`;

/** Saves a pasted value in providers.json in the Timmy home (0600). Nothing is sent anywhere to check it. */
export function saveHomeKey(id: string, raw: unknown, env: Env = process.env): HomeKeyResult {
  const k = homeKey(id);
  if (!k) return { ok: false, status: 404, why: NO_SUCH };
  const shaped = checkHomeKeyShape(k, raw);
  if ('why' in shaped) return { ok: false, status: 400, why: shaped.why };
  const file = providersFile(env);
  const r = readBody(file);
  if ('why' in r) return { ok: false, status: 500, why: r.why };
  try { writeBody(file, { ...r.body, [k.field]: shaped.value }); } catch (e) {
    return { ok: false, status: 500, why: `the ${k.name} was not saved: providers.json could not be written (${(e as NodeJS.ErrnoException).code ?? 'error'})` };
  }
  const row = rowOf(k, env, { ...r.body, [k.field]: shaped.value });
  const shadowed = row.from === 'environment' ? ` ${k.env} is set in the environment Timmy was started from, and is used before it.` : '';
  return { ok: true, row, words: `Saved, not checked: the ${k.noun} is in providers.json in the Timmy home (0600). Nothing was sent to check it.${shadowed}` };
}

/** Removes the value from providers.json (nothing else). A variable the environment sets is not Timmy's to remove. */
export function forgetHomeKey(id: string, env: Env = process.env): HomeKeyResult & { removed?: boolean } {
  const k = homeKey(id);
  if (!k) return { ok: false, status: 404, why: NO_SUCH };
  const file = providersFile(env);
  const r = readBody(file);
  if ('why' in r) return { ok: false, status: 500, why: r.why };
  const had = Object.prototype.hasOwnProperty.call(r.body, k.field);
  const { [k.field]: _gone, ...rest } = r.body;
  void _gone;
  if (had) {
    try { writeBody(file, rest); } catch (e) {
      return { ok: false, status: 500, why: `the ${k.name} was not forgotten: providers.json could not be written (${(e as NodeJS.ErrnoException).code ?? 'error'})` };
    }
  }
  const stillEnv = Boolean(text(env[k.env])) && !isHomeApplied(env, k.env);
  const words = (had ? `Forgotten: providers.json in the Timmy home no longer holds the ${k.noun}.` : `providers.json in the Timmy home held no ${k.noun}.`)
    + (stillEnv ? ` Still in use: ${k.env} from the environment Timmy was started from, which Timmy does not change.` : '');
  // (the row is read with the field gone; a variable applyHomeKeys filled is taken back by the caller's next applyHomeKeys)
  const row = rowOf(k, stillEnv ? env : { ...env, [k.env]: undefined }, rest);
  return { ok: true, removed: had, row, words };
}

/**
 * For a caller in this process that was given no environment of its own (the terminal's `timmy session`, Timmy's MCP tools,
 * the chat's session tools): the lookup a session needs for its route's key, this process's environment with the saved
 * keys it does not set. A caller that was handed an environment or a lookup (a test, the companion's Master scope) keeps
 * what it was handed: nothing is read from the Timmy home on its behalf.
 */
export function sessionKeyLookup(opts: { env?: Env; keys?: Env }, cwd: string): { keys?: Env } {
  return opts.env || opts.keys ? {} : { keys: savedKeysFor(process.env, cwd) };
}
