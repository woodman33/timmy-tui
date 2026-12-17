/**
 * Round R26 (the operator's orders of 2026-12-17: "why … does openrouter … not even … let me enter an api?" and "why don't
 * the keys transfer??"): `timmy keys` (src/setup/keys-cli.ts), the terminal's way into the store the Timmy app's Models page
 * writes. Every key here is a FAKE made by this file; every home and file is a folder of this test; no provider is asked
 * (the one check is a FAKE answer given to the command).
 */
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { KEY_NAMES, KEY_VARIABLES, KEYS_HELP, hiddenInput, parseEnvFile, runKeys } from '../src/setup/keys-cli.js';
import { HOME_KEYS } from '../src/setup/home-keys.js';
import { ENDPOINTS } from '../src/session/routes.js';

let box = '';
let env: Record<string, string | undefined> = {};
let said: string[] = [];
let errs: string[] = [];
const fake = (what: string): string => `FAKE-${what}-${randomBytes(12).toString('hex')}`;
const kept = (): Record<string, unknown> => JSON.parse(readFileSync(join(env.TIMMY_HOME!, 'providers.json'), 'utf8')) as Record<string, unknown>;
const run = (argv: string[], more: Parameters<typeof runKeys>[1] = {}) => runKeys(argv, { env, cwd: join(box, 'work'), out: (l) => said.push(l), err: (l) => errs.push(l), readSecret: async () => { throw new Error('no key was expected to be asked for'); }, ...more });
const all = (): string => [...said, ...errs].join('\n');

beforeEach(() => {
  box = mkdtempSync(join(tmpdir(), 'r26-keys-cli-'));
  mkdirSync(join(box, 'home'), { recursive: true, mode: 0o700 });
  mkdirSync(join(box, 'work'));
  env = { TIMMY_HOME: join(box, 'home'), TIMMY_SETTINGS_DIR: join(box, 'settings') };
  said = []; errs = [];
});
afterEach(() => { rmSync(box, { recursive: true, force: true }); });

