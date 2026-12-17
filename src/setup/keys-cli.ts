/**
 * `timmy keys`: the keys Timmy can use, from the terminal (round R26; the operator's order of 2026-12-17: "why … does
 * openrouter … not even … let me enter an api? or ollama cloud or hugging face or orca router or anonrouter etc", and the
 * order before it: "why don't the keys transfer??").
 *
 *   timmy keys                        every key by name: its variable, whether it is set and where (never the key)
 *   timmy keys set <name>             paste one at a hidden prompt, or pipe it in (timmy keys set tldraw < licence.txt)
 *   timmy keys import <file> [NAME…]  bring keys in from a NAME=value file: the names Timmy knows, or only those named
 *   timmy keys forget <name>          remove a saved one
 *   timmy keys check <name>           ask the provider's key endpoint whether it takes the key (no model is called)
 *
 * The same store the Timmy app's Models page writes: providers.json in the Timmy home, readable by its owner only
 * (src/setup/provider-keys.ts for the two chat keys, src/setup/home-keys.ts for the rest). A variable the terminal sets is
 * used before a saved one, and is never changed here.
 *
 * A key is never printed, and never taken as an argument: an argument stays in the shell's history and shows in the
 * process list. What is said back is the key's name, its variable and a fingerprint (twelve hex of a SHA-256).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { HOME_KEYS, forgetHomeKey, homeKey, homeKeyRows, saveHomeKey } from './home-keys.js';
import { KEY_ENV, KEY_PAGE, PROVIDER_NAME, forgetKey, keyWhere, saveKey, type KeyedProvider } from './provider-keys.js';
import { checkProvider, type ProviderState } from './providers-state.js';

type Env = NodeJS.ProcessEnv | Record<string, string | undefined>;

export interface KeysDeps {
  env?: Env;
  cwd?: string;
  out?: (line: string) => void;
  err?: (line: string) => void;
  /** The key, read without showing it: piped standard input, or a hidden prompt on a terminal. null: nothing was given. */
  readSecret?: (prompt: string) => Promise<string | null>;
  readFile?: (path: string) => string;
  check?: (id: 'openrouter' | 'ollama-cloud', ctx: { env: Env; cwd: string }) => Promise<Pick<ProviderState, 'state' | 'words'>>;
}

const CHAT: readonly KeyedProvider[] = ['openrouter', 'ollama-cloud'];
const isChat = (id: string): id is KeyedProvider => (CHAT as readonly string[]).includes(id);
/** Every name `timmy keys` takes, in the order it lists them. */
export const KEY_NAMES: readonly string[] = [...CHAT, ...HOME_KEYS.map((k) => k.id)];
/** The variable each name is read from: what `import` looks for in a file. */
export const KEY_VARIABLES: Readonly<Record<string, string>> = Object.freeze({ ...Object.fromEntries(CHAT.map((id) => [KEY_ENV[id], id])), ...Object.fromEntries(HOME_KEYS.map((k) => [k.env, k.id])) });

export const KEYS_HELP = `timmy keys: the keys Timmy can use

  timmy keys                         every key by name: its variable, whether it is set and where (never the key)
  timmy keys set <name>              paste one at a hidden prompt, or pipe it in:  timmy keys set tldraw < licence.txt
  timmy keys import <file> [NAME…]   bring keys in from a NAME=value file: the variables Timmy knows, or only those named
  timmy keys forget <name>           remove a saved one
  timmy keys check <name>            ask the provider whether it takes the key (openrouter, ollama-cloud; no model is called)

Names: ${KEY_NAMES.join(', ')}

Keys are kept in providers.json in your Timmy home, readable by you only. A variable your terminal sets is used before a
saved key. A key is never printed and never taken as an argument (an argument stays in your shell's history).
The Timmy app has the same fields: timmy app, then Models & accounts.`;

/**
 * NAME=value lines as a shell's env file writes them: an optional `export`, a value bare or in quotes, `#` comments. Nothing
 * is expanded or run. A name is returned once, with the value of its last line (as a shell would have it).
 */
