#!/usr/bin/env node
// A FAKE `timmy act` for tests/timmy-app-master-test-node-browser.test.ts (round R24, slice 5a). It stands in for the whole
// agent run that `timmy act "/agent <harness> …"` starts for the Control Room (OpenHands in its container, or Qwen Code): NO
// harness, NO container and NO model runs here. It does what act does where the Control Room reads it: progress lines on
// stderr, the end's JSON on stdout, and, in its workspace (the run's COPY of the project), the agent's result.json and its
// final message. Every line it prints says FAKE.
//
// What it does to the copy is decided by the task's own words, so one companion can show two ends:
//   a task that holds WAIT   waits for SIGTERM, then ends stopped (exit 3), as act does when the Control Room stops it
//   a task that holds VANISH is gone without printing its end (exit 0, no result left): the Control Room reads the run as
//                            interrupted, and its Recover runs `act /recover` in the copy
//   any other task           adds one line to notes.txt in the copy (and writes made-by-the-test.txt), then ends, exit 0
// `act /recover` answers, exit 0.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const argv = process.argv.slice(2);
const work = argv[argv.indexOf('--project') + 1];
const line = String(argv[1] ?? '');
const sha = (s) => createHash('sha256').update(s).digest('hex');
const end = (o) => { process.stdout.write(`${JSON.stringify({ schema: 'timmy.act/1', joined: false, parent: null, request: line, project: 'work', records: [], lines: [], ...o })}\n`); };
const say = (words) => process.stderr.write(`  ${words}\n`);

if (line === '/recover') {
  say('recover: 1 run left by a session that ended: settled as interrupted (FAKE act)');
  end({ operation: 'o9e9e9e9e', outcome: 'answered', exit_code: 0, why: 'answered', runs: [], receipts: [], lines: ['recovered 1 run: interrupted'] });
  process.exit(0);
}

const m = /^\/agent\s+(\S+)\s+(?:--local\s+)?([\s\S]*)$/.exec(line);
const agent = m ? m[1] : 'unknown';
const task = m ? m[2] : '';
const run = 'a5a5a5a5a';
mkdirSync(join(work, '.timmy', 'operations'), { recursive: true });
writeFileSync(join(work, '.timmy', 'operations', 'o5a5a5a5a.json'), '{}');
// (what reached it: the test reads this to see that the task and the model came through, and no key did)
writeFileSync(join(work, 'fake-act-seen.json'), JSON.stringify({ argv, agent, task, model: process.env.TIMMY_AGENT_MODEL ?? null, wall: process.env.TIMMY_AGENT_WALL_TIME ?? null, keys: Object.keys(process.env).filter((k) => /(API_KEY|_TOKEN|_SECRET)$/i.test(k)) }));
say(`▶ ${agent} (FAKE act: no harness, no container, no model): started on its copy (job j5a5a5a)`);

if (/\bVANISH\b/.test(task)) {
  // (an act that is gone without its end: no end's JSON on stdout, and no result in the copy)
  say(`▶ ${agent} (FAKE act): gone without its end`);
  process.exit(0);
}

if (/\bWAIT\b/.test(task)) {
  say(`▶ ${agent} (FAKE act): waiting to be stopped`);
  process.on('SIGTERM', () => {
    say('stopping: SIGTERM received (FAKE act)');
    end({ operation: 'o5a5a5a5a', outcome: 'stopped', exit_code: 3, why: 'SIGTERM received', runs: [{ kind: 'agent', id: run }], receipts: [] });
    process.exit(3);
  });
  setInterval(() => {}, 1000);
} else {
  const notes = join(work, 'notes.txt');
  const had = existsSync(notes);
  const before = had ? readFileSync(notes, 'utf8') : '';
  const after = `${before}a line the FAKE act added on the copy\n`;
  writeFileSync(notes, after);
  const made = 'made by the FAKE act, on the copy only\n';
  writeFileSync(join(work, 'made-by-the-test.txt'), made);
  const dir = join(work, '.timmy', 'agents', run);
  mkdirSync(dir, { recursive: true });
  const words = `FAKE act: I added a line to notes.txt and wrote made-by-the-test.txt, on the copy. Task: ${task.slice(0, 80)}`;
  writeFileSync(join(dir, 'final-message.txt'), words);
  const changed = had ? [{ path: 'notes.txt', size: after.length, sha256: sha(after), previous_sha256: sha(before) }] : [];
  const added = [{ path: 'made-by-the-test.txt', size: made.length, sha256: sha(made) }, ...(had ? [] : [{ path: 'notes.txt', size: after.length, sha256: sha(after) }])];
  writeFileSync(join(dir, 'result.json'), JSON.stringify({
    agent_run: 1, run, agent, agent_version: `${agent} FAKE`, model: process.env.TIMMY_AGENT_MODEL, endpoint: 'local', where: '127.0.0.1 (FAKE)',
    task: line, job: 'j5a5a5a', operation: 'o5a5a5a5a', started_at: new Date().toISOString(), ended_at: new Date().toISOString(), exit_code: 0, outcome: 'completed', why: 'it said it completed (FAKE act)',
    files: { added, changed, deleted: [], truncated: false },
    final_message: { file: `.timmy/agents/${run}/final-message.txt`, chars: words.length, truncated: false }, receipt: 'fa4efa4e',
  }));
  say(`▶ ${agent} (FAKE act): editing notes.txt on the copy`);
  say(`✓ ${agent} (FAKE act): completed`);
  end({ operation: 'o5a5a5a5a', outcome: 'succeeded', exit_code: 0, why: 'the agent run completed', runs: [{ kind: 'agent', id: run }], receipts: [{ id: 'fa4efa4e', kind: 'run', status: 'ok' }] });
  process.exit(0);
}