describe('timmy keys: the keys Timmy can use, from the terminal', () => {
  it('the names and variables: the two chat keys, then every key the app’s page holds; each harness route’s key has one', () => {
    expect(KEY_NAMES).toEqual(['openrouter', 'ollama-cloud', ...HOME_KEYS.map((k) => k.id)]);
    expect(KEY_VARIABLES).toMatchObject({ OPENROUTER_API_KEY: 'openrouter', OLLAMA_API_KEY: 'ollama-cloud', HF_TOKEN: 'huggingface', ANONROUTER_API_KEY: 'anonrouter', TLDRAW_LICENSE_KEY: 'tldraw', ROBOFLOW_API_KEY: 'roboflow' });
    for (const e of ENDPOINTS) for (const v of [e.keyEnv, e.inUrl]) if (v) expect(v in KEY_VARIABLES, `${e.id}: ${v}`).toBe(true);
    for (const n of KEY_NAMES) expect(KEYS_HELP, n).toContain(n);
  });

  it('a NAME=value file is read as a shell writes it: export, quotes, comments; nothing is expanded; the last line of a name wins', () => {
    const m = parseEnvFile(['# a comment', '', 'export A_KEY="quoted value"', "B_KEY='single'  # after", 'C_KEY=bare # after', 'D_KEY = spaced ', 'not a line', 'E_KEY=$HOME/x', 'A_KEY=second', 'F_KEY=', '9BAD=x'].join('\r\n'));
    expect([...m]).toEqual([['A_KEY', 'second'], ['B_KEY', 'single'], ['C_KEY', 'bare'], ['D_KEY', 'spaced'], ['E_KEY', '$HOME/x'], ['F_KEY', '']]);
  });

  it('the hidden prompt keeps what was typed or pasted and nothing a terminal adds: paste markers, arrow keys, control characters', () => {
    const key = fake('typed');
    const take = (...chunks: string[]) => { const i = hiddenInput(); let how = 'more'; for (const c of chunks) { how = i.feed(c); if (how !== 'more') break; } return { how, value: i.value() }; };
    expect(take(`${key}\r`)).toEqual({ how: 'done', value: key });
    // a terminal in bracketed-paste mode wraps a paste in ESC[200~ … ESC[201~
    expect(take(`\u001b[200~${key}\u001b[201~`, '\r')).toEqual({ how: 'done', value: key });
    // an escape sequence split across two reads; arrow and function keys pressed by the way
    expect(take(`${key.slice(0, 6)}\u001b`, `[A${key.slice(6, 12)}\u001bOP\u001b[1;5C`, `${key.slice(12)}\n`)).toEqual({ how: 'done', value: key });
    // Backspace takes one back; other control characters are not kept; spaces around are trimmed
    expect(take(` ${key}xy\u007f\b\u0007 \r`)).toEqual({ how: 'done', value: key });
    // Ctrl-C gives up; Ctrl-D gives up on an empty line only
    expect(take(`${key}\u0003`).how).toBe('gave-up');
    expect(take('\u0004').how).toBe('gave-up');
    expect(take(`${key}\u0004\r`)).toEqual({ how: 'done', value: key });
    expect(take(key)).toEqual({ how: 'more', value: key });
  });

  it('set: the key is read hidden, saved where the chat and the app read it, and said back by name and fingerprint only', async () => {
    const or = fake('openrouter');
    const prompts: string[] = [];
    expect(await run(['set', 'openrouter'], { readSecret: async (p) => { prompts.push(p); return or; } })).toBe(0);
    expect(prompts).toEqual(['Paste the OpenRouter key (nothing is shown), then Enter: ']);
    expect(kept().openrouter_api_key).toBe(or);
    expect(statSync(join(env.TIMMY_HOME!, 'providers.json')).mode & 0o777).toBe(0o600);
    expect(said[0]).toMatch(/^Saved, not checked: /);
    expect(said[1]).toBe('Check it:  timmy keys check openrouter');
    const hf = fake('hf-token');
    expect(await run(['set', 'huggingface'], { readSecret: async () => hf })).toBe(0);
    expect(kept()).toMatchObject({ openrouter_api_key: or, hf_token: hf });
    expect(all()).not.toContain(or);
    expect(all()).not.toContain(hf);
    // listed by name: set or not, where, a fingerprint; never a key
    said = [];
    expect(await run([])).toBe(0);
    const list = said.join('\n');
    expect(list).toMatch(/ {2}openrouter +OPENROUTER_API_KEY +set · key [0-9a-f]{12} · from providers\.json in the Timmy home \(0600\)/);
    expect(list).toMatch(/ {2}ollama-cloud +OLLAMA_API_KEY +not set/);
    expect(list).toMatch(/ {2}huggingface +HF_TOKEN +set · key [0-9a-f]{12} · from providers\.json in the Timmy home \(0600\)/);
    expect(list).toMatch(/ {2}anonrouter +ANONROUTER_API_KEY +not set/);
    expect(list).not.toContain(or);
    expect(list).not.toContain(hf);
    // a variable the terminal sets is said as that, and an id (not a secret) is shown as it is
    said = [];
    env.VENICE_API_KEY = fake('venice-from-the-terminal');
    await run(['set', 'cloudflare-account'], { readSecret: async () => 'acctfake123' });
    said = [];
    await run(['list']);
    expect(said.join('\n')).toMatch(/ {2}venice +VENICE_API_KEY +set · key [0-9a-f]{12} · from VENICE_API_KEY in this environment/);
    expect(said.join('\n')).toMatch(/ {2}cloudflare-account +CLOUDFLARE_ACCOUNT_ID +set · acctfake123 · from providers\.json in the Timmy home \(0600\)/);
    expect(said.join('\n')).not.toContain(env.VENICE_API_KEY);
  });

  it('a key is never taken as an argument, and what was typed there is not repeated; nothing given saves nothing', async () => {
    const typed = fake('typed-on-the-command-line');
    expect(await run(['set', 'openrouter', typed])).toBe(2);
    expect(errs.join('\n')).toContain('A key is not taken on the command line');
    expect(all()).not.toContain(typed);
    expect(await run(['set', 'venice'], { readSecret: async () => null })).toBe(1);
    expect(errs.at(-1)).toBe('Nothing was given: nothing was saved.');
    expect(await run(['set', 'venice'], { readSecret: async () => 'short' })).toBe(1);
    expect(errs.at(-1)).toMatch(/^Not saved: /);
    expect(await run(['set', 'nope'], { readSecret: async () => typed })).toBe(2);
    expect(await run(['set'])).toBe(2);
    expect(() => kept()).toThrow();
  });

  it('import: the variables Timmy knows are brought in from a file by name; the rest of the file is left alone and nothing is printed of any value', async () => {
    const cf = fake('cloudflare-token'); const rf = fake('roboflow'); const or = fake('openrouter'); const other = fake('some-other-service');
    const file = join(box, 'work', 'runtime.env');
    writeFileSync(file, [`export CLOUDFLARE_API_TOKEN="${cf}"`, 'CLOUDFLARE_ACCOUNT_ID=acctfake123', `ROBOFLOW_API_KEY=${rf}`, `OPENROUTER_API_KEY='${or}'`, `SOME_OTHER_SECRET=${other}`, 'HF_TOKEN=', ''].join('\n'));
    // only the names asked for
    expect(await run(['import', 'runtime.env', 'ROBOFLOW_API_KEY'])).toBe(0);
    expect(kept()).toEqual({ roboflow_api_key: rf });
    expect(said[0]).toBe('Saved in your Timmy home, not checked: ROBOFLOW_API_KEY.');
    // every variable Timmy knows; an empty one and one Timmy does not read are not taken
    said = [];
    expect(await run(['import', file])).toBe(0);
    expect(kept()).toEqual({ roboflow_api_key: rf, openrouter_api_key: or, cloudflare_api_token: cf, cloudflare_account_id: 'acctfake123' });
    expect(said[0]).toBe('Saved in your Timmy home, not checked: OPENROUTER_API_KEY, CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, ROBOFLOW_API_KEY.');
    for (const secret of [cf, rf, or, other]) expect(all()).not.toContain(secret);
    expect(JSON.stringify(kept())).not.toContain(other);
    // asked for by name and not there; a name Timmy does not read; a file that is not there; a file with nothing of Timmy's
    expect(await run(['import', file, 'VENICE_API_KEY'])).toBe(1);
    expect(errs.at(-1)).toBe('Not in that file: VENICE_API_KEY.');
    expect(await run(['import', file, 'SOME_OTHER_SECRET'])).toBe(2);
    expect(errs.at(-1)).toMatch(/^Timmy reads no variable called SOME_OTHER_SECRET\. The variables: OPENROUTER_API_KEY, OLLAMA_API_KEY, HF_TOKEN, /);
    expect(await run(['import', join(box, 'work', 'missing.env')])).toBe(1);
    expect(errs.at(-1)).toBe('That file could not be read: nothing was saved.');
    writeFileSync(join(box, 'work', 'none.env'), `SOME_OTHER_SECRET=${other}\n`);
    expect(await run(['import', 'none.env'])).toBe(1);
    expect(errs.at(-1)).toMatch(/^That file sets none of the variables Timmy reads/);
    expect(await run(['import'])).toBe(2);
    for (const secret of [cf, rf, or, other]) expect(all()).not.toContain(secret);
  });

  it('forget removes a saved key; check asks the provider only for the two keys a provider can be asked about', async () => {
    const or = fake('openrouter'); const anon = fake('anonrouter');
    await run(['set', 'openrouter'], { readSecret: async () => or });
    await run(['set', 'anonrouter'], { readSecret: async () => anon });
    const asked: string[] = [];
    expect(await run(['check', 'openrouter'], { check: async (id) => { asked.push(id); return { state: 'refused', words: 'OpenRouter did not take the key (FAKE answer).' }; } })).toBe(1);
    expect(errs.at(-1)).toBe('OpenRouter: refused. OpenRouter did not take the key (FAKE answer).');
    expect(await run(['check', 'openrouter'], { check: async (id) => { asked.push(id); return { state: 'checked', words: 'OpenRouter took the key (FAKE answer).' }; } })).toBe(0);
    expect(said.at(-1)).toBe('OpenRouter: checked. OpenRouter took the key (FAKE answer).');
    expect(asked).toEqual(['openrouter', 'openrouter']);
    // no key: nothing is asked; a key no provider call checks: said so, not asked
    expect(await run(['check', 'ollama-cloud'], { check: async () => { throw new Error('not to be asked'); } })).toBe(1);
    expect(errs.at(-1)).toContain('No Ollama Cloud key is set. Set one:  timmy keys set ollama-cloud');
    expect(await run(['check', 'anonrouter'], { check: async () => { throw new Error('not to be asked'); } })).toBe(1);
    expect(errs.at(-1)).toContain('Nothing checks the AnonRouter key yet');
    expect(await run(['forget', 'anonrouter'])).toBe(0);
    expect(said.at(-1)).toBe('Forgotten: providers.json in the Timmy home no longer holds the AnonRouter key.');
    expect(await run(['forget', 'openrouter'])).toBe(0);
    expect(kept()).toEqual({});
    expect(await run(['forget', 'nope'])).toBe(2);
    expect(await run(['bogus'])).toBe(2);
    expect(await run(['--help'])).toBe(0);
    expect(said.at(-1)).toBe(KEYS_HELP);
    for (const secret of [or, anon]) expect(all()).not.toContain(secret);
  });
});

