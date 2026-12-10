/**
 * Round R24, slice 5a (the operator's order of 2026-12-09, 23:01: "Make sure openhands sdk is in there too as a test node …"),
 * in a real headless Chromium against the real companion: the TEST node of the Master board.
 *
 *   1. the Branch menu lists the Control Room's harnesses as test hands (found here, or what each needs); none is ticked by
 *      itself;
 *   2. Branch to OpenHands makes a TEST node that holds the Control Room's PLAN: nothing is started, no run exists;
 *   3. another model plans again, and still nothing starts;
 *   4. Start is the person's approval of the plan that was shown: the run works on a COPY of the project, the node follows it
 *      to its end (what it changed on the copy, the agent's own words, the receipt), and the project is not changed;
 *   5. Harvest brings the test's result back as a note, joined to the test;
 *   6. a running test is stopped through the run's own stop path;
 *   7. a run gone without its end reads as interrupted (nothing sealed, what it changed not known), and Recover on the node
 *      settles what it left: the Control Room's own Recover, its words and its receipt on the node;
 *   8. opened again, the nodes read their runs from the Control Room again;
 *   9. without the person's answer that Timmy may look for models on this computer, the Control Room's harnesses (and through
 *      them this computer's Ollama) are not asked, and no test is offered;
 *  10. Tidy stands a test beyond its note; nothing was asked of another origin.
 *
 * Real: the companion, its /api/control/* routes and the Control Room's engine (src/companion/control-runs.ts: the proposal,
 * the approval, the copy of the project, the run's record, its settling and its receipt in the project's chain), the app's
 * bundle, tldraw, the board the project saves.
 *
 * FAKE, labelled: `timmy act` (tests/fixtures/fake-act-harness.mjs: NO harness, NO container and NO model runs; it writes
 * what an agent run leaves where the Control Room reads it), `docker` (a script of this test on the PATH that fails if it is
 * ever run: the Control Room only looks for it), OpenHands' preflight (a test seam of the Control Room: no image and no
 * daemon are asked), and the model list (a scripted stand-in for Ollama, tests/fixtures/fake-ollama-chat.ts). OpenHands
 * itself is not installed and not run anywhere in this test.
 */
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Browser, Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../scripts/canvas/build-app.mjs';
import { startCompanionServer, type CompanionServer } from '../src/companion/server.js';
import { appRoot } from '../src/companion/timmy-app.js';
import { projectId } from '../src/project/index.js';
import { startFakeOllama, type FakeOllama } from './fixtures/fake-ollama-chat.js';
import { browserPath, launchBrowser } from './helpers/companion-page-kit.js';

const FAKE_ACT = fileURLToPath(new URL('./fixtures/fake-act-harness.mjs', import.meta.url));
const shots = process.env.TIMMY_MASTER_SHOTS;
const MODEL = 'fake-qwen3:8b';
const OTHER = 'fake-small:1b';
const PREFLIGHT = 'FAKE preflight (no image and no daemon were asked)';

type Box = { x: number; y: number; width: number; height: number };
type Saved = { id: string; type: string; x: number; y: number; props: Record<string, any>; meta?: Record<string, any> };

