import { spawn } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { pidRuns } from '../src/runtime/process-group.js';

/** The signal check alone: a zombie still answers it, a reaped process does not. */
const found = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; } };

// R26: pidRuns said a process "runs" at the instant its parent reaped it (a zombie at the signal check, gone at the /proc
// read). A job record read at that instant was not stale, so recovery left its agent run for a later pass: the one failed
// test of CI run 50048386947, attempt 1 (tests/recover-agent-record.test.ts, "its process gone").
//
// Real processes, no seam: sh starts a sleep and waits for it, so sh reaps the sleep as soon as it is scheduled after the
// kill. Once pidRuns has said "does not run" of the killed sleep (a zombie, or gone), it must never say "runs" again.
// The moment cannot be met on purpose, only by repetition: before the change about half of 150 trials met it. The answers
// a real process cannot give (an unreadable /proc entry, EPERM) are in tests/process-group-reaped-between-looks.test.ts.
//
// Each trial is watched until the sleep has been reaped (the signal check no longer finds it), however long a loaded
// machine takes: a fixed 8 ms window saw only 95 to 115 of 150 processes end under CPU load (the review on #132).
describe.skipIf(process.platform !== 'linux')('a process reaped between the signal check and the /proc read (Linux)', () => {
  it('is never said to run again once it has been said not to: killed, a zombie for a moment, then reaped by its parent', async () => {
    const trials = 150;
    let runsAgain = 0;
    let saidGone = 0;
    for (let t = 0; t < trials; t++) {
      const sh = spawn('sh', ['-c', 'sleep 1000 & echo $!; wait'], { stdio: ['ignore', 'pipe', 'ignore'] });
      const exited = new Promise<void>((resolve) => sh.once('exit', () => resolve()));
      const pid = await new Promise<number>((resolve, reject) => {
        let out = '';
        sh.stdout.on('data', (b: Buffer) => { out += b.toString('utf8'); const m = out.match(/^(\d+)\n/); if (m) resolve(Number(m[1])); });
        sh.once('exit', () => reject(new Error(`no pid: ${out}`)));
      });
      process.kill(pid, 'SIGKILL');
      let gone = false;
      const giveUp = performance.now() + 5000;
      while (performance.now() < giveUp) {
        if (!pidRuns(pid)) gone = true;
        else if (gone) { runsAgain += 1; break; }
        if (gone && !found(pid)) break; // reaped: nothing more can happen to this pid
      }
      if (gone) saidGone += 1;
      await exited;
    }
    expect(saidGone, 'every trial watched its process end').toBe(trials);
    expect(runsAgain).toBe(0);
  }, 120_000);
});