describe('timmy session, from the terminal, finds the keys saved in the Timmy home', () => {
  it('`timmy session endpoints --json` (the real command, a Timmy home of this test): a saved key reads as set, by its variable’s name only', async () => {
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    const anon = fake('anonrouter'); const or = fake('openrouter');
    await run(['set', 'anonrouter'], { readSecret: async () => anon });
    await run(['set', 'openrouter'], { readSecret: async () => or });
    const root = join(import.meta.dirname, '..');
    const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !(k in KEY_VARIABLES)));
    const { stdout } = await promisify(execFile)(process.execPath, ['--import', 'tsx', join(root, 'src', 'cli.ts'), '--json', 'session', 'endpoints'],
      { cwd: root, env: { ...clean, TIMMY_HOME: env.TIMMY_HOME, TIMMY_SETTINGS_DIR: env.TIMMY_SETTINGS_DIR }, timeout: 120_000 });
    const rows = (JSON.parse(stdout) as { endpoints: Array<{ id: string; key_env: string | null; key_set: boolean }> }).endpoints;
    const of = (id: string) => rows.find((r) => r.id === id)!;
    expect(of('anonrouter')).toMatchObject({ key_env: 'ANONROUTER_API_KEY', key_set: true });
    expect(of('openrouter')).toMatchObject({ key_env: 'OPENROUTER_API_KEY', key_set: true });
    expect(of('venice')).toMatchObject({ key_set: false });
    expect(stdout).not.toContain(anon);
    expect(stdout).not.toContain(or);
  }, 150_000);
});
