/**
 * Round R24, slice 5a: the TEST node of the Master board, as plain functions (companion/timmy-app/src/master-tests.js): the
 * test hands the Control Room offers, the plan's request, the node's state and its words, what a run changed on its copy,
 * and a test's result as a note and as Ask's line. No browser, no tldraw, no companion: the module imports nothing.
 * The Control Room's own numbers (its two harnesses, its task and time limits) are read from the server's code, so the page
 * and the companion cannot drift apart unseen.
 */
import { describe, expect, it } from 'vitest';
import {
  NODE_STATES, RUN_STATES, TEST_HAND, TEST_LIMIT_MIN, TEST_SHAPE, TEST_SIZE, TEST_TASK_MAX, fileRows, filesOf, filesWords, harnessOfHand, isTestHand, modelsWords, permissionWords, testAskLine,
  testBranchWord,
  testDot, testEnded, testHandsOf, testHarvestText, testLive, testModel, testRequest, testStateOf, testWords,
} from '../companion/timmy-app/src/master-tests.js';
import { SHELL_HAND, chosenHands, handsOf } from '../companion/timmy-app/src/master-limbs.js';
import { askText, nameOfItem, selectionLabel, tidyPlan } from '../companion/timmy-app/src/master-dock.js';
import { CONTROL_HARNESSES, LIMIT_DEFAULT_MIN, LIMIT_MAX_MIN, TASK_MAX } from '../src/companion/control-runs.js';

const control = {
  ok: true,
  harnesses: [{ id: 'openhands', title: 'OpenHands', found: true }, { id: 'qwen', title: 'Qwen Code', found: false, needs: 'qwen is not on PATH here (Qwen Code is not installed)' }],
  models: ['qwen3:8b', 'small:1b'], limit: { default: 10, max: 60 },
};
const ended = {
  id: 'c1234abcd', title: 'OpenHands', harness: 'openhands', model: 'qwen3:8b', state: 'succeeded',
  result: { outcome: 'completed', why: 'it said it completed', final_message: 'I added a line.', files: { added: ['new.txt'], changed: ['a.txt', 'b.txt'], deleted: ['old.txt'] } },
};

