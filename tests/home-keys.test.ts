/**
 * Round R26 (the operator's order of 2026-12-17: "why … does openrouter … not even … let me enter an api? or ollama cloud or
 * hugging face or orca router or anonrouter etc"): the other keys a person gives Timmy on its page, kept in providers.json
 * in the Timmy home (src/setup/home-keys.ts). Every key here is a FAKE made by this file; every home is a folder of this test.
 */
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ENDPOINTS } from '../src/session/routes.js';
import { HOME_KEYS, applyHomeKeys, checkHomeKeyShape, forgetHomeKey, homeKey, homeKeyRows, isHomeApplied, saveHomeKey, savedKeysFor, withoutHomeApplied } from '../src/setup/home-keys.js';

let box = '';
let env: Record<string, string | undefined> = {};
const file = (): string => join(env.TIMMY_HOME!, 'providers.json');
const kept = (): Record<string, unknown> => JSON.parse(readFileSync(file(), 'utf8')) as Record<string, unknown>;
const fake = (what: string): string => `FAKE-${what}-${randomBytes(10).toString('hex')}`;

beforeEach(() => {
  box = mkdtempSync(join(tmpdir(), 'r26-home-keys-'));
  mkdirSync(join(box, 'home'), { recursive: true, mode: 0o700 });
  mkdirSync(join(box, 'project'));
  // (a home, a settings folder and a working folder of this test: the chat key's lookup reads all three)
  env = { TIMMY_HOME: join(box, 'home'), TIMMY_SETTINGS_DIR: join(box, 'settings') };
});
afterEach(() => { rmSync(box, { recursive: true, force: true }); });

