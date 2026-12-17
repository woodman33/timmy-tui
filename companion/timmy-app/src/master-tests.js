// The TEST node of the Master board (round R24, slice 5a; the operator's order of 2026-12-09 23:01: "Make sure openhands sdk is
// in there too as a test node, then we can run our signature .intent file … to test and predict and log and analyze").
//
// A test is a run of the Control Room's own engine (src/companion/control-runs.ts): `timmy act "/agent …"` on a COPY of the
// project, with OpenHands in its container or Qwen Code, on a model of this machine's Ollama. The page asks for the plan
// (nothing starts), the person approves it on the node (Start), and the node follows the run to its end: its log, what it
// changed on the copy, its receipt. There is no second runner: every fact on the node is an answer of /api/control/*. The
// project itself is not changed by a test, which is what makes a test a test.
//
// What the node never says: that the work is right. A run that "succeeded" is a run whose agent said it completed; whether
// the change is the wanted one is a later, separate fact (DESIGN.md: connectivity, outcome and an independent check are three
// facts), so no state here is green.
//
// Pure: it imports nothing (not tldraw, not React), so Node's tests run it.

export const TEST_SHAPE = 'timmy-test';
export const TEST_SIZE = Object.freeze({ w: 520, h: 480 });
/** The most characters of a note that a test takes as its task (a note holds 2000; the Control Room takes 4000). */
export const TEST_TASK_MAX = 2000;
/** A test's time limit in minutes when the companion names none (src/companion/control-runs.ts: LIMIT_DEFAULT_MIN). */
export const TEST_LIMIT_MIN = 10;

/** A test hand's id in the Branch menu: `test:<the Control Room's harness id>`. */
export const TEST_HAND = 'test:';
export const isTestHand = (id) => typeof id === 'string' && id.startsWith(TEST_HAND) && id.length > TEST_HAND.length;
export const harnessOfHand = (id) => (isTestHand(id) ? id.slice(TEST_HAND.length) : '');

