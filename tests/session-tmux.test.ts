/**
 * Round R22: the tmux session engine against REAL tmux (skipped, by name, on a machine with none). Each session is a
 * tmux server of its own on a socket named for it (`timmy-s-…`), started with no configuration; the default tmux
 * server is never touched, and every server this file starts is ended in afterEach. The programs are /bin/sh one-liners:
 * no harness and no model runs here.
 *
 * A program whose output is read stays alive until it was read: tmux can close a terminal that ends at once before
 * reading what it printed (seen with tmux 3.4), so a test that printed and exited in one breath would test tmux's race.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { SEND_MAX_BYTES, TmuxEngine, tmuxSocketOf } from '../src/session/engines/tmux.js';
import type { EngineRef } from '../src/session/engine.js';
import { closeSession, interruptSession, keysToSession, openSession, readSession, sendToSession, showSession, waitSession } from '../src/session/service.js';
import { parseSessionArgs, sessionDo } from '../src/session/cli.js';
import { programFound } from '../src/session/program.js';
import { readChain } from '../src/utils/receipts.js';

const hasTmux = spawnSync('tmux', ['-V'], { encoding: 'utf8' }).status === 0;
const roots: string[] = [];
afterAll(() => { for (const r of roots) fs.rmSync(r, { recursive: true, force: true }); });
const project = (): string => { const r = fs.mkdtempSync(path.join(os.tmpdir(), 'session-tmux-')); roots.push(r); return r; };

const engine = new TmuxEngine();
const refs: EngineRef[] = [];
afterEach(() => { for (const r of refs.splice(0)) engine.close(r); });

let n = 0;
const newId = (): string => `s_test${Date.now().toString(36)}${(n++).toString(36).padStart(2, '0')}`;
function open(program: string[], env: NodeJS.ProcessEnv = { PATH: process.env.PATH }, cwd: string = os.tmpdir()): EngineRef {
  const ref = engine.open({ id: newId(), program, cwd, env });
  refs.push(ref);
  return ref;
}
/** Polls the real screen until a pattern shows (the program is a real process: its output takes a moment). */
async function until(ref: EngineRef, pattern: RegExp, ms = 8000): Promise<string> {
  const end = Date.now() + ms;
  for (;;) {
    const screen = engine.read(ref, 200);
    if (pattern.test(screen)) return screen;
    if (Date.now() > end) throw new Error(`the screen never showed ${pattern}: ${JSON.stringify(screen)} (${JSON.stringify(engine.probe(ref))})`);
    await new Promise((ok) => setTimeout(ok, 50));
  }
}
async function untilEnded(ref: EngineRef, ms = 8000): Promise<number | null> {
  const end = Date.now() + ms;
  for (;;) {
    const p = engine.probe(ref);
    if (p.exited) return p.exit_status;
    if (Date.now() > end) throw new Error('the program never ended');
    await new Promise((ok) => setTimeout(ok, 50));
  }
}
/** Reads a line, prints what it got, then waits for one more Enter before it ends with status 7. */
const ECHO = 'printf "ready> "; IFS= read -r line; printf "got:[%s]\\n" "$line"; IFS= read -r _; exit 7';