describe('the test hands: the Control Room’s harnesses, each on a copy of the project', () => {
  it('the page’s numbers are the companion’s own', () => {
    expect(TEST_LIMIT_MIN).toBe(LIMIT_DEFAULT_MIN);
    expect(TEST_TASK_MAX).toBeLessThanOrEqual(TASK_MAX);
    expect([...CONTROL_HARNESSES]).toEqual(['openhands', 'qwen']);
    expect(TEST_SHAPE).toBe('timmy-test');
    expect(TEST_SIZE.w).toBeGreaterThan(300);
  });

  it('one hand per harness, found or with what it needs; a hand’s id says it is a test', () => {
    const hands = testHandsOf(control);
    expect(hands.map((h) => [h.id, h.harness, h.label, h.found, h.way, h.needs])).toEqual([
      ['test:openhands', 'openhands', 'OpenHands', true, 'copy', ''],
      ['test:qwen', 'qwen', 'Qwen Code', false, 'copy', 'qwen is not on PATH here (Qwen Code is not installed)'],
    ]);
    expect(hands[0].about).toMatch(/works on a copy of the project.*The project is not changed.*waits on the node until you start it/);
    expect(hands[1].about).toBe('Needs setup: qwen is not on PATH here (Qwen Code is not installed).');
    expect(TEST_HAND).toBe('test:');
    expect([isTestHand('test:openhands'), isTestHand('test:'), isTestHand('rig'), isTestHand(null)]).toEqual([true, false, false, false]);
    expect([harnessOfHand('test:qwen'), harnessOfHand('rig')]).toEqual(['qwen', '']);
    // an answer that failed, or none yet, offers no hand
    expect(testHandsOf(null)).toEqual([]);
    expect(testHandsOf({ ok: false, error: 'x' })).toEqual([]);
  });

  it('a test hand is never the hand a Branch goes to by itself: a person ticks it', () => {
    const tests = testHandsOf(control);
    // no harness on this computer: the shell, not the test that happens to be found
    expect(chosenHands([...handsOf([]), ...tests], null)).toEqual(['shell']);
    expect(chosenHands([SHELL_HAND, ...tests], null)).toEqual(['shell']);
    // with a harness: the harness, as before
    expect(chosenHands([...handsOf([{ id: 'rig', found: true, task: 'rig -p {task}' }]), ...tests], null)).toEqual(['rig']);
    // once ticked it stays chosen while it is found here; one that is not found is dropped
    expect(chosenHands([...handsOf([]), ...tests], ['test:openhands'])).toEqual(['test:openhands']);
    expect(chosenHands([...handsOf([]), ...tests], ['test:qwen'])).toEqual(['shell']);
  });

  it('the model a test starts with: the one chosen before while it is listed, else the first listed, else none', () => {
    expect(testModel(control.models, 'small:1b')).toBe('small:1b');
    expect(testModel(control.models, 'gone:7b')).toBe('qwen3:8b');
    expect(testModel(control.models)).toBe('qwen3:8b');
    expect(testModel([], 'small:1b')).toBe('');
    expect(testModel(undefined)).toBe('');
    expect(modelsWords(null)).toBe('reading this computer’s models…');
    expect(modelsWords(control)).toBe('2 local models on this computer’s Ollama');
    expect(modelsWords({ ...control, models: ['one:1b'] })).toBe('1 local model on this computer’s Ollama');
    expect(modelsWords({ ...control, models: [], modelsError: 'no Ollama answered at 127.0.0.1:11434 (fetch failed)' })).toBe('no Ollama answered at 127.0.0.1:11434 (fetch failed)');
    expect(modelsWords({ ...control, models: [] })).toBe('this computer’s Ollama lists no local model');
    expect(modelsWords({ ok: false, error: 'The Control Room could not answer' })).toBe('The Control Room could not answer');
  });

  it('without the person’s answer that Timmy may look for models here, the words say so and no hand is offered', () => {
    expect(permissionWords('declined')).toBe('You answered that Timmy may not look for models on this computer, and a test runs on a local model, so none can be planned. The Models page changes the answer.');
    expect(permissionWords('unasked')).toBe('Timmy has not asked yet whether it may look for models on this computer, and a test runs on a local model. Answer on the Models page; then tests are listed here.');
    expect(permissionWords(undefined)).toBe(permissionWords('unasked'));
    // what the page keeps in place of the Control Room's answer (master-store.js readControl): no hand, and its words
    for (const permission of ['declined', 'unasked']) {
      const kept = { ok: false, permission, error: permissionWords(permission) };
      expect(testHandsOf(kept)).toEqual([]);
      // (said whole in the Branch menu: each fits the line the menu gives it)
      expect(permissionWords(permission).length).toBeLessThanOrEqual(200);
      expect(modelsWords(kept)).toBe(permissionWords(permission));
    }
  });

  it('the plan’s request: the note as the task, a local model, a time limit; nothing to ask without them', () => {
    const [oh] = testHandsOf(control);
    expect(testRequest(oh, '  add a line\r\nto a.txt  ', 'qwen3:8b')).toEqual({ req: { harness: 'openhands', task: 'add a line\nto a.txt', model: 'qwen3:8b', limit: 10 } });
    expect(testRequest(oh, 'x', 'qwen3:8b', 25)).toEqual({ req: { harness: 'openhands', task: 'x', model: 'qwen3:8b', limit: 25 } });
    // a limit the Control Room would refuse is its default
    for (const bad of [0, LIMIT_MAX_MIN + 1, 2.5, Number.NaN]) expect(testRequest(oh, 'x', 'm', bad).req!.limit).toBe(TEST_LIMIT_MIN);
    // a long note is cut where a note ends
    expect(testRequest(oh, 'y'.repeat(5000), 'm').req!.task.length).toBe(TEST_TASK_MAX);
    expect(testRequest(oh, '   ', 'm')).toEqual({ error: 'Write the note first: a test is given what the note says.' });
    expect(testRequest(oh, 'x', '').error).toMatch(/^Not tested with OpenHands: no local model to run it on\. A test runs on a model of this computer’s Ollama, never a paid one\.$/);
    expect(testRequest(null, 'x', 'm')).toEqual({ error: 'No test hand was chosen.' });
    // (a node asks again with its harness and its title alone)
    expect(testRequest({ harness: 'qwen', label: 'Qwen Code' }, 'x', 'm').req).toEqual({ harness: 'qwen', task: 'x', model: 'm', limit: 10 });
  });
});