const oneLine = (v, max) => {
  const t = String(v ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, Math.max(0, max - 1))}…` : t;
};

/**
 * The test hands of this Timmy, as GET /api/control/harnesses lists its harnesses: each works on a copy of the project.
 * `found` is what the companion found here (OpenHands: docker on PATH; Qwen Code: qwen on PATH). It is not a promise that a
 * run would start: the plan's own preflight says that (OpenHands' image and Docker's daemon, the model in this machine's
 * Ollama), and the node shows what it answered.
 */
export function testHandsOf(control) {
  const list = control && control.ok && Array.isArray(control.harnesses) ? control.harnesses : [];
  return list.filter((h) => h && typeof h.id === 'string' && h.id).map((h) => {
    const label = String(h.title || h.id);
    return {
      id: `${TEST_HAND}${h.id}`, harness: h.id, label, found: !!h.found, way: 'copy', needs: h.found ? '' : String(h.needs || 'its program is not here'),
      form: `${label}, on a copy of the project`,
      about: h.found
        ? `A test: ${label} works on a copy of the project, on a model of this computer. The project is not changed. Its plan waits on the node until you start it.`
        : `Needs setup: ${String(h.needs || 'its program is not here')}.`,
    };
  });
}

/** The model a test starts with: the one chosen before when this machine's Ollama still lists it, else the first listed. */
export function testModel(models, remembered = '') {
  const list = (Array.isArray(models) ? models : []).filter((m) => typeof m === 'string' && m);
  if (remembered && list.includes(remembered)) return remembered;
  return list[0] || '';
}

/**
 * Why no test can be planned while the person has not said that Timmy may look for models on this computer (the app asks
 * once, on the Models page; the answer is kept in this browser). A test runs on a local model, so the Control Room's list
 * of them is needed, and it is never read without that answer.
 */
export function permissionWords(permission) {
  return permission === 'declined'
    ? 'You answered that Timmy may not look for models on this computer, and a test runs on a local model, so none can be planned. The Models page changes the answer.'
    : 'Timmy has not asked yet whether it may look for models on this computer, and a test runs on a local model. Answer on the Models page; then tests are listed here.';
}

/** What the Branch menu and the node say when no model can be offered (the Ollama's own answer when it gave one). */
export function modelsWords(control) {
  if (!control) return 'reading this computer’s models…';
  if (!control.ok) return oneLine(control.error || 'The companion did not answer the Control Room’s harnesses.', 200);
  const n = Array.isArray(control.models) ? control.models.length : 0;
  if (n) return `${n} local ${n === 1 ? 'model' : 'models'} on this computer’s Ollama`;
  return oneLine(control.modelsError || 'this computer’s Ollama lists no local model', 200);
}

/**
 * The request the companion takes for a test's plan (POST /api/control/propose): the note as the task, the harness, a model
 * this machine's Ollama lists, a time limit. Answers { req } or { error }. Nothing is started by a plan.
 */
export function testRequest(hand, text, model, limit = TEST_LIMIT_MIN) {
  const harness = hand && (hand.harness || harnessOfHand(hand.id));
  if (!harness) return { error: 'No test hand was chosen.' };
  const task = String(text ?? '').replace(/\r\n?/g, '\n').trim().slice(0, TEST_TASK_MAX);
  if (!task) return { error: 'Write the note first: a test is given what the note says.' };
  if (!model) return { error: `Not tested with ${hand.label || harness}: no local model to run it on. A test runs on a model of this computer’s Ollama, never a paid one.` };
  const minutes = Number.isInteger(limit) && limit >= 1 && limit <= 60 ? limit : TEST_LIMIT_MIN;
  return { req: { harness, task, model, limit: minutes } };
}

// ── a test's state, as its node says it ────────────────────────────────────────────────────────────────────────────────

/** The states of a run, as the Control Room's record keeps them (ControlState). */
export const RUN_STATES = Object.freeze(['running', 'stopping', 'succeeded', 'failed', 'stopped', 'refused', 'interrupted']);
/** The states of the node before a run exists, and when its run cannot be read. */
export const NODE_STATES = Object.freeze(['draft', 'blocked', 'proposed', 'expired', 'reading', 'gone']);
/** A run that is over (nothing more will be written by it). */
export const testEnded = (state) => ['succeeded', 'failed', 'stopped', 'refused', 'interrupted'].includes(state);
export const testLive = (state) => state === 'running' || state === 'stopping';

/**
 * The node's state. `run`: the run's id ('' before Start); `view`: the last answer of GET /api/control/runs/<id> for it
 * (null until read; { gone: true } when the companion has no such run); `proposal`: the plan that waits (with expires_at);
 * `refusal`: why the last plan was not made; `now`: the time in ms.
 */
export function testStateOf({ run = '', view = null, proposal = null, refusal = '', now = Date.now() } = {}) {
  if (run) {
    if (view && view.gone) return 'gone';
    if (!view || !view.state) return 'reading';
    return RUN_STATES.includes(view.state) ? view.state : 'reading';
  }
  if (proposal && proposal.id) {
    const until = Date.parse(proposal.expires_at);
    return Number.isFinite(until) && until <= now ? 'expired' : 'proposed';
  }
  return refusal ? 'blocked' : 'draft';
}

/** The state in words, for the node's head: never a colour alone, and never more than was observed. */
export function testWords(state) {
  switch (state) {
    case 'draft': return 'no plan yet';
    case 'blocked': return 'not planned';
    case 'proposed': return 'waits for you';
    case 'expired': return 'the plan is too old';
    case 'reading': return 'reading…';
    case 'gone': return 'run not found';
    case 'running': return 'running on its copy';
    case 'stopping': return 'stopping';
    case 'succeeded': return 'ended: it says it completed';
    case 'failed': return 'ended: failed';
    case 'stopped': return 'stopped';
    case 'refused': return 'refused: nothing ran';
    case 'interrupted': return 'interrupted';
    default: return 'unknown';
  }
}

/** The dot beside the words: live while it runs, failed after a failure; otherwise plain (no state here is "verified"). */
export const testDot = (state) => (testLive(state) ? 'live' : state === 'failed' || state === 'interrupted' || state === 'gone' ? 'failed' : state === 'proposed' ? 'wait' : '');

// ── what a test changed, on its copy ───────────────────────────────────────────────────────────────────────────────────

const names = (v) => (Array.isArray(v) ? v : []).map((f) => (typeof f === 'string' ? f : f && typeof f.path === 'string' ? f.path : '')).filter(Boolean);

/**
 * The files a run changed on its copy, as its result lists them: { added, changed, deleted, n, known }. `known` is false
 * when the run left no list (it has not ended, or it ended without its result).
 */
export function filesOf(view) {
  const f = view && view.result && view.result.files;
  if (!f) return { added: [], changed: [], deleted: [], n: 0, known: false };
  const added = names(f.added); const changed = names(f.changed); const deleted = names(f.deleted);
  return { added, changed, deleted, n: added.length + changed.length + deleted.length, known: true };
}

/** One line for what a test changed. It always says "on its copy": the project is not changed by a test. */
export function filesWords(files) {
  if (!files || !files.known) return 'what it changed on its copy is not known (no result was left)';
  if (!files.n) return 'it changed no file on its copy';
  const parts = [];
  if (files.changed.length) parts.push(`${files.changed.length} changed`);
  if (files.added.length) parts.push(`${files.added.length} added`);
  if (files.deleted.length) parts.push(`${files.deleted.length} deleted`);
  return `on its copy: ${parts.join(', ')} (${files.n} ${files.n === 1 ? 'file' : 'files'}); the project is not changed`;
}

/** The files as short rows for the node: [{ mark, path }], at most `max`, then how many more. */
export function fileRows(files, max = 12) {
  if (!files || !files.known) return { rows: [], more: 0 };
  const all = [...files.changed.map((p) => ({ mark: '~', word: 'changed', path: p })), ...files.added.map((p) => ({ mark: '+', word: 'added', path: p })), ...files.deleted.map((p) => ({ mark: '−', word: 'deleted', path: p }))];
  return { rows: all.slice(0, max), more: Math.max(0, all.length - max) };
}

// ── harvest and ask: a test's result in words ───────────────────────────────────────────────────────────────────────────

/**
 * A test's result as a note's text (Harvest): where it is from, how it ended, what it changed on its copy, and the agent's
 * own last words, clearly as the agent's. At most `max` characters. Empty before a run has an end.
 */
export function testHarvestText(view, max = 2000) {
  if (!view || !view.state || !testEnded(view.state)) return '';
  const title = oneLine(view.title || view.harness || 'a test', 40);
  const files = filesOf(view);
  const lines = [`From the test of ${title} on a copy (${testWords(view.state)}):`, `model: ${oneLine(view.model || 'unknown', 80)}`, filesWords(files)];
  const rows = fileRows(files, 20);
  for (const r of rows.rows) lines.push(`${r.mark} ${oneLine(r.path, 160)}`);
  if (rows.more) lines.push(`… and ${rows.more} more`);
  const why = view.result && view.result.why ? view.result.why : view.why;
  if (why && view.state !== 'succeeded') lines.push(`why: ${oneLine(why, 300)}`);
  const said = view.result && typeof view.result.final_message === 'string' ? view.result.final_message.trim() : '';
  let text = lines.join('\n');
  if (said) {
    const head = '\nthe agent’s own last words (not checked):\n';
    const room = max - text.length - head.length;
    if (room > 40) text += head + (said.length > room ? `${said.slice(0, room - 1)}…` : said);
  }
  return text.slice(0, max);
}

/** One line for Ask (the dock puts the picked nodes in the message line). */
export function testAskLine(it) {
  const title = oneLine((it && it.title) || 'a harness', 60);
  const state = it && it.state ? `, ${oneLine(testWords(it.state), 40)}` : '';
  const files = it && it.files ? `; ${oneLine(it.files, 160)}` : '';
  return `a test of ${title} on a copy of the project${it && it.run ? ` (run ${oneLine(it.run, 20)})` : ''}${state}${files}`;
}

/** What a note says of a test it was branched to: "test OpenHands waits for you". */
export const testBranchWord = (title, state) => `test ${oneLine(title || 'a harness', 30)} ${testWords(state)}`;