describe.skipIf(!hasTmux)('the tmux engine, REAL tmux', () => {
  it('is available and says its version', () => {
    expect(engine.available()).toMatchObject({ ok: true, version: expect.stringMatching(/^tmux /) });
    expect(new TmuxEngine('no-such-tmux-binary').available()).toMatchObject({ ok: false, why: expect.stringMatching(/did not answer -V/) });
  });

  it('starts the program directly: every word reaches it as it was, and neither a shell nor tmux reads any of them', async () => {
    // words a shell or tmux would change: a trailing semicolon, a lone semicolon, an escaped one, a dollar, a glob, a quote, a tmux format
    const words = ['a;', ';', 'b\\;', '$HOME', '*', 'two words', '--x', "it's", '#{pid}', 'last'];
    const ref = open(['/bin/sh', '-c', 'printf "[%s]\\n" "$@"; exec sleep 600', 'sh', ...words]);
    const screen = await until(ref, /\[last\]$/);
    expect(screen.split('\n')).toEqual(words.map((w) => `[${w}]`));
    expect(engine.probe(ref)).toEqual({ held: true, exited: false, exit_status: null });
  });

  it('the program gets the opener\'s environment and its folder; inside, TMUX names the session\'s own server', async () => {
    const dir = project();
    const ref = open(['/bin/sh', '-c', 'echo "var=$SESSION_TEST_VAR"; pwd; echo "TMUX=$TMUX"; echo done; exec sleep 600'],
      { PATH: process.env.PATH, SESSION_TEST_VAR: 'from-the-opener', TMUX: '/tmp/outer-tmux,1,0', TMUX_PANE: '%99' }, dir);
    const screen = await until(ref, /^done$/m);
    expect(screen).toContain('var=from-the-opener');
    expect(screen).toContain(fs.realpathSync(dir));
    // the opener's own TMUX (another server's socket) does not follow the program in
    expect(screen).not.toContain('/tmp/outer-tmux');
    expect(screen).toMatch(new RegExp(`TMUX=.*${ref.socket}`));
  });

  it('send types the text exactly, then Enter; a dash, a semicolon, a dollar and a backtick are text, not commands', async () => {
    const ref = open(['/bin/sh', '-c', ECHO]);
    await until(ref, /ready>$/);
    const TEXT = '-hello; echo $HOME `id` "q" #{pid}';
    engine.send(ref, TEXT, true);
    await until(ref, /got:\[.*\]$/);
    expect(engine.read(ref, 20).split('\n').at(-1)).toBe(`got:[${TEXT}]`);
    engine.keys(ref, ['Enter']);
    expect(await untilEnded(ref)).toBe(7);
    // after the program ended, its last screen is what is read: tmux's own closing line is not the program's
    const after = engine.read(ref, 20);
    expect(after).not.toMatch(/Pane is dead/);
    expect(after.split('\n').at(-1)).toBe(`got:[${TEXT}]`);
  });

  it('a text that ends in a semicolon, or is one, arrives whole (tmux would read it as the end of its own command)', async () => {
    const ref = open(['/bin/sh', '-c', 'echo ready; IFS= read -r a; IFS= read -r b; IFS= read -r c; printf "a=[%s] b=[%s] c=[%s]\\n" "$a" "$b" "$c"; IFS= read -r _']);
    await until(ref, /^ready$/m);
    engine.send(ref, 'ends with;', true);
    engine.send(ref, ';', true);
    engine.send(ref, 'escaped\\;', true);
    const screen = await until(ref, /c=\[.*\]$/);
    expect(screen.split('\n').at(-1)).toBe('a=[ends with;] b=[;] c=[escaped\\;]');
  });

  it('send without Enter leaves the text typed; keys press by name', async () => {
    const ref = open(['/bin/sh', '-c', ECHO]);
    await until(ref, /ready>$/);
    engine.send(ref, 'half', false);
    await until(ref, /ready> half$/);
    expect(engine.probe(ref).exited).toBe(false);
    engine.send(ref, ' and half', false);
    engine.keys(ref, ['Enter']);
    await until(ref, /got:\[half and half\]$/);
  });

  it('several lines go in as one paste and arrive as lines, a last semicolon included', async () => {
    const ref = open(['/bin/sh', '-c', 'echo ready; IFS= read -r a; IFS= read -r b; printf "a=[%s] b=[%s]\\n" "$a" "$b"; IFS= read -r _']);
    await until(ref, /^ready$/m);
    engine.send(ref, 'first line\nsecond; line;', true);
    await until(ref, /a=\[first line\] b=\[second; line;\]$/);
  });

  it('interrupt presses Ctrl-C: a waiting program ends', async () => {
    const ref = open(['/bin/sh', '-c', 'echo waiting; sleep 600']);
    await until(ref, /^waiting$/m);
    engine.interrupt(ref);
    expect(await untilEnded(ref)).not.toBe(0);
  });

  it('the exit status is reported every time, also when tmux first missed its child\'s end', async () => {
    // tmux 3.4 on Linux can drop its child's exit signal (see TmuxEngine.probe); the engine asks it to look again
    for (let status = 1; status <= 8; status++) {
      const ref = open(['/bin/sh', '-c', `IFS= read -r _; exit ${status}`]);
      await new Promise((ok) => setTimeout(ok, 60));
      engine.keys(ref, ['Enter']);
      expect(await untilEnded(ref), `status ${status}`).toBe(status);
      engine.close(ref);
    }
  });

  it('refuses what a terminal should not be sent blindly: control characters, a key that is not a key, an oversized text', async () => {
    const ref = open(['/bin/sh', '-c', ECHO]);
    await until(ref, /ready>$/);
    expect(() => engine.send(ref, 'a\u001b[2Jb', true)).toThrow(/no control characters/);
    expect(() => engine.send(ref, 'a\rb', true)).toThrow(/no control characters/);
    expect(() => engine.send(ref, 'x'.repeat(SEND_MAX_BYTES + 1), true)).toThrow(/over 16384 bytes/);
    for (const bad of ['Enter;', 'kill-server', '-t', 'C-', '']) expect(() => engine.keys(ref, [bad]), bad).toThrow(/not a key name/);
    // nothing of the refused sends reached the program
    expect(engine.read(ref, 5)).toMatch(/ready>$/);
    expect(engine.probe(ref).exited).toBe(false);
  });

  it('a program that is not there is known before anything starts; started anyway, it ends with 127 and the session is still held', async () => {
    const env = { PATH: process.env.PATH };
    expect(engine.preflight({ program: ['no-such-program-for-this-test'], cwd: os.tmpdir(), env })).toBe("no-such-program-for-this-test is not on this machine's PATH");
    expect(engine.preflight({ program: ['./no-such/program'], cwd: os.tmpdir(), env })).toBe('there is no program at ./no-such/program');
    expect(engine.preflight({ program: ['/bin/sh'], cwd: os.tmpdir(), env })).toBeNull();
    expect(engine.preflight({ program: ['sh'], cwd: os.tmpdir(), env })).toBeNull();
    expect(engine.preflight({ program: ['sh'], cwd: os.tmpdir(), env: { PATH: '' } })).toMatch(/not on this machine's PATH/);
    // a folder is not a program; a relative path is taken from the session's folder
    expect(programFound('/tmp', env)).toBe(false);
    const dir = project();
    fs.writeFileSync(path.join(dir, 'tool'), '#!/bin/sh\necho hi\n', { mode: 0o755 });
    expect(engine.preflight({ program: ['./tool'], cwd: dir, env })).toBeNull();
    expect(engine.preflight({ program: ['./tool'], cwd: os.tmpdir(), env })).not.toBeNull();
    const ref = open(['no-such-program-for-this-test']);
    expect(await untilEnded(ref)).toBe(127);
    expect(engine.probe(ref).held).toBe(true);
  });

  it('close ends the session\'s own server and nothing else; closing twice is safe; a handle that is not a session socket is refused', async () => {
    const a = open(['/bin/sh', '-c', 'echo a; sleep 600']);
    const b = open(['/bin/sh', '-c', 'echo b; sleep 600']);
    await until(a, /^a$/m);
    await until(b, /^b$/m);
    expect(a.socket).not.toBe(b.socket);
    expect(a.socket).toMatch(/^timmy-s-test/);
    // tmux keeps each server's socket file where it keeps its sockets, under the session's own name
    expect(path.basename(a.socket_path!)).toBe(a.socket);
    expect(fs.lstatSync(a.socket_path!).isSocket()).toBe(true);
    engine.close(a);
    expect(engine.probe(a)).toEqual({ held: false, exited: false, exit_status: null });
    expect(engine.probe(b)).toMatchObject({ held: true, exited: false });
    // tmux leaves an ended server's socket file behind; closing a session removes its own and no other
    expect(fs.existsSync(a.socket_path!)).toBe(false);
    expect(fs.lstatSync(b.socket_path!).isSocket()).toBe(true);
    engine.close(a);
    // a handle whose path does not name its own socket removes nothing
    const decoy = path.join(project(), 'timmy-s-notmine0000001');
    fs.writeFileSync(decoy, 'a file, not a socket');
    engine.close({ socket: 'timmy-s-notmine0000001', socket_path: decoy });
    engine.close({ socket: 'timmy-s-notmine0000002', socket_path: decoy });
    expect(fs.readFileSync(decoy, 'utf8')).toBe('a file, not a socket');
    expect(engine.attachCommand(b)).toBe(`tmux -L ${b.socket} attach -t main`);
    // the engine only ever addresses a socket of the timmy-s-<id> shape: never `default`, never a path
    for (const socket of ['default', '', '../x', 'timmy-s-', 'timmy-s-UPPER', '/tmp/tmux-0/default']) {
      expect(() => engine.read({ socket }, 5), socket).toThrow(/not a session socket/);
      expect(engine.probe({ socket }), socket).toEqual({ held: false, exited: false, exit_status: null });
    }
  });
});

describe.skipIf(!hasTmux)('the session service on REAL tmux, end to end', () => {
  const opened: Array<{ root: string; id: string }> = [];
  afterEach(() => { for (const s of opened.splice(0)) closeSession(s.id, s.root, { by: 'person' }); });
  const sealed = () => readChain('runs').filter((r) => r.kind === 'session');
  const events = () => sealed().map((r) => [(r.sources?.[0] as { event: string }).event, r.status]);

  it('open, wait for the prompt, send, wait for the answer, read, end it, show and close: each step real, each act sealed', async () => {
    const root = project();
    const said = openSession({ program: ['/bin/sh', '-c', ECHO] }, root, { by: 'person' });
    expect(said.code).toBe(0);
    const id = String(said.json.id);
    opened.push({ root, id });
    expect(said.json.attach).toBe(`tmux -L ${tmuxSocketOf(id)} attach -t main`);

    expect((await waitSession(id, { match: 'ready>$', timeoutS: 10 }, root, { by: 'person' })).json).toMatchObject({ reason: 'match', state: 'open' });
    expect(sendToSession(id, 'hello from the test', true, root, { by: 'person' }).code).toBe(0);
    expect((await waitSession(id, { match: 'got:\\[hello from the test\\]$', timeoutS: 10 }, root, { by: 'person' })).json).toMatchObject({ reason: 'match' });
    expect(String(readSession(id, 5, root, { by: 'person' }).json.screen).split('\n').at(-1)).toBe('got:[hello from the test]');

    expect(keysToSession(id, ['Enter'], root, { by: 'person' }).code).toBe(0);
    expect((await waitSession(id, { exit: true, timeoutS: 10 }, root, { by: 'person' })).json).toMatchObject({ reason: 'exit', exit_status: 7, state: 'ended' });
    const read = readSession(id, 5, root, { by: 'person' });
    expect(read.json).toMatchObject({ state: 'ended', exit_status: 7 });
    expect(String(read.json.screen).split('\n').at(-1)).toBe('got:[hello from the test]');
    expect(showSession(id, root, { by: 'person' }).lines[0]).toMatch(/· ended \(status 7\) · opened .* by a person$/);
    expect(sendToSession(id, 'too late', true, root, { by: 'person' }).code).toBe(1);

    const closed = closeSession(id, root, { by: 'person' });
    expect(closed.json).toMatchObject({ state: 'closed', was: 'ended' });
    expect(engine.probe({ socket: tmuxSocketOf(id) }).held).toBe(false);
    expect(events()).toEqual([['open', 'ok'], ['send', 'ok'], ['keys', 'ok'], ['close', 'ok']]);
    expect(sealed().at(-1)).toMatchObject({ exit_code: 7 });
  });

  it('a route\'s variables are in the real program\'s environment; a quiet wait returns when its screen stops changing', async () => {
    const root = project();
    const said = openSession({ program: ['/bin/sh', '-c', 'echo "base=$OPENAI_BASE_URL model=$OPENAI_MODEL key=$OPENAI_API_KEY id=$TIMMY_SESSION_ID"; sleep 600'], route: 'ollama:hf.co/someone/model-GGUF:Q4_K_M' }, root, { by: 'person', env: { PATH: process.env.PATH } });
    expect(said.code).toBe(0);
    const id = String(said.json.id);
    opened.push({ root, id });
    const quiet = await waitSession(id, { quietMs: 400, timeoutS: 10 }, root, { by: 'person' });
    expect(quiet.json).toMatchObject({ reason: 'quiet', state: 'open' });
    expect(readSession(id, 5, root, { by: 'person' }).json.screen).toBe(`base=http://127.0.0.1:11434/v1 model=hf.co/someone/model-GGUF:Q4_K_M key=local id=${id}`);
    // Ctrl-C through the service ends the sleep; the next look says ended
    expect(interruptSession(id, root, { by: 'person' }).code).toBe(0);
    expect((await waitSession(id, { exit: true, timeoutS: 10 }, root, { by: 'person' })).json).toMatchObject({ reason: 'exit', state: 'ended' });
  });

  it('a program that is not on PATH is not opened: said in words, nothing started, nothing sealed', () => {
    const root = project();
    const said = openSession({ program: ['no-such-program-for-this-test', '--flag'] }, root, { by: 'person', env: { PATH: process.env.PATH } });
    expect(said.code).toBe(1);
    expect(said.lines).toEqual(["not opened: no-such-program-for-this-test is not on this machine's PATH; nothing was started"]);
    expect(sealed()).toEqual([]);
    expect(fs.existsSync(path.join(root, '.timmy', 'sessions'))).toBe(false);
    // a harness named in the table whose program is not installed here is refused the same way
    const rig = openSession({ harness: 'rig' }, root, { by: 'person', env: { PATH: '' } });
    expect(rig.lines).toEqual(["not opened: rig is not on this machine's PATH; nothing was started"]);
  });

  it('a plan says at once when its program is not there, and starts nothing either way', async () => {
    const root = project();
    const plan = async (...argv: string[]) => {
      const p = parseSessionArgs(['plan', ...argv]);
      if ('error' in p) throw new Error(p.error);
      return sessionDo(p, root, { by: 'person', env: { PATH: process.env.PATH } });
    };
    const missing = await plan('--', 'no-such-program-for-this-test');
    expect(missing.code).toBe(0);
    expect(missing.json).toMatchObject({ startable: false, not_startable: "no-such-program-for-this-test is not on this machine's PATH" });
    expect(missing.lines.join('\n')).toContain("note     no-such-program-for-this-test is not on this machine's PATH: opening this plan would be refused");
    const there = await plan('--', '/bin/sh', '-c', 'exit 0');
    expect(there.json).toMatchObject({ startable: true });
    expect(there.json).not.toHaveProperty('not_startable');
    expect(sealed()).toEqual([]);
    expect(fs.existsSync(path.join(root, '.timmy', 'sessions'))).toBe(false);
  });

  it('a refused key or text is said in words and sealed as failed; the program is untouched', async () => {
    const root = project();
    const said = openSession({ program: ['/bin/sh', '-c', ECHO] }, root, { by: 'person' });
    const id = String(said.json.id);
    opened.push({ root, id });
    await waitSession(id, { match: 'ready>$', timeoutS: 10 }, root, { by: 'person' });
    const badKey = keysToSession(id, ['kill-server'], root, { by: 'person' });
    expect(badKey.code).toBe(1);
    expect(badKey.lines[0]).toMatch(/not done: not a key name: "kill-server"/);
    const badText = sendToSession(id, 'a\u001b[2Jb', true, root, { by: 'person' });
    expect(badText.code).toBe(1);
    expect(badText.lines[0]).toMatch(/no control characters except newline and tab/);
    expect(sealed().slice(1).map((r) => [(r.sources?.[0] as { event: string }).event, r.status, r.error_class])).toEqual([['keys', 'failed', 'exec'], ['send', 'failed', 'exec']]);
    expect(showSession(id, root, { by: 'person' }).json.state).toBe('open');
    expect(String(readSession(id, 5, root, { by: 'person' }).json.screen)).toMatch(/ready>$/);
  });
});
