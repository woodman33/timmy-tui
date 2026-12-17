/**
 * Round R4 (task H16): whether a process group still has a process that runs. A stop asks this before it
 * says a group is gone: spawnProcess (./spawn-runtime.ts) once a stop or a time limit has begun, and
 * JobManager (src/jobs) in its own stop sequence. The check moved here from src/jobs so both ask it the
 * same way.
 *
 * process.kill(-pgid, 0) succeeds while the group has any member, a zombie included. On Linux a zombie (an
 * ended process its new parent has not reaped yet; some inits reap orphans only every second or two) runs
 * nothing, so /proc is read to leave zombies out. Elsewhere the signal check is the answer. Windows has no
 * POSIX process groups: the pid alone is asked there.
 */
import { readdirSync, readFileSync } from 'node:fs';

/** The /proc scan runs at most once per SCAN_MS per group; the cheap signal check runs every time. */
const SCAN_MS = 200;
const scans = new Map<number, { at: number; live: boolean }>();

/**
 * Whether any process of the group `pgid` (the pid of the group's leader) still runs. On Linux a zombie
 * does not count: an init that reaps orphans late must not keep a finished group alive.
 */
export function groupLive(pgid: number): boolean {
  if (!Number.isInteger(pgid) || pgid <= 1) return false;
  if (process.platform === 'win32') return pidAlive(pgid);
  let denied = false;
  try { process.kill(-pgid, 0); } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EPERM') return false;
    denied = true; // a member exists that this process may not signal
  }
  if (process.platform !== 'linux') return true;
  const now = performance.now();
  const memo = scans.get(pgid);
  if (memo && now - memo.at < SCAN_MS) return memo.live;
  let names: string[];
  try { names = readdirSync('/proc'); } catch { return true; }
  let live = false;
  let seen = false;
  for (const name of names) {
    if (!/^\d+$/.test(name)) continue;
    let stat: string;
    try { stat = readFileSync(`/proc/${name}/stat`, 'utf8'); } catch { continue; }
    // pid (comm) state ppid pgrp ...: comm may hold spaces and parentheses, so read after the last ')'
    const [state, , pgrp] = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    if (Number(pgrp) !== pgid) continue;
    seen = true;
    if (state !== 'Z' && state !== 'X') { live = true; break; }
  }
  // A member the signal check found but /proc does not show (hidepid hides other users' processes) may run.
  if (!seen && denied) live = true;
  if (scans.size > 256) scans.clear();
  scans.set(pgid, { at: now, live });
  return live;
}

function pidAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * R4 (the lead, ledger row 164): whether the process `pid` runs. process.kill(pid, 0) succeeds for a zombie too, and an
 * init that reaps orphans late (some containers' first process never does) kept a job whose last process had ended
 * "running", so recovery never settled it. On Linux /proc says whether it is a zombie; elsewhere the signal check is the
 * answer, as for groupLive.
 *
 * 2026-12-17: the two looks are not one moment. An init reaps a zombie when it chooses to; when that fell between the
 * signal check (passed: the zombie was still there) and the /proc read (failed: no such process), this said "runs" of a
 * process that had just ended and gone. A job's record was then read as live an instant after it had been read as stale,
 * and recovery left its agent run "just ended: /recover again" where it records it as interrupted (GitHub's gate, run
 * 50048386947; tests/process-group-reaped-between-looks.test.ts). So a read that fails asks the signal check once more:
 * a process that is gone by then does not run. One whose /proc entry cannot be read but which is still there runs, as
 * before (the cautious answer).
 */
export function pidRuns(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 1) return false;
  if (!pidAlive(pid)) return false;
  if (process.platform !== 'linux') return true;
  let stat: string;
  try { stat = readFileSync(`/proc/${pid}/stat`, 'utf8'); } catch { return pidAlive(pid); }
  const state = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[0];
  return state !== 'Z' && state !== 'X';
}
