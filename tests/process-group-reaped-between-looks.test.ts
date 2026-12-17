/**
 * pidRuns (src/runtime/process-group.ts) when the process is reaped between its two looks.
 *
 * pidRuns looks twice: the signal check (process.kill(pid, 0), which a zombie passes), then /proc/<pid>/stat (to leave a
 * zombie out). An init reaps an orphan at a moment of its own. When that moment fell between the two looks, the signal
 * check had passed, the read then failed, and pidRuns said "runs" of a process that had just ended and gone. A job's
 * record was so read as live an instant after it had been read as stale, and recovery left an agent run "just ended:
 * /recover again" where it records it as interrupted: once in GitHub's gate (2026-12-17, run 50048386947,
 * tests/recover-agent-record.test.ts, "its process gone"), where that case took 1.86 s, without the 1.5 s recovery waits
 * before it believes a stale record, against 2.3 to 3.2 s in the five runs before it.
 *
 * The moment cannot be met on purpose with a real process, so the system's two answers are stood in for here, for one
 * made-up pid: process.kill and node:fs's readFileSync. Every other call goes through. The real zombie is in
 * tests/jobs.test.ts ("a zombie does not run").
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { pidRuns } from '../src/runtime/process-group.js';

vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>();
  return { ...real, readFileSync: vi.fn(real.readFileSync) };
});

/** A pid above any a kernel gives out (pid_max is at most 4,194,304): no real process is ever asked about. */
const PID = 4_999_999;
const errno = (code: string): NodeJS.ErrnoException => Object.assign(new Error(`${code}: stood in for by this test`), { code });

/** The signal check's answers for PID, in order (the last one repeats): true passes, a string is the error's code. */
function signalCheckSays(...answers: Array<true | string>): { asked: () => number } {
  const real = process.kill.bind(process);
  let n = 0;
  vi.spyOn(process, 'kill').mockImplementation(((pid: number, signal?: string | number) => {
    if (pid !== PID || signal !== 0) return real(pid, signal);
    const a = answers[Math.min(n++, answers.length - 1)];
    if (a === true) return true;
    throw errno(a);
  }) as typeof process.kill);
  return { asked: () => n };
}

/** What reading /proc/PID/stat gives: a line of text, or an error's code. Every other file is read for real. */
async function procStatSays(answer: { text: string } | { code: string }): Promise<void> {
  const real = (await vi.importActual<typeof import('node:fs')>('node:fs')).readFileSync;
  vi.mocked(readFileSync).mockImplementation(((file: unknown, ...rest: unknown[]) => {
    if (file !== `/proc/${PID}/stat`) return (real as (...a: unknown[]) => unknown)(file, ...rest);
    if ('code' in answer) throw errno(answer.code);
    return answer.text;
  }) as typeof readFileSync);
}

afterEach(() => { vi.restoreAllMocks(); });

describe.runIf(process.platform === 'linux')('pidRuns: the process is asked about twice, and may be reaped in between', () => {
  it('reaped between the signal check and the /proc read: it does not run', async () => {
    const signal = signalCheckSays(true, 'ESRCH');
    await procStatSays({ code: 'ENOENT' });
    expect(pidRuns(PID)).toBe(false);
    expect(signal.asked(), 'the signal check is asked again once /proc has no such process').toBe(2);
  });

  it('whatever the read\'s error is (ESRCH here), a process that no longer answers the signal check does not run', async () => {
    signalCheckSays(true, 'ESRCH');
    await procStatSays({ code: 'ESRCH' });
    expect(pidRuns(PID)).toBe(false);
  });

  it('/proc cannot be read, and the process still answers the signal check: it runs, as before', async () => {
    signalCheckSays(true);
    await procStatSays({ code: 'EACCES' });
    expect(pidRuns(PID)).toBe(true);
  });

  it('a process this user may not signal (EPERM) whose /proc entry cannot be read: it runs, as before', async () => {
    signalCheckSays('EPERM');
    await procStatSays({ code: 'EACCES' });
    expect(pidRuns(PID)).toBe(true);
  });

  it('what /proc says still decides when it can be read: a zombie does not run, a sleeping process does', async () => {
    signalCheckSays(true);
    await procStatSays({ text: `${PID} (made up (name) Z) Z 1 ${PID} ${PID} 0 -1 4194560` });
    expect(pidRuns(PID)).toBe(false);
    await procStatSays({ text: `${PID} (made up (name) Z) S 1 ${PID} ${PID} 0 -1 4194560` });
    expect(pidRuns(PID)).toBe(true);
  });

  it('no process has the pid: it does not run, and /proc is not read', async () => {
    signalCheckSays('ESRCH');
    await procStatSays({ code: 'ENOENT' });
    expect(pidRuns(PID)).toBe(false);
    expect(vi.mocked(readFileSync).mock.calls.filter(([f]) => f === `/proc/${PID}/stat`)).toHaveLength(0);
  });
});