export function parseEnvFile(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let v = m[2].trim();
    const quoted = /^(['"])(.*)\1\s*(?:#.*)?$/.exec(v);
    if (quoted) v = quoted[2];
    else v = v.replace(/\s+#.*$/, '').trim();
    out.set(m[1], v);
  }
  return out;
}

/**
 * What a hidden prompt keeps of what a terminal sends, one chunk at a time. Enter ends it; Ctrl-C, or Ctrl-D on an empty
 * line, gives it up; Backspace takes one character back. An escape sequence is not part of what was typed or pasted: an
 * arrow key (ESC [ A), a function key (ESC O P), and the markers a terminal in bracketed-paste mode puts around a paste
 * (ESC [ 200 ~ … ESC [ 201 ~) are dropped whole, also when one is split across two chunks.
 */
export function hiddenInput(): { feed: (chunk: string) => 'more' | 'done' | 'gave-up'; value: () => string } {
  let typed = '';
  // 0 none · 1 after ESC · 2 inside a CSI sequence (until its final byte, @ to ~) · 3 after ESC O (one more byte)
  let esc = 0;
  return {
    value: () => typed.trim(),
    feed(chunk) {
      for (const ch of chunk) {
        if (esc === 1) { esc = ch === '[' ? 2 : ch === 'O' ? 3 : 0; continue; }
        if (esc === 2) { if (ch >= '@' && ch <= '~') esc = 0; continue; }
        if (esc === 3) { esc = 0; continue; }
        if (ch === '\u001b') { esc = 1; continue; }
        if (ch === '\r' || ch === '\n') return 'done';
        if (ch === '\u0003' || (ch === '\u0004' && !typed)) return 'gave-up';
        if (ch === '\u007f' || ch === '\b') { typed = typed.slice(0, -1); continue; }
        if (ch < ' ') continue; // (other control characters)
        typed += ch;
      }
      return 'more';
    },
  };
}

/** Piped standard input in full, or a prompt on the terminal that shows nothing of what is typed or pasted. */
async function readSecretFromTerminal(prompt: string): Promise<string | null> {
  const stdin = process.stdin;
  if (!stdin.isTTY) {
    const parts: Buffer[] = [];
    for await (const chunk of stdin) parts.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    const text = Buffer.concat(parts).toString('utf8').trim();
    return text || null;
  }
  process.stderr.write(prompt);
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding('utf8');
  return new Promise((done) => {
    const input = hiddenInput();
    const end = (value: string | null): void => {
      stdin.off('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      process.stderr.write('\n');
      done(value);
    };
    const onData = (chunk: string): void => {
      const how = input.feed(chunk);
      if (how === 'done') end(input.value() || null);
      else if (how === 'gave-up') end(null);
    };
    stdin.on('data', onData);
  });
}

const pad = (s: string, n: number): string => (s.length >= n ? `${s} ` : s + ' '.repeat(n - s.length));

function listLines(env: Env, cwd: string): string[] {
  const lines = ['KEYS TIMMY CAN USE', ''];
  for (const id of CHAT) {
    const where = keyWhere(id, env, cwd);
    lines.push(`  ${pad(id, 20)}${pad(KEY_ENV[id], 24)}${where ? `set · ${where.fingerprint} · from ${where.words}` : 'not set'}`);
  }
  for (const r of homeKeyRows(env)) {
    const how = !r.set ? 'not set' : `set · ${r.fingerprint ?? r.value ?? ''} · from ${r.from === 'environment' ? `${r.env} in this environment` : 'providers.json in the Timmy home (0600)'}`;
    lines.push(`  ${pad(r.id, 20)}${pad(r.env, 24)}${how}`);
  }
  lines.push('', 'Kept in providers.json in your Timmy home, readable by you only. A variable your terminal sets is used first.',
    'Set one:    timmy keys set <name>            (a hidden prompt; or pipe it: timmy keys set tldraw < licence.txt)',
    'Bring in:   timmy keys import <file>         (NAME=value lines; only the variables above are taken)',
    'Forget one: timmy keys forget <name>',
    'Check one:  timmy keys check openrouter      (asks the provider; no model is called)');
  return lines;
}

const unknownName = (name: string): string => `Timmy has no key called "${name.slice(0, 40)}". The names: ${KEY_NAMES.join(', ')}.`;

/** Save one value under a name: a chat key through its own store (the chat reads it there), the rest through the home keys. */
function saveOne(id: string, value: string, env: Env, cwd: string): { ok: true; words: string } | { ok: false; why: string } {
  if (isChat(id)) {
    const r = saveKey(id, value, env, cwd);
    return r.ok ? { ok: true, words: r.words } : { ok: false, why: r.why };
  }
  const r = saveHomeKey(id, value, env);
  return r.ok ? { ok: true, words: r.words } : { ok: false, why: r.why };
}

export async function runKeys(argv: readonly string[], deps: KeysDeps = {}): Promise<number> {
  const env = deps.env ?? process.env;
  const cwd = deps.cwd ?? process.cwd();
  const out = deps.out ?? ((l: string) => { console.log(l); });
  const err = deps.err ?? ((l: string) => { console.error(l); });
  const [verb = 'list', ...rest] = argv.filter((a) => a !== '--');
  if (verb === '--help' || verb === '-h' || verb === 'help' || rest.includes('--help') || rest.includes('-h')) { out(KEYS_HELP); return 0; }

  if (verb === 'list') { for (const l of listLines(env, cwd)) out(l); return 0; }

  if (verb === 'set') {
    const [name, ...more] = rest;
    if (!name) { err(`Which key? timmy keys set <name>. The names: ${KEY_NAMES.join(', ')}.`); return 2; }
    if (!KEY_NAMES.includes(name)) { err(unknownName(name)); return 2; }
    if (more.length) {
      // (said without repeating it: what was typed may be the key)
      err(`A key is not taken on the command line: it would stay in your shell's history. Run  timmy keys set ${name}  and paste it at the prompt, or pipe it in.`);
      return 2;
    }
    const label = isChat(name) ? `${PROVIDER_NAME[name]} key` : homeKey(name)!.noun;
    const value = await (deps.readSecret ?? readSecretFromTerminal)(`Paste the ${label} (nothing is shown), then Enter: `);
    if (!value) { err('Nothing was given: nothing was saved.'); return 1; }
    const r = saveOne(name, value, env, cwd);
    if (!r.ok) { err(`Not saved: ${r.why}.`); return 1; }
    out(r.words);
    if (isChat(name)) out(`Check it:  timmy keys check ${name}`);
    return 0;
  }

  if (verb === 'import') {
    const [file, ...names] = rest;
    if (!file) { err('Which file? timmy keys import <file> [NAME…]  (NAME=value lines).'); return 2; }
    const unknown = names.filter((n) => !(n in KEY_VARIABLES));
    if (unknown.length) { err(`Timmy reads no variable called ${unknown.map((n) => n.slice(0, 40)).join(', ')}. The variables: ${Object.keys(KEY_VARIABLES).join(', ')}.`); return 2; }
    let text: string;
    try { text = (deps.readFile ?? ((p: string) => readFileSync(p, 'utf8')))(resolve(cwd, file)); }
    catch { err('That file could not be read: nothing was saved.'); return 1; }
    const found = parseEnvFile(text);
    const wanted = names.length ? names : Object.keys(KEY_VARIABLES);
    const saved: string[] = []; const refused: string[] = []; const missing: string[] = [];
    for (const variable of wanted) {
      const value = found.get(variable);
      if (value === undefined || value === '') { if (names.length) missing.push(variable); continue; }
      const r = saveOne(KEY_VARIABLES[variable], value, env, cwd);
      if (r.ok) saved.push(variable); else refused.push(`${variable} (${r.why})`);
    }
    if (saved.length) out(`Saved in your Timmy home, not checked: ${saved.join(', ')}.`);
    if (refused.length) err(`Not saved: ${refused.join('; ')}.`);
    if (missing.length) err(`Not in that file: ${missing.join(', ')}.`);
    if (!saved.length && !refused.length && !missing.length) err(`That file sets none of the variables Timmy reads (${Object.keys(KEY_VARIABLES).join(', ')}): nothing was saved.`);
    if (saved.length) out('A variable your terminal sets is still used first. See them all:  timmy keys');
    return saved.length && !refused.length && !missing.length ? 0 : 1;
  }

  if (verb === 'forget') {
    const [name] = rest;
    if (!name) { err('Which key? timmy keys forget <name>.'); return 2; }
    if (!KEY_NAMES.includes(name)) { err(unknownName(name)); return 2; }
    if (isChat(name)) {
      const r = forgetKey(name, env, cwd);
      if (!r.ok) { err(`Not removed: ${r.why}.`); return 1; }
      out(r.words);
      return 0;
    }
    const r = forgetHomeKey(name, env);
    if (!r.ok) { err(`Not removed: ${r.why}.`); return 1; }
    out(r.words);
    return 0;
  }

  if (verb === 'check') {
    const [name] = rest;
    if (!name) { err('Which key? timmy keys check openrouter  (or ollama-cloud).'); return 2; }
    if (!KEY_NAMES.includes(name)) { err(unknownName(name)); return 2; }
    if (!isChat(name)) { err(`Nothing checks the ${homeKey(name)!.noun} yet: Timmy has no call that asks for it without using it. It is saved, not checked.`); return 1; }
    if (!keyWhere(name, env, cwd)) { err(`No ${PROVIDER_NAME[name]} key is set. Set one:  timmy keys set ${name}   (make one at ${KEY_PAGE[name]})`); return 1; }
    const state = await (deps.check ?? ((id, ctx) => checkProvider(id, { env: ctx.env, cwd: ctx.cwd })))(name, { env, cwd });
    (state.state === 'checked' ? out : err)(`${PROVIDER_NAME[name]}: ${state.state}. ${state.words}`);
    return state.state === 'checked' ? 0 : 1;
  }

  err(`timmy keys has no "${verb.slice(0, 40)}". Try:  timmy keys --help`);
  return 2;
}