describe('a test’s state, as its node says it', () => {
  it('before a run: no plan, a plan that waits, a plan too old, or why none was made', () => {
    const now = Date.parse('2026-12-10T07:00:00Z');
    const plan = (ms: number) => ({ id: 'p1', expires_at: new Date(now + ms).toISOString() });
    expect(testStateOf({})).toBe('draft');
    expect(testStateOf({ refusal: 'Needs setup: docker is not on PATH here.' })).toBe('blocked');
    expect(testStateOf({ proposal: plan(60_000), now })).toBe('proposed');
    expect(testStateOf({ proposal: plan(0), now })).toBe('expired');
    expect(testStateOf({ proposal: plan(-1), now })).toBe('expired');
    // (a plan with no readable time is shown as waiting: Start then gets the companion's own answer)
    expect(testStateOf({ proposal: { id: 'p1', expires_at: 'not a time' }, now })).toBe('proposed');
    // a plan wins over an older refusal
    expect(testStateOf({ proposal: plan(60_000), refusal: 'old', now })).toBe('proposed');
  });

  it('with a run: the Control Room’s own state, "reading" until it was read, "gone" when the companion has no such run', () => {
    expect(testStateOf({ run: 'c1' })).toBe('reading');
    expect(testStateOf({ run: 'c1', view: { gone: true } })).toBe('gone');
    for (const s of RUN_STATES) expect(testStateOf({ run: 'c1', view: { state: s } })).toBe(s);
    expect(testStateOf({ run: 'c1', view: { state: 'a state of a later Timmy' } })).toBe('reading');
    // a run wins over a plan the node still held
    expect(testStateOf({ run: 'c1', view: { state: 'running' }, proposal: { id: 'p', expires_at: new Date(Date.now() + 9e5).toISOString() } })).toBe('running');
  });

  it('every state has words, and none says the work is right', () => {
    const all = [...NODE_STATES, ...RUN_STATES];
    const words = all.map((s) => testWords(s));
    expect(new Set(words).size).toBe(all.length);
    expect(words.every((w) => w && w !== 'unknown')).toBe(true);
    expect(testWords('succeeded')).toBe('ended: it says it completed');
    expect(testWords('proposed')).toBe('waits for you');
    expect(testWords('something else')).toBe('unknown');
    for (const w of words) expect(w).not.toMatch(/verified|passed|correct|ok\b/i);
    // the dot: live while it runs, amber while it waits for the person, failed after a failure; never "verified"
    expect(all.map((s) => `${s}:${testDot(s)}`)).toEqual([
      'draft:', 'blocked:', 'proposed:wait', 'expired:', 'reading:', 'gone:failed', 'running:live', 'stopping:live', 'succeeded:', 'failed:failed', 'stopped:', 'refused:', 'interrupted:failed',
    ]);
    expect(RUN_STATES.filter(testLive)).toEqual(['running', 'stopping']);
    expect(RUN_STATES.filter(testEnded)).toEqual(['succeeded', 'failed', 'stopped', 'refused', 'interrupted']);
  });
});

describe('what a test changed, on its copy', () => {
  it('the files as the run’s result lists them, by name or as records', () => {
    expect(filesOf(ended)).toEqual({ added: ['new.txt'], changed: ['a.txt', 'b.txt'], deleted: ['old.txt'], n: 4, known: true });
    expect(filesOf({ result: { files: { added: [{ path: 'x' }], changed: [{ path: 'y', sha256: 'aa' }, null, { nope: 1 }], deleted: [] } } })).toMatchObject({ added: ['x'], changed: ['y'], n: 2, known: true });
    // no list is not an empty list
    for (const none of [null, {}, { result: null }, { result: { files: null } }]) expect(filesOf(none)).toMatchObject({ n: 0, known: false });
  });

  it('one line, which always says where: on its copy, and that the project is not changed', () => {
    expect(filesWords(filesOf(ended))).toBe('on its copy: 2 changed, 1 added, 1 deleted (4 files); the project is not changed');
    expect(filesWords(filesOf({ result: { files: { added: [], changed: ['a'], deleted: [] } } }))).toBe('on its copy: 1 changed (1 file); the project is not changed');
    expect(filesWords(filesOf({ result: { files: { added: [], changed: [], deleted: [] } } }))).toBe('it changed no file on its copy');
    expect(filesWords(filesOf(null))).toBe('what it changed on its copy is not known (no result was left)');
  });

  it('rows for the node: changed, added, deleted, at most so many, then how many more', () => {
    expect(fileRows(filesOf(ended))).toEqual({ rows: [{ mark: '~', word: 'changed', path: 'a.txt' }, { mark: '~', word: 'changed', path: 'b.txt' }, { mark: '+', word: 'added', path: 'new.txt' }, { mark: '−', word: 'deleted', path: 'old.txt' }], more: 0 });
    expect(fileRows(filesOf(ended), 3).more).toBe(1);
    expect(fileRows(filesOf(null))).toEqual({ rows: [], more: 0 });
  });
});

