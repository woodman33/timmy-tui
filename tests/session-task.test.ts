/**
 * Round R24, slice 4: a session given ONE task (a note's Branch on the Master board; `timmy session open --task`).
 *
 * The harness table says how each program takes one task (`rig -p {task}`, `pydantic-deep run {task}`, the lane table's own
 * one-task forms); the plan, the record and the receipts hold that form with its `{task}` word in place and the task's size
 * and hash, and the text itself goes to the program and is kept nowhere.
 *
 * Real: the session service, tmux (skipped, by name, on a machine with none), /bin/sh, the receipts. No harness and no
 * model runs: the program here is /bin/sh.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TASK_MAX } from '../src/session/contract.js';
import { TASK_WORD, harnessProfile, harnessProfiles, laneTaskArgv } from '../src/session/harnesses.js';
import { closeSession, makePlan, openSession, planLines, readSession, showSession, waitSession } from '../src/session/service.js';

const hasTmux = spawnSync('tmux', ['-V'], { encoding: 'utf8' }).status === 0;

describe('the harness table’s one-task forms', () => {
  it('rig and Pydantic AI’s deep agent each have one, with the task as one word', () => {
    expect(harnessProfile('rig')!.task).toEqual(['rig', '-p', TASK_WORD]);
    const deep = harnessProfile('pydantic-deep')!;
    expect([deep.program, deep.task, deep.evidence]).toEqual([['pydantic-deep', 'tui'], ['pydantic-deep', 'run', TASK_WORD], 'repository']);
    expect(deep.about).toMatch(/pydantic-deep package 0\.4\.2, MIT/);
  });

  it('the lane table’s agents keep the one-task form that table records, as an argv', () => {
    const forms = Object.fromEntries(harnessProfiles().filter((h) => h.task).map((h) => [h.id, h.task!.join(' ')]));
    expect(forms).toMatchObject({
      opencode: 'opencode run {task}', hermes: 'hermes -z {task}', pi: 'pi -p {task}', jcode: 'jcode run {task}', aichat: 'aichat {task}',
      deepagents: 'deepagents-code {task}', rig: 'rig -p {task}', 'pydantic-deep': 'pydantic-deep run {task}',
    });
    // every form holds the task word exactly once, and never as the program
    for (const h of harnessProfiles().filter((x) => x.task)) {
      expect(h.task!.filter((w) => w === TASK_WORD).length, h.id).toBe(1);
      expect(h.task![0], h.id).not.toBe(TASK_WORD);
    }
  });

  it('a template that is a shell script, a pipe or another program is not an argv: it gives no one-task form', () => {
    expect(laneTaskArgv('pi -p "{task}"', 'pi')).toEqual(['pi', '-p', TASK_WORD]);
    expect(laneTaskArgv('printf x; cd "$HOME" && openhands "{task}"', 'openhands')).toBeUndefined();
    expect(laneTaskArgv('curl -s https://example.test/{task}', 'curl')).toBeUndefined();
    expect(laneTaskArgv('other -p "{task}"', 'pi')).toBeUndefined();
    expect(laneTaskArgv(undefined, 'pi')).toBeUndefined();
    // minds has no template, openhands' is a script: both are opened and typed into
    expect(harnessProfile('minds')!.task).toBeUndefined();
    expect(harnessProfile('openhands')!.task).toBeUndefined();
  });
});

describe('a plan with one task', () => {
  let root = '';
  beforeAll(() => { root = mkdtempSync(join(tmpdir(), 'r24-task-plan-')); writeFileSync(join(root, 'README.md'), '# a project\n'); });
  afterAll(() => { if (root) rmSync(root, { recursive: true, force: true }); });

  it('holds the one-task form and the task’s size and hash, never its text; its lines say so', () => {
    const text = 'refactor the parser; keep the tests green';
    const made = makePlan({ harness: 'rig', task: `  ${text}\n` }, root);
    if ('error' in made) throw new Error(made.error);
    expect(made.plan.program).toEqual(['rig', '-p', TASK_WORD]);
    expect(made.plan.task).toEqual({ sha256: expect.stringMatching(/^[0-9a-f]{64}$/), chars: text.length });
    expect(JSON.stringify(made.plan)).not.toContain('refactor');
    expect(planLines(made.plan, made.hash).join('\n')).toMatch(/program {2}rig \(rig -p "\{task\}"\)[\s\S]*task {5}41 characters · sha256 [0-9a-f]{12} \(given where \{task\} stands; the text is not kept\)/);
    // a different task is a different plan; no task is the harness's own opening form, as before
    const other = makePlan({ harness: 'rig', task: 'another task' }, root);
    expect('error' in other ? '' : other.hash).not.toBe(made.hash);
    const plain = makePlan({ harness: 'rig' }, root);
    expect('error' in plain ? null : [plain.plan.program, plain.plan.task]).toEqual([['rig'], undefined]);
  });

  it('a program given after -- takes a task where it holds {task} once', () => {
    const made = makePlan({ program: ['/bin/sh', '-c', TASK_WORD], task: 'echo hi' }, root);
    expect('error' in made ? made.error : made.plan.program).toEqual(['/bin/sh', '-c', TASK_WORD]);
    expect(makePlan({ program: ['/bin/sh'], task: 'echo hi' }, root)).toEqual({ error: expect.stringMatching(/holds the word \{task\} once/) });
    expect(makePlan({ program: ['/bin/sh', TASK_WORD, TASK_WORD], task: 'echo hi' }, root)).toEqual({ error: expect.stringMatching(/holds the word \{task\} once/) });
    expect(makePlan({ program: [TASK_WORD], task: 'echo hi' }, root)).toEqual({ error: expect.stringMatching(/first word names what is started/) });
  });

  it('refuses a task that is empty or too long, a harness with no one-task form, and a task from an agent', () => {
    expect(makePlan({ harness: 'rig', task: '   ' }, root)).toEqual({ error: 'the task is empty: say what the program is to do' });
    expect(makePlan({ harness: 'rig', task: 'x'.repeat(TASK_MAX + 1) }, root)).toEqual({ error: `a task is at most ${TASK_MAX} characters` });
    expect(makePlan({ harness: 'minds', task: 'do it' }, root)).toEqual({ error: expect.stringMatching(/^minds has no one-task form in Timmy's tables/) });
    expect(makePlan({ harness: 'rig', task: 'do it', maxSends: 5 }, root, { by: 'agent' })).toEqual({ error: expect.stringMatching(/^a task is a person's to give/) });
  });

  // (the contract file itself: src/session/session.cue, read by the real cue tool where it is installed; skipped, by name, where not)
  const cue = spawnSync('cue', ['version'], { encoding: 'utf8' }).status === 0;
  it.skipIf(!cue)('REAL cue: the schema accepts a plan with a task as the code makes it, and refuses a task of another shape', () => {
    const CUE_FILE = join(process.cwd(), 'src', 'session', 'session.cue');
    const vet = (name: string, plan: unknown) => { const file = join(root, name); writeFileSync(file, JSON.stringify(plan)); return spawnSync('cue', ['vet', '-d', '#Plan', CUE_FILE, file], { encoding: 'utf8' }); };
    const made = [makePlan({ harness: 'rig', task: 'fix the failing test' }, root), makePlan({ program: ['/bin/sh', '-c', TASK_WORD], task: 'echo hi' }, root)];
    for (const [i, m] of made.entries()) {
      if ('error' in m) throw new Error(m.error);
      const r = vet(`task-plan-${i}.json`, m.plan);
      expect(r.stderr + r.stdout).toBe('');
      expect(r.status).toBe(0);
    }
    const good = (made[0] as { plan: Record<string, unknown> }).plan;
    const sha = (good.task as { sha256: string }).sha256;
    const bad = [
      { ...good, task: { sha256: sha, chars: 0 } }, { ...good, task: { sha256: sha, chars: TASK_MAX + 1 } }, { ...good, task: { sha256: 'not-a-hash', chars: 5 } },
      { ...good, task: { sha256: sha } }, { ...good, task: { sha256: sha, chars: 5, text: 'the task itself' } }, { ...good, task: 'fix the failing test' },
    ];
    for (const [i, b] of bad.entries()) expect(vet(`task-bad-${i}.json`, b).status, JSON.stringify(b.task)).not.toBe(0);
  });
});

describe.skipIf(!hasTmux)('a session opened with one task (real tmux, /bin/sh)', () => {
  let box = ''; let root = ''; let store = '';
  const opened: string[] = [];
  beforeAll(() => {
    box = mkdtempSync(join(tmpdir(), 'r24-task-'));
    root = join(box, 'project');
    store = join(box, 'store');
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, 'README.md'), '# a project\n');
  });
  afterAll(() => {
    for (const id of opened) { try { closeSession(id, root, { by: 'person', storeDir: store }); } catch { /* gone */ } }
    if (box) rmSync(box, { recursive: true, force: true });
  });

  it('runs the task in the program, shows what it printed, and keeps the text in no record and no receipt', async () => {
    const task = 'echo one-task-$((6*7)); echo "second line; with a semicolon"';
    const r = openSession({ program: ['/bin/sh', '-c', TASK_WORD], task }, root, { by: 'person', storeDir: store });
    expect(r.code, r.lines.join('\n')).toBe(0);
    const id = String(r.json.id);
    opened.push(id);
    const ended = await waitSession(id, { exit: true, timeoutS: 20 }, root, { by: 'person', storeDir: store });
    expect(ended.code, ended.lines.join('\n')).toBe(0);
    const screen = String(readSession(id, 60, root, { by: 'person', storeDir: store }).json.screen ?? '');
    expect(screen).toMatch(/one-task-42\nsecond line; with a semicolon/);
    const shown = showSession(id, root, { by: 'person', storeDir: store }).json as { state?: string; plan?: { program: string[]; task?: { chars: number } } };
    expect([shown.state, shown.plan!.program, shown.plan!.task!.chars]).toEqual(['ended', ['/bin/sh', '-c', TASK_WORD], task.length]);
    // no file Timmy wrote holds the text: the record and the receipts hold its hash
    const texts: string[] = [];
    const walk = (d: string) => { for (const n of readdirSync(d)) { const f = join(d, n); if (statSync(f).isDirectory()) walk(f); else texts.push(readFileSync(f, 'utf8')); } };
    walk(join(root, '.timmy'));
    walk(store);
    expect(texts.length).toBeGreaterThan(1);
    expect(texts.some((t) => t.includes('one-task-$((') || t.includes('second line; with'))).toBe(false);
    expect(texts.filter((t) => /"task_sha256":"[0-9a-f]{64}"/.test(t) && /"task_chars":\d+/.test(t)).length).toBeGreaterThan(0);
  });

  it('a task of several lines, with quotes, reaches the program as it was written', async () => {
    const task = 'printf \'%s\\n\' "a \'quoted\' word"\necho "line two"';
    const r = openSession({ program: ['/bin/sh', '-c', TASK_WORD], task }, root, { by: 'person', storeDir: store });
    expect(r.code, r.lines.join('\n')).toBe(0);
    const id = String(r.json.id);
    opened.push(id);
    await waitSession(id, { exit: true, timeoutS: 20 }, root, { by: 'person', storeDir: store });
    expect(String(readSession(id, 60, root, { by: 'person', storeDir: store }).json.screen ?? '')).toMatch(/a 'quoted' word\nline two/);
  });
});