describe('the other keys Timmy can use, kept in the Timmy home (home-keys.ts)', () => {
  it('the table: one field and one variable each, none of them a chat key’s, and every harness route’s key can be given', () => {
    expect(HOME_KEYS.map((k) => k.id)).toEqual(['huggingface', 'orcarouter', 'anonrouter', 'venice', 'cloudflare', 'cloudflare-account', 'roboflow', 'tldraw']);
    for (const list of [HOME_KEYS.map((k) => k.id), HOME_KEYS.map((k) => k.env), HOME_KEYS.map((k) => k.field)]) expect(new Set(list).size).toBe(list.length);
    for (const k of HOME_KEYS) {
      expect(k.field, k.id).toMatch(/^[a-z][a-z0-9_]+$/);
      expect(['openrouter_api_key', 'ollama_cloud_api_key', 'ollama_host'], k.id).not.toContain(k.field);
      expect(['OPENROUTER_API_KEY', 'OLLAMA_API_KEY'], k.id).not.toContain(k.env);
      if (k.page) expect(k.page).toMatch(/^https:\/\//);
    }
    // each route a session can take names a variable a person can fill on the page (OpenRouter's is the chat's own key)
    const fillable = new Set([...HOME_KEYS.map((k) => k.env), 'OPENROUTER_API_KEY']);
    for (const e of ENDPOINTS) {
      if (e.keyEnv) expect(fillable.has(e.keyEnv), `${e.id}: ${e.keyEnv}`).toBe(true);
      if (e.inUrl) expect(fillable.has(e.inUrl), `${e.id}: ${e.inUrl}`).toBe(true);
    }
    expect(homeKey('roboflow')?.env).toBe('ROBOFLOW_API_KEY');
    expect(homeKey('nope')).toBeUndefined();
  });

  it('a pasted value is taken or refused by its shape, and the words never repeat it', () => {
    const hf = homeKey('huggingface')!;
    const good = fake('hf-token');
    expect(checkHomeKeyShape(hf, `  ${good}\n`)).toEqual({ value: good });
    for (const bad of ['', '   ', 'short', `has a space ${good}`, `two\n${good}`, `https://example.test/${good}`, `caf\u00e9-${good}`, 'x'.repeat(4097), 42, null]) {
      const r = checkHomeKeyShape(hf, bad);
      expect(r, String(bad).slice(0, 20)).toHaveProperty('why');
      if (typeof bad === 'string' && bad.trim().length > 5) expect((r as { why: string }).why).not.toContain(bad.trim());
    }
    const account = homeKey('cloudflare-account')!;
    expect(checkHomeKeyShape(account, ' acct_FAKE-123 ')).toEqual({ value: 'acct_FAKE-123' });
    for (const bad of ['a/b', '../x', 'a b', 'x'.repeat(65), 'id?token=1']) expect(checkHomeKeyShape(account, bad), bad).toHaveProperty('why');
  });

  it('saved: in providers.json (0600) beside what the file already holds, said by name and fingerprint, never by value', () => {
    writeFileSync(file(), JSON.stringify({ ollama_host: 'http://127.0.0.1:11434', openrouter_api_key: 'FAKE-or-key-already-here-0123456789' }), { mode: 0o644 });
    const key = fake('orcarouter-key');
    const saved = saveHomeKey('orcarouter', key, env);
    expect(saved).toMatchObject({ ok: true, row: { id: 'orcarouter', env: 'ORCAROUTER_API_KEY', set: true, saved: true, from: 'providers.json', value: null } });
    expect(JSON.stringify(saved)).not.toContain(key);
    expect((saved as { row: { fingerprint: string } }).row.fingerprint).toMatch(/^key [0-9a-f]{12}$/);
    expect((saved as { words: string }).words).toMatch(/^Saved, not checked: the OrcaRouter key is in providers\.json in the Timmy home \(0600\)\. Nothing was sent to check it\./);
    expect(kept()).toEqual({ ollama_host: 'http://127.0.0.1:11434', openrouter_api_key: 'FAKE-or-key-already-here-0123456789', orcarouter_api_key: key });
    expect(statSync(file()).mode & 0o777).toBe(0o600);
    // the rows a page shows: every key by name, this one set; no row holds a key
    const rows = homeKeyRows(env);
    expect(rows.map((r) => [r.id, r.set])).toEqual([['huggingface', false], ['orcarouter', true], ['anonrouter', false], ['venice', false], ['cloudflare', false], ['cloudflare-account', false], ['roboflow', false], ['tldraw', false]]);
    expect(JSON.stringify(rows)).not.toContain(key);
    expect(rows.find((r) => r.id === 'huggingface')).toMatchObject({ set: false, from: null, saved: false, fingerprint: null, words: 'Not set.' });
    // an id is not a secret: it is shown as it is
    expect(saveHomeKey('cloudflare-account', 'acctfake123', env)).toMatchObject({ ok: true, row: { kind: 'id', value: 'acctfake123', fingerprint: null } });
    // refusals: an unknown key, a bad shape (nothing written), a providers.json that is not an object (never overwritten)
    expect(saveHomeKey('nope', key, env)).toMatchObject({ ok: false, status: 404 });
    expect(saveHomeKey('venice', 'short', env)).toMatchObject({ ok: false, status: 400 });
    expect(kept()).not.toHaveProperty('venice_api_key');
    writeFileSync(file(), '["not an object"]');
    expect(saveHomeKey('venice', fake('venice'), env)).toMatchObject({ ok: false, status: 500 });
    expect(readFileSync(file(), 'utf8')).toBe('["not an object"]');
  });

  it('the environment wins: a variable it sets is used, said so, and never replaced or removed', () => {
    const mine = fake('env-roboflow');
    const saved = fake('saved-roboflow');
    const withEnv = { ...env, ROBOFLOW_API_KEY: mine };
    const r = saveHomeKey('roboflow', saved, withEnv);
    expect(r).toMatchObject({ ok: true, row: { from: 'environment', saved: true, set: true } });
    expect((r as { words: string }).words).toContain('ROBOFLOW_API_KEY is set in the environment Timmy was started from, and is used before it.');
    expect(applyHomeKeys(withEnv)).toEqual({ applied: [], kept: ['ROBOFLOW_API_KEY'], removed: [] });
    expect(withEnv.ROBOFLOW_API_KEY).toBe(mine);
    const gone = forgetHomeKey('roboflow', withEnv);
    expect(gone).toMatchObject({ ok: true, removed: true, row: { from: 'environment', saved: false, set: true } });
    expect((gone as { words: string }).words).toContain('Still in use: ROBOFLOW_API_KEY from the environment Timmy was started from');
    expect(withEnv.ROBOFLOW_API_KEY).toBe(mine);
  });

  it('`timmy app` fills what the environment does not set, follows a replaced key, and takes back a forgotten one', () => {
    const licence = fake('tldraw-licence');
    const token = fake('hf-token');
    saveHomeKey('tldraw', licence, env);
    saveHomeKey('huggingface', token, env);
    const proc: Record<string, string | undefined> = { ...env, VENICE_API_KEY: 'FAKE-venice-from-the-terminal-0123' };
    const first = applyHomeKeys(proc);
    expect(first).toEqual({ applied: ['HF_TOKEN', 'TLDRAW_LICENSE_KEY'], kept: ['VENICE_API_KEY'], removed: [] });
    expect(JSON.stringify(first)).not.toContain(licence);
    expect([proc.TLDRAW_LICENSE_KEY, proc.HF_TOKEN]).toEqual([licence, token]);
    expect(isHomeApplied(proc, 'HF_TOKEN')).toBe(true);
    expect(isHomeApplied(proc, 'VENICE_API_KEY')).toBe(false);
    // the page's rows say where each is kept, though the process now holds them in variables
    expect(homeKeyRows(proc).filter((r) => r.set).map((r) => [r.id, r.from])).toEqual([['huggingface', 'providers.json'], ['venice', 'environment'], ['tldraw', 'providers.json']]);
    // a key replaced on the page reaches the process at the next apply
    const next = fake('hf-token-2');
    saveHomeKey('huggingface', next, proc);
    expect(applyHomeKeys(proc).applied).toEqual(['HF_TOKEN', 'TLDRAW_LICENSE_KEY']);
    expect(proc.HF_TOKEN).toBe(next);
    // a forgotten one is taken back; one the person has since set themself is theirs
    forgetHomeKey('huggingface', proc);
    proc.TLDRAW_LICENSE_KEY = 'FAKE-licence-typed-in-the-terminal-since';
    expect(applyHomeKeys(proc)).toEqual({ applied: [], kept: ['VENICE_API_KEY', 'TLDRAW_LICENSE_KEY'], removed: ['HF_TOKEN'] });
    expect(proc.HF_TOKEN).toBeUndefined();
    expect(proc.TLDRAW_LICENSE_KEY).toBe('FAKE-licence-typed-in-the-terminal-since');
    // no providers.json at all: nothing is done
    expect(applyHomeKeys({ TIMMY_HOME: join(box, 'empty') })).toEqual({ applied: [], kept: [], removed: [] });
  });

  it('a key only a route uses is never put into the process; a session\'s program is started without what Timmy filled in', () => {
    // which keys Timmy's own code reads in its process, and which are a route's key and nothing else
    expect(HOME_KEYS.filter((k) => !k.inProcess).map((k) => k.id)).toEqual(['orcarouter', 'anonrouter', 'venice']);
    const anon = fake('anonrouter'); const roboflow = fake('roboflow'); const mine = fake('hf-from-my-shell');
    saveHomeKey('anonrouter', anon, env);
    saveHomeKey('roboflow', roboflow, env);
    saveHomeKey('huggingface', fake('hf-saved'), env);
    const proc: Record<string, string | undefined> = { ...env, HF_TOKEN: mine, OTHER: 'kept' };
    expect(applyHomeKeys(proc)).toEqual({ applied: ['ROBOFLOW_API_KEY'], kept: ['HF_TOKEN'], removed: [] });
    expect(proc.ANONROUTER_API_KEY).toBeUndefined();
    // the rows still say the route's key is saved (it is: a session looks it up there)
    expect(homeKeyRows(proc).find((r) => r.id === 'anonrouter')).toMatchObject({ set: true, saved: true, from: 'providers.json' });
    // what a session's program is started with: the person's own environment, not what Timmy filled in
    const forProgram = withoutHomeApplied(proc);
    expect(forProgram).toMatchObject({ HF_TOKEN: mine, OTHER: 'kept' });
    expect(forProgram.ROBOFLOW_API_KEY).toBeUndefined();
    expect(JSON.stringify(forProgram)).not.toContain(roboflow);
    expect(proc.ROBOFLOW_API_KEY, 'the process itself keeps it').toBe(roboflow);
    // and where a session looks its route's key up holds the saved ones
    expect(savedKeysFor(forProgram, join(box, 'project'))).toMatchObject({ ANONROUTER_API_KEY: anon, ROBOFLOW_API_KEY: roboflow, HF_TOKEN: mine });
  });

  it('a session finds the keys the chat finds and the saved ones, in a copy: the environment given is not written', () => {
    const or = `FAKE-openrouter-${randomBytes(12).toString('hex')}`;
    const cloud = `FAKE-ollama-cloud-${randomBytes(12).toString('hex')}`;
    const anon = fake('anonrouter');
    writeFileSync(file(), JSON.stringify({ openrouter_api_key: or, ollama_cloud_api_key: cloud }), { mode: 0o600 });
    saveHomeKey('anonrouter', anon, env);
    saveHomeKey('cloudflare-account', 'acctfake123', env);
    const given = { ...env, HF_TOKEN: 'FAKE-hf-from-the-terminal-0123456789' };
    const before = JSON.stringify(given);
    const out = savedKeysFor(given, join(box, 'project'));
    expect(JSON.stringify(given)).toBe(before);
    expect(out).toMatchObject({ OPENROUTER_API_KEY: or, OLLAMA_API_KEY: cloud, ANONROUTER_API_KEY: anon, CLOUDFLARE_ACCOUNT_ID: 'acctfake123', HF_TOKEN: 'FAKE-hf-from-the-terminal-0123456789' });
    expect(out.VENICE_API_KEY).toBeUndefined();
    // the environment's own chat key is not replaced by the saved one
    expect(savedKeysFor({ ...env, OPENROUTER_API_KEY: 'FAKE-or-from-the-terminal-0123456789' }, join(box, 'project')).OPENROUTER_API_KEY).toBe('FAKE-or-from-the-terminal-0123456789');
  });
});