describe.skipIf(!browserPath)('the Master board: a TEST node (the Control Room’s engine; a FAKE act, a FAKE docker on the PATH, a FAKE model list)', () => {
  const kept = { TIMMY_REPO: process.env.TIMMY_REPO, PATH: process.env.PATH, TIMMY_STORE: process.env.TIMMY_STORE };
  let box = ''; let root = ''; let home = ''; let browser: Browser; let companion: CompanionServer; let ollama: FakeOllama; let origin = ''; let token = ''; let page: Page;
  const problems: string[] = [];
  const outside: string[] = [];
  let harnessReads = 0;
  const TASK = 'add a line to notes.txt';
  const WAIT_TASK = 'WAIT until you are stopped';
  const GONE_TASK = 'VANISH before the end';

  beforeAll(async () => {
    if (!existsSync(join(appRoot(), 'dist', 'app.js'))) await buildApp();
    browser = await launchBrowser();
    box = mkdtempSync(join(tmpdir(), 'r24-test-node-'));
    root = join(box, 'project');
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, 'README.md'), '# a project\n');
    writeFileSync(join(root, 'notes.txt'), 'one\n');
    // the FAKE docker: the Control Room looks for `docker` on the PATH to offer OpenHands; nothing in this test may run it
    const bin = join(box, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'docker'), '#!/bin/sh\necho "FAKE docker (a script of the test): it was run, and nothing in this test may run it" >&2\nexit 1\n');
    chmodSync(join(bin, 'docker'), 0o755);
    process.env.PATH = `${bin}:${process.env.PATH}`;
    ollama = await startFakeOllama({ models: [{ name: MODEL, capabilities: ['completion', 'tools'] }, { name: OTHER, capabilities: ['completion'] }], chat: [] });
    home = process.env.TIMMY_HOME!;
    writeFileSync(join(home, 'setup.json'), JSON.stringify({ version: 1, by: 'test', answers: { chat: 'local', ollama: ollama.host } }));
    writeFileSync(join(home, 'providers.json'), JSON.stringify({ ollama_host: ollama.url }));
    // (the Control Room reads this machine's local models from the agents' own Ollama address: the FAKE one here; an API key
    // in the environment must never reach a run)
    const env = { TIMMY_HOME: home, TIMMY_SETTINGS_DIR: process.env.TIMMY_SETTINGS_DIR, PATH: process.env.PATH, TIMMY_AGENT_BASE_URL: ollama.url, OPENROUTER_API_KEY: 'sk-or-should-not-reach-a-run' };
    process.env.TIMMY_REPO = root;
    delete process.env.TIMMY_STORE;
    companion = await startCompanionServer(0, {
      chatEnv: env, workspace: { env },
      controlRuns: { timmy: [process.execPath, FAKE_ACT], openhandsPreflight: async () => ({ ok: true as const, version: PREFLIGHT }) },
    });
    origin = `http://127.0.0.1:${companion.port}`;
    token = /#t=([0-9a-f]{64})$/.exec(companion.url)![1];

    const context = await browser.newContext({ viewport: { width: 1900, height: 1100 } });
    await context.route('**/*', (route) => { const u = new URL(route.request().url()); if (u.origin === origin) return route.continue(); outside.push(u.href); return route.abort(); });
    await context.addInitScript(() => {
      try { localStorage.setItem('timmy-app:master-split', '24'); localStorage.setItem('timmy-app:local-models', 'granted'); } catch { /* no storage */ }
      document.addEventListener('securitypolicyviolation', (e) => console.error(`CSP ${e.effectiveDirective} ${e.blockedURI}`));
    });
    page = await context.newPage();
    page.on('pageerror', (e) => problems.push(`pageerror ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') problems.push(`console ${m.text()}`); });
    page.on('request', (r) => { if (new URL(r.url()).pathname === '/api/control/harnesses') harnessReads += 1; });
    await page.goto(`${origin}/app?page=master#t=${token}`);
    await page.waitForSelector('.ta-page[data-page="master"] .tx-master-split', { timeout: 60_000 });
    await page.waitForSelector('.tx-master-board .tx-master-agent', { timeout: 60_000 });
    await page.waitForSelector('.tx-master-board .tx-dock', { timeout: 60_000 });
  }, 600_000);
  afterAll(async () => {
    await companion?.shutdown();
    await ollama?.close();
    await browser?.close();
    for (const [k, v] of Object.entries(kept)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    if (box) rmSync(box, { recursive: true, force: true });
  });

  const shot = async (name: string) => { if (shots) { mkdirSync(shots, { recursive: true }); await page.screenshot({ path: join(shots, `${name}.png`) }); } };
  const board = '.tx-master-board';
  const dock = (id: string) => page.locator(`${board} .tx-dock [data-dock="${id}"]`);
  const toolIs = (id: string) => page.waitForFunction(([sel, want]) => document.querySelector(sel)?.getAttribute('data-tool') === want, [board, id] as const, { timeout: 15_000 });
  const boxOf = async (sel: string): Promise<Box> => (await page.locator(sel).first().boundingBox())!;
  const beside = async (dx: number, dy: number) => { const a = await boxOf(`${board} .tx-master-agent`); return { x: a.x + a.width + dx, y: a.y + dy }; };
  const focusBoard = () => page.locator(`${board} .tl-container`).focus();
  const noteIds = () => page.locator(`${board} .tx-master-note`).evaluateAll((els) => els.map((e) => e.getAttribute('data-note') || ''));
  const note = (id: string) => `${board} .tx-master-note[data-note="${id}"]`;
  const testIds = () => page.locator(`${board} .tx-master-test`).evaluateAll((els) => els.map((e) => e.getAttribute('data-test') || ''));
  const test = (id: string) => `${board} .tx-master-test[data-test="${id}"]`;
  const stateIs = (id: string, want: string, timeout = 30_000) => page.waitForFunction(([sel, w]) => document.querySelector(sel)?.getAttribute('data-state') === w, [test(id), want] as const, { timeout });
  const fit = async () => { await dock('fit').click(); await page.waitForTimeout(350); };
  const placeNote = async (at: { x: number; y: number }, text: string): Promise<string> => {
    const before = new Set(await noteIds());
    await focusBoard();
    await page.keyboard.press('n');
    await toolIs('timmy-place');
    await page.mouse.move(at.x, at.y, { steps: 3 });
    await page.mouse.click(at.x, at.y);
    await page.waitForFunction(([sel, n]) => document.querySelectorAll(`${sel} .tx-master-note`).length === n, [board, before.size + 1] as const);
    const id = (await noteIds()).find((x) => !before.has(x))!;
    await page.waitForFunction((sel) => document.activeElement === document.querySelector(`${sel} textarea`), note(id));
    await page.keyboard.insertText(text);
    await page.waitForFunction(([sel, n]) => document.querySelector(sel)?.getAttribute('data-characters') === String(n), [note(id), text.length] as const);
    return id;
  };
  const pick = async (sel: string) => { await page.locator(`${sel} .ta-node-head`).click(); await page.waitForTimeout(120); };
  const api = async (path: string) => (await fetch(`${origin}${path}`, { headers: { Authorization: `Bearer ${token}` } })).json();
  const saved = async (ready: (shapes: Saved[]) => boolean): Promise<Saved[]> => {
    const end = Date.now() + 25_000;
    for (;;) {
      const desk = await api('/api/app/desk?board=master-run');
      const store = desk && desk.snapshot && desk.snapshot.store ? desk.snapshot.store : {};
      const shapes = (Object.values(store) as Array<Saved & { typeName: string }>).filter((r) => r.typeName === 'shape');
      if (ready(shapes) || Date.now() > end) return shapes;
      await new Promise((ok) => setTimeout(ok, 300));
    }
  };
  const limbs = (shapes: Saved[], kind: string) => shapes.filter((x) => x.type === 'arrow' && x.meta && x.meta.edge === 'timmy-master' && x.meta.kind === kind);
  const runDir = (id: string) => join(home, 'control-runs', projectId(root), id);

  let firstNote = ''; let firstTest = ''; let firstRun = ''; let planHash = ''; let waitNote = ''; let waitTest = ''; let waitRun = '';
  let goneNote = ''; let goneTest = ''; let goneRun = '';

  it('the Branch menu lists the Control Room’s harnesses as test hands: OpenHands found here, Qwen Code with what it needs; none ticked by itself', async () => {
    await fit();
    // (a note lands with its middle where the board is clicked: low enough that its head is inside the board)
    firstNote = await placeNote(await beside(160, 230), TASK);
    await pick(note(firstNote));
    await dock('branch').click();
    const menu = page.locator('[role="menu"][aria-label="Fork the picked notes to these hands"]');
    await menu.waitFor();
    const group = menu.locator('[role="group"][aria-label="Test on a copy of the project"]');
    await group.locator('[data-hand="test:openhands"][data-found="yes"]').waitFor({ timeout: 15_000 });
    expect(await group.locator('[data-hand]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-hand')}:${e.getAttribute('data-way')}:${e.getAttribute('data-found')}:${e.getAttribute('aria-checked')}`)))
      .toEqual(['test:openhands:copy:yes:false', 'test:qwen:copy:no:false']);
    expect(await group.locator('[data-hand="test:openhands"] .ta-menu-hint').innerText()).toBe('its plan waits on a TEST node; you start it there. The project is not changed');
    expect(await group.locator('[data-hand="test:qwen"] .ta-menu-hint').innerText()).toMatch(/^needs setup: qwen is not on PATH here/);
    // (this machine's local models, as the Control Room read them from the FAKE Ollama: two)
    await page.waitForFunction(() => document.querySelector('[role="menu"] [data-test-models]')?.getAttribute('data-test-models') === '2', null, { timeout: 15_000 });
    expect((await group.locator('[data-test-models]').innerText()).replace(/\s+/g, ' ')).toMatch(/A test runs on a local model, never a paid one.*2 local models on this computer’s Ollama/);
    // a harness that is not here is not ticked by a click
    await group.locator('[data-hand="test:qwen"]').click({ force: true });
    expect(await group.locator('[data-hand="test:qwen"]').getAttribute('aria-checked')).toBe('false');
    // the hand a Branch goes to before any choice is never a test: here the shell (no harness is on this PATH)
    expect(await menu.locator('[data-hand][aria-checked="true"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-hand')))).not.toContain('test:openhands');
    await shot('50-test-hands');
  }, 120_000);

  it('Branch to OpenHands makes a TEST node that holds the Control Room’s plan: nothing is started', async () => {
    const menu = page.locator('[role="menu"][aria-label="Fork the picked notes to these hands"]');
    for (const id of await menu.locator('[data-hand][aria-checked="true"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-hand')!))) await menu.locator(`[data-hand="${id}"]`).click();
    await menu.locator('[data-hand="test:openhands"]').click();
    expect(await menu.locator('[data-hand][aria-checked="true"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-hand')))).toEqual(['test:openhands']);
    expect((await menu.locator('[data-branch-go]').innerText()).replace(/\s+/g, ' ')).toMatch(/^Plan a test with OpenHands a test with OpenHands: each in a node of its own beside the note/);
    await menu.locator('[data-branch-go]').click();
    await page.waitForFunction((sel) => document.querySelectorAll(`${sel} .tx-master-test`).length === 1, board, { timeout: 30_000 });
    [firstTest] = await testIds();
    await stateIs(firstTest, 'proposed');
    const node = page.locator(test(firstTest));
    expect(await node.locator('.ta-node-kind').innerText()).toBe('TEST');
    expect(await node.locator('.ta-node-title').innerText()).toBe('OpenHands');
    expect(await node.locator('.ta-node-status').innerText()).toBe('waits for you');
    expect(await node.getAttribute('data-run')).toBe('');
    expect(await node.locator('select.tx-master-test-model').inputValue()).toBe(MODEL);
    expect(await node.locator('.tx-master-test-task').innerText()).toMatch(/add a line to notes\.txt/);
    const plan = (await node.locator('.tx-master-test-body').innerText()).replace(/\s+/g, ' ');
    expect(plan).toMatch(/Nothing has started\. This is the plan the Control Room made for it: Start is your approval of this plan\./);
    expect(plan).toMatch(/its copy a copy of project, made when you approve \(without \.git, \.timmy and node_modules\); project itself is not changed/);
    expect(plan).toMatch(/it may nothing that costs money: its model is this machine's/);
    expect(plan).toContain(`checked ready: ${PREFLIGHT}`);
    // nothing was started: the Control Room has no run of this project, and made no copy
    expect((await api('/api/control/runs')).runs).toEqual([]);
    expect(existsSync(join(home, 'control-runs'))).toBe(false);
    expect(readFileSync(join(root, 'notes.txt'), 'utf8')).toBe('one\n');
    // the note says what it grew; the board the project saved holds the node and the brown limb
    await page.waitForFunction((sel) => /^branched: test OpenHands waits for you$/.test(document.querySelector(`${sel} [data-note-state]`)?.textContent || ''), note(firstNote), { timeout: 15_000 });
    const shapes = await saved((all) => all.some((x) => x.type === 'timmy-test' && x.meta?.test?.proposal));
    const made = shapes.find((x) => x.type === 'timmy-test')!;
    expect(made.props).toMatchObject({ harness: 'openhands', run: '', task: TASK, model: MODEL, title: 'OpenHands' });
    expect(made.meta!.test.proposal.plan_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(limbs(shapes, 'branch').map((l) => [l.meta!.from, l.meta!.to])).toEqual([[`shape:${firstNote.replace(/^shape:/, '')}`, made.id]]);
    await shot('51-test-planned');
  }, 120_000);

  it('another model plans again, and still nothing starts', async () => {
    const node = page.locator(test(firstTest));
    const before = (await saved((all) => all.some((x) => x.type === 'timmy-test'))).find((x) => x.type === 'timmy-test')!.meta!.test.proposal.plan_sha256;
    await node.locator('select.tx-master-test-model').selectOption(OTHER);
    const after = await saved((all) => all.some((x) => x.type === 'timmy-test' && x.props.model === OTHER && x.meta?.test?.proposal && x.meta.test.proposal.plan_sha256 !== before));
    const made = after.find((x) => x.type === 'timmy-test')!;
    expect(made.props.model).toBe(OTHER);
    expect(made.meta!.test.proposal.plan_sha256).not.toBe(before);
    // back to the first model: the plan that is approved below is the one for it
    await node.locator('select.tx-master-test-model').selectOption(MODEL);
    const back = await saved((all) => all.some((x) => x.type === 'timmy-test' && x.props.model === MODEL && x.meta?.test?.proposal && x.meta.test.proposal.plan_sha256 !== made.meta!.test.proposal.plan_sha256));
    planHash = back.find((x) => x.type === 'timmy-test')!.meta!.test.proposal.plan_sha256;
    expect(planHash).toMatch(/^[0-9a-f]{64}$/);
    await stateIs(firstTest, 'proposed');
    expect(await node.locator('.tx-master-test-foot .tx-master-foot-note').innerText()).toContain(`plan ${planHash.slice(0, 12)}`);
    expect((await api('/api/control/runs')).runs).toEqual([]);
  }, 120_000);

  it('Start is the approval of the plan that was shown: the run works on a copy, the node follows it to its end, and the project is not changed', async () => {
    const node = page.locator(test(firstTest));
    await node.locator('button[aria-label="Start OpenHands"]').click();
    await stateIs(firstTest, 'succeeded', 40_000);
    firstRun = (await node.getAttribute('data-run'))!;
    expect(firstRun).toMatch(/^c[0-9a-f]{8}$/);
    expect(await node.locator('.ta-node-status').innerText()).toBe('ended: it says it completed');
    expect(await node.getAttribute('data-files')).toBe('2');
    expect((await node.locator('[data-test-files]').innerText()).replace(/\s+/g, ' ')).toBe('on its copy: 1 changed, 1 added (2 files); the project is not changed');
    expect(await node.locator('.tx-master-test-files li').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-file')}:${(e.textContent || '').replace(/\s+/g, ' ').trim()}`))).toEqual(['changed:~ notes.txt', 'added:+ made-by-the-test.txt']);
    expect((await node.locator('.tx-master-test-said').innerText()).replace(/\s+/g, ' ')).toMatch(/the agent’s own last words, not checked FAKE act: I added a line to notes\.txt/);
    // the Control Room's own record: the run approved exactly the plan the node showed, and sealed its receipt in the project
    const run = (await api(`/api/control/runs/${firstRun}`)).run;
    expect(run.state).toBe('succeeded');
    expect(run.harness).toBe('openhands');
    expect(run.model).toBe(MODEL);
    expect(run.approved.plan_sha256).toBe(planHash);
    expect(run.receipt).toMatch(/^[0-9a-f]{8}$/);
    await page.waitForFunction(([sel, r]) => (document.querySelector(`${sel} .tx-master-foot-note`)?.textContent || '').includes(`receipt ${r}`), [test(firstTest), run.receipt] as const, { timeout: 15_000 });
    // the project is not changed; the copy is
    expect(readFileSync(join(root, 'notes.txt'), 'utf8')).toBe('one\n');
    expect(existsSync(join(root, 'made-by-the-test.txt'))).toBe(false);
    const work = join(runDir(firstRun), 'work');
    expect(readFileSync(join(work, 'notes.txt'), 'utf8')).toBe('one\na line the FAKE act added on the copy\n');
    // what reached the (FAKE) act: the note as the task, the model, OpenHands' own line, and no key of Timmy's
    const seen = JSON.parse(readFileSync(join(work, 'fake-act-seen.json'), 'utf8'));
    expect(seen.argv.slice(0, 2)).toEqual(['act', `/agent openhands --local ${TASK}`]);
    expect(seen).toMatchObject({ agent: 'openhands', task: TASK, model: MODEL, keys: [] });
    // the note says how its test ended
    await page.waitForFunction((sel) => /^branched: test OpenHands ended: it says it completed$/.test(document.querySelector(`${sel} [data-note-state]`)?.textContent || ''), note(firstNote), { timeout: 15_000 });
    await shot('52-test-ended');
  }, 120_000);

  it('Harvest brings the test’s result back as a note, joined to the test', async () => {
    const before = new Set(await noteIds());
    await page.locator(`${test(firstTest)} [data-test-act="harvest"]`).click();
    await page.waitForFunction(([sel, n]) => document.querySelectorAll(`${sel} .tx-master-note`).length === n, [board, before.size + 1] as const, { timeout: 20_000 });
    const id = (await noteIds()).find((x) => !before.has(x))!;
    const made = page.locator(note(id));
    expect(await made.locator('.ta-node-kind').innerText()).toBe('HARVEST');
    expect(await made.getAttribute('data-harvest')).toBe(firstRun);
    const text = await made.locator('textarea').inputValue();
    expect(text).toMatch(/^From the test of OpenHands on a copy \(ended: it says it completed\):\nmodel: fake-qwen3:8b\non its copy: 1 changed, 1 added \(2 files\); the project is not changed\n~ notes\.txt\n\+ made-by-the-test\.txt\nthe agent’s own last words \(not checked\):\nFAKE act: I added a line/);
    const shapes = await saved((all) => limbs(all, 'harvest').length === 1);
    expect(limbs(shapes, 'harvest').map((l) => [l.meta!.from, l.meta!.to])).toEqual([[shapes.find((x) => x.type === 'timmy-test')!.id, shapes.find((x) => x.type === 'timmy-note' && x.meta?.harvest)!.id]]);
    expect(shapes.find((x) => x.type === 'timmy-note' && x.meta?.harvest)!.meta!.harvest).toMatchObject({ test: firstRun, name: 'the test of OpenHands' });
  }, 120_000);

  it('a running test is stopped through the run’s own stop path', async () => {
    await fit();
    const a = await boxOf(note(firstNote));
    waitNote = await placeNote({ x: a.x + a.width / 2, y: a.y + a.height + 170 }, WAIT_TASK);
    // the note's own Branch goes to the hands that are ticked: the test with OpenHands
    const button = page.locator(`${note(waitNote)} [data-note-act="branch"]`);
    expect((await button.innerText()).replace(/\s+/g, ' ')).toBe('Branch · test OpenHands');
    const before = new Set(await testIds());
    await button.click();
    await page.waitForFunction(([sel, n]) => document.querySelectorAll(`${sel} .tx-master-test`).length === n, [board, before.size + 1] as const, { timeout: 30_000 });
    waitTest = (await testIds()).find((x) => !before.has(x))!;
    await stateIs(waitTest, 'proposed');
    await fit();
    const node = page.locator(test(waitTest));
    await node.locator('button[aria-label="Start OpenHands"]').click();
    await stateIs(waitTest, 'running', 30_000);
    waitRun = (await node.getAttribute('data-run'))!;
    expect(await node.locator('.ta-node-status').innerText()).toBe('running on its copy');
    await page.waitForFunction((sel) => /FAKE act\): waiting to be stopped/.test(document.querySelector(`${sel} .tx-master-test-log`)?.textContent || ''), test(waitTest), { timeout: 20_000 });
    await shot('53-test-running');
    await node.locator('[data-test-act="stop"]').click();
    await stateIs(waitTest, 'stopped', 40_000);
    expect(await node.locator('.ta-node-status').innerText()).toBe('stopped');
    const run = (await api(`/api/control/runs/${waitRun}`)).run;
    expect(run.state).toBe('stopped');
    expect(run.stop.by).toBeTruthy();
    expect(readFileSync(join(root, 'notes.txt'), 'utf8')).toBe('one\n');
    await shot('54-test-stopped');
  }, 150_000);

  it('a run gone without its end reads as interrupted, and Recover on the node settles what it left', async () => {
    await fit();
    const a = await boxOf(note(waitNote));
    goneNote = await placeNote({ x: a.x + a.width / 2, y: a.y + a.height + 170 }, GONE_TASK);
    const before = new Set(await testIds());
    await page.locator(`${note(goneNote)} [data-note-act="branch"]`).click();
    await page.waitForFunction(([sel, n]) => document.querySelectorAll(`${sel} .tx-master-test`).length === n, [board, before.size + 1] as const, { timeout: 30_000 });
    goneTest = (await testIds()).find((x) => !before.has(x))!;
    await stateIs(goneTest, 'proposed');
    await fit();
    const node = page.locator(test(goneTest));
    const words = (sel: string) => node.locator(sel).evaluate((el) => (el.textContent || '').replace(/\s+/g, ' ').trim());
    await node.locator('button[aria-label="Start OpenHands"]').click();
    // (the FAKE act ends without printing its end: the Control Room does not guess how the run ended)
    await stateIs(goneTest, 'interrupted', 40_000);
    goneRun = (await node.getAttribute('data-run'))!;
    expect(await node.locator('.ta-node-status').innerText()).toBe('interrupted');
    expect(await words('[data-test-files]')).toBe('what it changed on its copy is not known (no result was left)');
    expect(await words('.tx-master-test-why')).toMatch(/timmy act ended \(exit 0\) without printing its end, so how the run ended is not known: Recover settles what it left/);
    expect(await words('.tx-master-foot-note')).toBe(`run ${goneRun} · no receipt yet`);
    // nothing is sealed for a run whose end is not known, until Recover
    expect((await api(`/api/control/runs/${goneRun}`)).run).toMatchObject({ state: 'interrupted', receipt: null });
    await shot('55-test-interrupted');
    await node.locator('[data-test-act="recover"]').click();
    await page.waitForFunction((sel) => /recovered \(timmy act \/recover exited 0\)/.test(document.querySelector(`${sel} .tx-master-test-why`)?.textContent || ''), test(goneTest), { timeout: 30_000 });
    const run = (await api(`/api/control/runs/${goneRun}`)).run;
    // (how it ended was never known: it stays interrupted, now with what Recover said and one receipt, sealed as failed)
    expect(run.state).toBe('interrupted');
    expect(run.why).toBe('recovered (timmy act /recover exited 0): recovered 1 run: interrupted');
    expect(typeof run.receipt).toBe('string');
    expect(await words('.tx-master-foot-note')).toBe(`run ${goneRun} · receipt ${String(run.receipt).slice(0, 12)}`);
    expect(await node.locator('.ta-node-status').innerText()).toBe('interrupted');
    // the FAKE act was asked to recover in the run's copy, and the project is as it was
    expect(readFileSync(join(root, 'notes.txt'), 'utf8')).toBe('one\n');
    await page.waitForFunction((sel) => /^branched: test OpenHands interrupted$/.test(document.querySelector(`${sel} [data-note-state]`)?.textContent || ''), note(goneNote), { timeout: 15_000 });
    await shot('56-test-recovered');
  }, 150_000);

  it('opened again, the nodes read their runs from the Control Room again', async () => {
    await saved((all) => all.filter((x) => x.type === 'timmy-test' && x.props.run).length === 3);
    await page.goto('about:blank');
    await page.goto(`${origin}/app?page=master#t=${token}`);
    await page.waitForSelector('.tx-master-board .tx-dock', { timeout: 60_000 });
    await page.waitForFunction((sel) => document.querySelectorAll(`${sel} .tx-master-test`).length === 3, board, { timeout: 60_000 });
    await stateIs(firstTest, 'succeeded', 40_000);
    await stateIs(waitTest, 'stopped', 40_000);
    // (a recovered run: still interrupted, with what Recover said)
    await stateIs(goneTest, 'interrupted', 40_000);
    await page.waitForFunction((sel) => /recovered \(timmy act \/recover exited 0\)/.test(document.querySelector(`${sel} .tx-master-test-why`)?.textContent || ''), test(goneTest), { timeout: 20_000 });
    expect(await page.locator(test(firstTest)).getAttribute('data-files')).toBe('2');
    expect(await page.locator(test(firstTest)).getAttribute('data-run')).toBe(firstRun);
    await page.waitForFunction((sel) => /^branched: test OpenHands stopped$/.test(document.querySelector(`${sel} [data-note-state]`)?.textContent || ''), note(waitNote), { timeout: 20_000 });
  }, 150_000);

  it('without the person’s answer that Timmy may look for models on this computer, the Control Room is not asked and no test is offered', async () => {
    // (the page above had that answer: it asked the Control Room, which asks this computer's Ollama for its models)
    expect(harnessReads).toBeGreaterThan(0);
    const context = await browser.newContext({ viewport: { width: 1500, height: 950 } });
    await context.route('**/*', (route) => { const u = new URL(route.request().url()); if (u.origin === origin) return route.continue(); outside.push(u.href); return route.abort(); });
    await context.addInitScript(() => { try { localStorage.setItem('timmy-app:master-split', '24'); localStorage.setItem('timmy-app:local-models', 'declined'); } catch { /* no storage */ } });
    const other = await context.newPage();
    const asked: string[] = [];
    other.on('request', (r) => { const path = new URL(r.url()).pathname; if (path.startsWith('/api/control/')) asked.push(path); });
    other.on('pageerror', (e) => problems.push(`pageerror (second page) ${e.message}`));
    try {
      await other.goto(`${origin}/app?page=master#t=${token}`);
      await other.waitForSelector('.tx-master-board .tx-dock', { timeout: 60_000 });
      await other.locator(`${board} .tx-dock [data-dock="branch"]`).click();
      const menu = other.locator('[role="menu"][aria-label="Fork the picked notes to these hands"]');
      await menu.waitFor();
      const group = menu.locator('[role="group"][aria-label="Test on a copy of the project"]');
      await group.locator('[data-test-permission="declined"]').waitFor({ timeout: 15_000 });
      expect(await group.locator('[data-hand]').count()).toBe(0);
      expect((await group.innerText()).replace(/\s+/g, ' ')).toMatch(/No test can be planned from here now You answered that Timmy may not look for models on this computer, and a test runs on a local model, so none can be planned\. The Models page changes the answer\./);
      // the hands that need no model are still there: the shell
      expect(await menu.locator('[role="group"][aria-label="Hands on this computer"] [data-hand="shell"]').count()).toBe(1);
      // the tests of this board are still read (a run's record), but the harnesses and the models were never asked for
      await other.waitForFunction((sel) => document.querySelectorAll(`${sel} .tx-master-test[data-state="succeeded"]`).length === 1, board, { timeout: 30_000 });
      expect(asked.filter((x) => x === '/api/control/harnesses')).toEqual([]);
      expect(asked.some((x) => x === `/api/control/runs/${firstRun}`)).toBe(true);
    } finally { await context.close(); }
  }, 150_000);

  it('Tidy stands a test beyond its note; nothing was asked of another origin, and no error was logged', async () => {
    await dock('tidy').click();
    await page.waitForTimeout(800);
    const agent = await boxOf(`${board} .tx-master-agent`);
    const n1 = await boxOf(note(firstNote)); const t1 = await boxOf(test(firstTest));
    const n2 = await boxOf(note(waitNote)); const t2 = await boxOf(test(waitTest));
    // (a tree grows away from the agent: the notes stand in the column beside it, each test in the next column out, at its
    // note's height, where a terminal the note was branched to would stand)
    const mid = (b: Box) => b.x + b.width / 2;
    const apart = (a: Box, b: Box) => a.x + a.width <= b.x || b.x + b.width <= a.x;
    for (const [n, t] of [[n1, t1], [n2, t2]] as const) {
      expect(apart(n, t)).toBe(true);
      expect(apart(n, agent)).toBe(true);
      expect(Math.abs(mid(t) - mid(agent))).toBeGreaterThan(Math.abs(mid(n) - mid(agent)));
      expect(Math.sign(mid(t) - mid(agent))).toBe(Math.sign(mid(n) - mid(agent)));
    }
    expect(Math.abs(t1.y - n1.y)).toBeLessThan(4);
    expect(Math.abs((t1.x + t1.width) - (t2.x + t2.width))).toBeLessThan(4);
    await shot('55-test-tidied');
    expect(outside).toEqual([]);
    expect(problems.filter((p) => !/favicon/.test(p))).toEqual([]);
  }, 120_000);
});
