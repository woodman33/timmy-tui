/**
 * A real browser companion in a process of its own (tests/fixtures/h140-companion-child.mts), at a port chosen before it
 * starts: the frame names the companion's address through TIMMY_COMPANION_PORT, which the child and every CLI run beside it
 * read, so the port has to be known first.
 *
 * A port that was free when it was asked for can be taken before the child listens on it: the full suite runs hundreds of
 * servers side by side, and GitHub's run of 5c985aa0 (2026-12-10) lost that race once ("listen EADDRINUSE: address already
 * in use 127.0.0.1:41499", in tests/companion-ollama-browser.test.ts). So when the child ends naming EADDRINUSE before its
 * first line, another port is asked for and the child is started again, four times at most. A child that ends for any other
 * reason, or says nothing, fails the test as before, with its last words. tests/companion-child-port.test.ts loses the race
 * on purpose.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { join } from 'node:path';

const LOADER = createRequire(import.meta.url).resolve('tsx');
const CHILD = join(import.meta.dirname, '..', 'fixtures', 'h140-companion-child.mts');

/** How many ports are tried before the child's EADDRINUSE is the test's failure. */
const TRIES = 4;

/** A port nothing listens on at the moment it is asked for (it can be taken before it is used: see above). */
export const freePort = (): Promise<number> => new Promise((resolve, reject) => {
  const s = createServer();
  s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const a = s.address(); const p = typeof a === 'object' && a ? a.port : 0; s.close(() => resolve(p)); });
});

/** The child's first line: where it listens, its page's address (with its token: kept in memory, never written out), its pid. */
export interface CompanionHello { port: number; url: string; pid: number }
export interface CompanionChild { child: ChildProcess; hello: CompanionHello; env: NodeJS.ProcessEnv; exited: Promise<void>; tried: number[] }
export interface CompanionChildOptions {
  cwd: string;
  /** The child's environment for a port (TIMMY_COMPANION_PORT with it): asked for each port that is tried. */
  env: (port: number) => NodeJS.ProcessEnv | Promise<NodeJS.ProcessEnv>;
  /** Told each child that is started, so the test can end it. */
  started?: (child: ChildProcess) => void;
  /** Where the port comes from (freePort; a test of this helper gives its own). */
  pickPort?: () => Promise<number>;
  /** The script the child runs (the companion child; a test of this helper gives its own). */
  script?: string;
}

export async function startCompanionChild(o: CompanionChildOptions): Promise<CompanionChild> {
  const tried: number[] = [];
  for (;;) {
    const port = await (o.pickPort ?? freePort)();
    tried.push(port);
    const env = await o.env(port);
    const child = spawn(process.execPath, ['--import', LOADER, o.script ?? CHILD], { cwd: o.cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    if (o.started) o.started(child);
    const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
    let err = '';
    child.stderr!.setEncoding('utf8').on('data', (d: string) => { err += d; });
    const first = await new Promise<{ line: string } | { ended: number | null }>((resolve, reject) => {
      let out = '';
      const timer = setTimeout(() => reject(new Error(`the companion child said nothing in 30 s: ${err.slice(-400)}`)), 30_000);
      child.stdout!.setEncoding('utf8').on('data', (d: string) => { out += d; const i = out.indexOf('\n'); if (i >= 0) { clearTimeout(timer); resolve({ line: out.slice(0, i) }); } });
      // (close, not exit: its last words have all arrived by then)
      child.once('close', (code) => { clearTimeout(timer); resolve({ ended: code }); });
    });
    if ('line' in first) return { child, hello: JSON.parse(first.line) as CompanionHello, env, exited, tried };
    // the port was taken between asking for it and listening on it: another is asked for
    if (/\bEADDRINUSE\b/.test(err) && tried.length < TRIES) continue;
    throw new Error(`the companion child ended (${first.ended}): ${err.slice(-400)}`);
  }
}
