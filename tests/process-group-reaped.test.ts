import { spawn } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { pidRuns } from '../src/runtime/process-group.js';

// R26: pidRuns said a process "runs" at the instant its parent reaped it (a zombie at the signal check, gone at the /proc
// read). A job record read at that instant was not stale, so recovery left its agent run for a later pass: the one failed
// test of CI run 50048386947, attempt 1 (tests/recover-agent-record.test.ts, "its process gone").
//
// Real processes, no seam: sh starts a sleep and waits for it, so sh reaps the sleep as soon as it is scheduled after the
// kill. Once pidRuns has said "does not run" of the killed sleep (a zombie, or gone), it must never say "runs" again.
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
      const end = performance.now() + 8;
      while (performance.now() < end) {
        if (!pidRuns(pid)) gone = true;
        else if (gone) { runsAgain += 1; break; }
      }
      if (gone) saidGone += 1;
      await exited;
    }
    expect(saidGone).toBeGreaterThan(trials / 2); // the trials did watch the process end
    expect(runsAgain).toBe(0);
  }, 60_000);
});
