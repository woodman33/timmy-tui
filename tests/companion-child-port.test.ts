/**
 * The companion child at a port chosen beforehand (tests/helpers/companion-child.ts), when that port is taken in between.
 *
 * Found on 2026-12-10 in GitHub's run of the full suite on 5c985aa0: tests/companion-ollama-browser.test.ts asked for a free
 * port, and before its companion child listened there something else did ("the companion child ended (1) … listen
 * EADDRINUSE: address already in use 127.0.0.1:41499"). The suite runs hundreds of servers side by side; three tests start
 * the child this way. Here the race is lost on purpose: the first port handed out is one this test is listening on.
 *
 * Real: the companion child (tests/fixtures/h140-companion-child.mts), its server, the ports. FAKE, labelled: the project
 * (an empty folder) and, in the second case, a child that only ends.
 */
import type { ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { freePort, startCompanionChild } from './helpers/companion-child.js';

describe('a companion child at a port chosen beforehand, when the port is taken before it listens', () => {
  let box = ''; let project = ''; let taken: Server; let takenPort = 0;
  const children: ChildProcess[] = [];
  const env = (port: number): NodeJS.ProcessEnv => ({ HOME: box, PATH: process.env.PATH, TIMMY_HOME: join(box, 'home'), TIMMY_SETTINGS_DIR: join(box, 'settings'), TIMMY_REPO: project, TIMMY_COMPANION_PORT: String(port) });

  beforeAll(async () => {
    box = mkdtempSync(join(tmpdir(), 'companion-child-port-'));
    project = join(box, 'FAKE-project');
    mkdirSync(join(project, '.timmy', 'receipts'), { recursive: true });
    mkdirSync(join(box, 'home'), { recursive: true });
    mkdirSync(join(box, 'settings'), { recursive: true });
    // the port that is "free when asked, taken when used": this test listens on it throughout
    taken = createServer();
    takenPort = await new Promise<number>((resolve, reject) => { taken.once('error', reject); taken.listen(0, '127.0.0.1', () => { const a = taken.address(); resolve(typeof a === 'object' && a ? a.port : 0); }); });
  });
  afterAll(async () => {
    for (const c of children) { try { c.kill('SIGKILL'); } catch { /* ended */ } }
    await new Promise<void>((resolve) => taken.close(() => resolve()));
    if (box) rmSync(box, { recursive: true, force: true });
  });

  it('the child is started again at another port, and answers there; the environment it is given names that port', async () => {
    const handed = [takenPort];
    const c = await startCompanionChild({ cwd: project, env, started: (ch) => children.push(ch), pickPort: async () => handed.shift() ?? freePort() });
    expect(c.tried[0]).toBe(takenPort);
    expect(c.tried).toHaveLength(2);
    expect(c.hello.port).toBe(c.tried[1]);
    expect(c.hello.port).not.toBe(takenPort);
    expect(c.env.TIMMY_COMPANION_PORT).toBe(String(c.hello.port));
    // it answers at that port (any answer of its own: the page without a token is refused or served, not a closed door)
    const r = await fetch(`http://127.0.0.1:${c.hello.port}/`);
    expect(r.status).toBeGreaterThanOrEqual(200);
    expect(r.status).toBeLessThan(500);
    c.child.kill('SIGKILL');
    await c.exited;
  }, 120_000);

  it('a child that ends for another reason is not started again: its last words are the failure', async () => {
    const script = join(box, 'fake-ending-child.mjs');
    writeFileSync(script, 'process.stderr.write("FAKE: ended on purpose\\n"); process.exit(2);\n');
    let asked = 0;
    await expect(startCompanionChild({ cwd: project, env, script, started: (ch) => children.push(ch), pickPort: async () => { asked++; return freePort(); } }))
      .rejects.toThrow(/^the companion child ended \(2\): FAKE: ended on purpose/);
    expect(asked).toBe(1);
  }, 60_000);

  it('every port handed out is taken: after four tries the failure is the child\'s own, naming EADDRINUSE', async () => {
    let asked = 0;
    await expect(startCompanionChild({ cwd: project, env, started: (ch) => children.push(ch), pickPort: async () => { asked++; return takenPort; } }))
      .rejects.toThrow(/the companion child ended \(1\): [\s\S]*EADDRINUSE/);
    expect(asked).toBe(4);
  }, 180_000);
});