describe('a test’s result in words: Harvest, Ask, the note it was branched from', () => {
  it('Harvest: where it is from, how it ended, what it changed on its copy, then the agent’s own words as the agent’s', () => {
    expect(testHarvestText(ended)).toBe([
      'From the test of OpenHands on a copy (ended: it says it completed):', 'model: qwen3:8b', 'on its copy: 2 changed, 1 added, 1 deleted (4 files); the project is not changed',
      '~ a.txt', '~ b.txt', '+ new.txt', '− old.txt', 'the agent’s own last words (not checked):', 'I added a line.',
    ].join('\n'));
    // a failed run says why; a run still running, or never read, has nothing to harvest
    const failed = { ...ended, state: 'failed', why: 'the act ended with code 1', result: { ...ended.result, why: null, final_message: null, files: null } };
    expect(testHarvestText(failed)).toBe('From the test of OpenHands on a copy (ended: failed):\nmodel: qwen3:8b\nwhat it changed on its copy is not known (no result was left)\nwhy: the act ended with code 1');
    for (const none of [null, {}, { state: 'running' }, { state: 'stopping' }]) expect(testHarvestText(none)).toBe('');
  });

  it('a harvest is never longer than a note, however much the agent said', () => {
    const long = { ...ended, result: { ...ended.result, final_message: 'word '.repeat(2000), files: { added: [], changed: Array.from({ length: 60 }, (_, i) => `src/deep/folder/file-number-${i}.ts`), deleted: [] } } };
    const text = testHarvestText(long);
    expect(text.length).toBeLessThanOrEqual(2000);
    expect(text).toMatch(/… and 40 more\nthe agent’s own last words \(not checked\):\nword word/);
    expect(text.endsWith('…')).toBe(true);
    expect(testHarvestText(long, 400).length).toBeLessThanOrEqual(400);
  });

  it('control characters in what a run left never reach a note’s head lines or Ask’s line', () => {
    const odd = { ...ended, title: 'Open\u0007Hands\u202e', model: 'm\u0000odel', result: { ...ended.result, files: { added: [], changed: ['a\u200b.txt'], deleted: [] } } };
    const text = testHarvestText(odd);
    expect(text.split('\n').slice(0, 4).join('\n')).not.toMatch(/[\u0000-\u0009\u000b-\u001f\u200b\u202e]/);
    expect(testAskLine({ title: 'Open\u0007Hands', run: 'c1\u0000', state: 'failed', files: 'x\u202ey' })).not.toMatch(/[\u0000-\u001f\u202e]/);
  });

  it('Ask’s line and the dock’s names for a test', () => {
    const line = testAskLine({ title: 'OpenHands', run: 'c1234abcd', state: 'succeeded', files: filesWords(filesOf(ended)) });
    expect(line).toBe('a test of OpenHands on a copy of the project (run c1234abcd), ended: it says it completed; on its copy: 2 changed, 1 added, 1 deleted (4 files); the project is not changed');
    expect(testAskLine({ title: 'Qwen Code', state: 'proposed' })).toBe('a test of Qwen Code on a copy of the project, waits for you');
    expect(testAskLine(null)).toBe('a test of a harness on a copy of the project');
    // the dock (master-dock.js): the selection's label, a wire's end, and Ask's text take a test
    expect(selectionLabel([{ role: 'test', title: 'OpenHands' }])).toBe('TEST · OpenHands');
    expect(nameOfItem({ role: 'test', title: 'OpenHands' })).toBe('the test of OpenHands');
    expect(askText([{ role: 'test', title: 'OpenHands', line }])).toMatch(/^[\s\S]*- a test of OpenHands on a copy of the project \(run c1234abcd\), ended: it says it completed/);
    expect(askText([{ role: 'test', title: 'OpenHands' }])).toMatch(/- a test of OpenHands on a copy of the project\n/);
    expect(testBranchWord('OpenHands', 'proposed')).toBe('test OpenHands waits for you');
    expect(testBranchWord('', 'stopped')).toBe('test a harness stopped');
  });
});

describe('Tidy: a test stands where a terminal stands, beyond the note it was branched from', () => {
  it('a note’s test is laid out as a note’s terminal is (the board passes a test with a terminal’s role)', () => {
    const agent = { id: 'agent', role: 'agent', x: 0, y: 0, w: 340, h: 500 };
    const note = { id: 'n1', role: 'note', x: 900, y: 40, w: 320, h: 210 };
    const asTerminal = { id: 't1', role: 'session', x: 1500, y: 500, w: 520, h: 440 };
    const limbs = [{ from: 'n1', to: 't1', kind: 'branch' }];
    const moved = new Map(tidyPlan([agent, note, asTerminal], undefined, limbs).map((m: { id: string; x: number; y: number }) => [m.id, m]));
    const at = (n: { id: string; x: number; y: number }) => moved.get(n.id) ?? n;
    const mid = (n: { id: string; x: number; y: number; w: number }) => at(n).x + n.w / 2;
    // the note between the agent and its test, the test at the note's height
    expect(Math.abs(mid(asTerminal) - mid(agent))).toBeGreaterThan(Math.abs(mid(note) - mid(agent)));
    expect(Math.sign(mid(asTerminal) - mid(agent))).toBe(Math.sign(mid(note) - mid(agent)));
    expect(at(asTerminal).y).toBe(at(note).y);
  });
});
