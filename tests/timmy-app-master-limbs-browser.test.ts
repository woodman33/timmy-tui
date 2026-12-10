/**
 * Round R24, slice 4 (the operator's order of 2026-12-09, 20:45: "notes should use rigs or pydantic ais deepagent fork into
 * subagent nodes … a direct order or command sticky can be green and you can add that to the workflow … green add, brown
 * branch … focus on real nodes … wire it all so it all works"), in a real headless Chromium against the real companion:
 * what a note on the Master board grows.
 *
 *   1. the dock is ten tools and two view controls; Branch, Add and Harvest act on what is picked;
 *   2. Branch to the shell: the note's shell block runs as ONE command in a real terminal beside the note (a brown limb);
 *      the text is in no session record and no receipt (its size and hash are);
 *   3. Branch to two hands at once: a harness with a one-task form gets the note as its task and ends; a harness with none
 *      is opened and the note is typed in;
 *   4. Harvest brings a terminal's last screen back as a note, joined to the terminal;
 *   5. Add makes the note an order of the main workflow: it is sent to the agent as a turn (a green limb to the agent);
 *   6. an order added while a turn runs waits on the board, can be taken back, and goes in by itself when that turn ends;
 *   7. Trace lights one lineage and dims the rest (read from the pixels of tldraw's overlay canvas);
 *   8. the line stands still after a turn that was stopped: the waiting order says so and is sent only by a person's Add;
 *   9. the page opened again while an order's turn runs and another waits: the first is said to be unseen, the second is
 *      held and NOT sent, by the page that goes away or by the one that opens next.
 *
 * Real: the companion, its routes, the app's bundle, tldraw's own theme colours and overlay canvas, the session service,
 * tmux (skipped, by name, on a machine with none), /bin/sh, the receipts, the conversation's turns, the board the project
 * saves. FAKE, labelled: the model (a scripted stand-in for Ollama, tests/fixtures/fake-ollama-chat.ts: no model behind it)
 * and the two harnesses. `rig` here is a shell script of this test on the PATH: with `-p <task>` it prints the task and
 * ends, as rig's one-prompt form does; without, it becomes /bin/sh. `qwen` here is a shell script that becomes /bin/sh.
 * No real harness and no real model runs.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser, Page } from 'playwright';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../scripts/canvas/build-app.mjs';
import { startCompanionServer, type CompanionServer } from '../src/companion/server.js';
import { appRoot } from '../src/companion/timmy-app.js';
import { closeSession, listSessions } from '../src/session/service.js';
import { startFakeOllama, textChunks, type FakeOllama } from './fixtures/fake-ollama-chat.js';
import { browserPath, launchBrowser } from './helpers/companion-page-kit.js';

const hasTmux = spawnSync('tmux', ['-V'], { encoding: 'utf8' }).status === 0;
const shots = process.env.TIMMY_MASTER_SHOTS;
const MODEL = 'fake-qwen3:8b';

type Box = { x: number; y: number; width: number; height: number };
type Saved = { id: string; type: string; x: number; y: number; props: Record<string, any>; meta?: Record<string, any> };

/** Every file under a folder, as text (the project's own store: session records, receipts, the log). */
function textsUnder(dir: string): Array<{ file: string; text: string }> {
  const out: Array<{ file: string; text: string }> = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const f = join(d, name);
      const st = statSync(f);
      if (st.isDirectory()) walk(f);
      else if (st.isFile() && st.size < 4_000_000) out.push({ file: f, text: readFileSync(f, 'utf8') });
    }
  };
  if (existsSync(dir)) walk(dir);
  return out;
}

describe.skipIf(!browserPath || !hasTmux)('the Master board: what a note grows (a FAKE model, two FAKE harness programs, real tmux and /bin/sh)', () => {
  const kept = { TIMMY_REPO: process.env.TIMMY_REPO, PATH: process.env.PATH, TIMMY_STORE: process.env.TIMMY_STORE };
  let box = ''; let root = ''; let browser: Browser; let companion: CompanionServer; let ollama: FakeOllama; let origin = ''; let token = ''; let page: Page;
  const problems: string[] = [];
  const outside: string[] = [];
  const SHELL_NOTE = 'run this beside the workflow\n```sh\necho branch-$((6*7)); echo SIDE-WORK-DONE\n```';
  const SHELL_CODE = 'echo branch-$((6*7)); echo SIDE-WORK-DONE';
  const HANDS_NOTE = 'echo typed-in-$((40+2))';

  beforeAll(async () => {
    if (!existsSync(join(appRoot(), 'dist', 'app.js'))) await buildApp();
    browser = await launchBrowser();
    box = mkdtempSync(join(tmpdir(), 'r24-limbs-'));
    root = join(box, 'project');
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, 'README.md'), '# a project\n');
    // the FAKE harnesses: programs of this test on the PATH, under the harness table's own names
    const bin = join(box, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'rig'), [
      '#!/bin/sh',
      'if [ "$1" = "-p" ]; then',
      '  echo "FAKE rig (a shell script of the test) was given one task:"',
      '  printf \'%s\\n\' "$2"',
      '  echo "RIG-ANSWER-OK"',
      '  exit 0',
      'fi',
      'echo "FAKE rig: a shell script of the test, standing in for the harness"',
      'exec /bin/sh',
      '',
    ].join('\n'));
    writeFileSync(join(bin, 'qwen'), '#!/bin/sh\necho "FAKE qwen: a shell script of the test, standing in for a harness with no one-task form"\nexec /bin/sh\n');
    chmodSync(join(bin, 'rig'), 0o755);
    chmodSync(join(bin, 'qwen'), 0o755);
    process.env.PATH = `${bin}:${process.env.PATH}`;
    ollama = await startFakeOllama({
      models: [{ name: MODEL, capabilities: ['completion', 'tools'] }],
      chat: [
        // an order (test 5), a typed message that takes a while (test 6), then the order that waited behind it
        () => ({ chunks: textChunks(MODEL, ['FAKE answer: ', 'the first order is taken.']) }),
        () => ({ chunks: textChunks(MODEL, ['FAKE answer: ', 'a slow ', 'typed ', 'turn ', 'is over.']), delayMs: 1300 }),
        () => ({ chunks: textChunks(MODEL, ['FAKE answer: ', 'the order that waited is taken.']) }),
        // a typed message that is stopped while an order waits behind it, then that order, sent by a person's Add (test 8)
        () => ({ chunks: textChunks(MODEL, ['FAKE answer: ', 'this ', 'one ', 'is ', 'stopped ', 'half ', 'way.']), delayMs: 1500 }),
        () => ({ chunks: textChunks(MODEL, ['FAKE answer: ', 'sent after a stop.']) }),
        // an order whose turn is still being answered when the page is loaded again (test 9)
        () => ({ chunks: textChunks(MODEL, ['FAKE answer: ', 'this one ', 'outlives ', 'the page.']), delayMs: 900 }),
      ],
    });
    const home = process.env.TIMMY_HOME!;
    writeFileSync(join(home, 'setup.json'), JSON.stringify({ version: 1, by: 'test', answers: { chat: 'local', ollama: ollama.host } }));
    writeFileSync(join(home, 'providers.json'), JSON.stringify({ ollama_host: ollama.url }));
    const env = { TIMMY_HOME: home, TIMMY_SETTINGS_DIR: process.env.TIMMY_SETTINGS_DIR, PATH: process.env.PATH };
    process.env.TIMMY_REPO = root;
    companion = await startCompanionServer(0, { chatEnv: env, workspace: { env } });
    origin = `http://127.0.0.1:${companion.port}`;
    token = /#t=([0-9a-f]{64})$/.exec(companion.url)![1];
    const chosen = await fetch(`${origin}/api/chat/choose`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ source: 'ollama-local', model: MODEL }) });
    expect((await chosen.json()).ok, 'the FAKE model was chosen').toBe(true);

    const context = await browser.newContext({ viewport: { width: 1900, height: 1100 } });
    await context.route('**/*', (route) => { const u = new URL(route.request().url()); if (u.origin === origin) return route.continue(); outside.push(u.href); return route.abort(); });
    await context.addInitScript(() => {
      try { localStorage.setItem('timmy-app:master-split', '24'); localStorage.setItem('timmy-app:local-models', 'granted'); } catch { /* no storage */ }
      document.addEventListener('securitypolicyviolation', (e) => console.error(`CSP ${e.effectiveDirective} ${e.blockedURI}`));
    });
    page = await context.newPage();
    page.on('pageerror', (e) => problems.push(`pageerror ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') problems.push(`console ${m.text()}`); });
    await page.goto(`${origin}/app?page=master#t=${token}`);
    await page.waitForSelector('.ta-page[data-page="master"] .tx-master-split', { timeout: 60_000 });
    await page.waitForSelector('.tx-master-board .tx-master-agent', { timeout: 60_000 });
    await page.waitForSelector('.tx-master-board .tx-dock', { timeout: 60_000 });
  }, 600_000);
  afterAll(async () => {
    try { for (const s of (listSessions(root, { by: 'person' }).json.sessions as Array<{ id: string }> | undefined) ?? []) closeSession(s.id, root, { by: 'person' }); } catch { /* none */ }
    await companion?.shutdown();
    await ollama?.close();
    await browser?.close();
    for (const [k, v] of Object.entries(kept)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    if (box) rmSync(box, { recursive: true, force: true });
  });
  // (as on a person's computer: no TIMMY_STORE, so the session service seals into the project's own store)
  beforeEach(() => { delete process.env.TIMMY_STORE; });

  const shot = async (name: string) => { if (shots) { mkdirSync(shots, { recursive: true }); await page.screenshot({ path: join(shots, `${name}.png`) }); } };
  const board = '.tx-master-board';
  const dock = (id: string) => page.locator(`${board} .tx-dock [data-dock="${id}"]`);
  const toolIs = (id: string) => page.waitForFunction(([sel, want]) => document.querySelector(sel)?.getAttribute('data-tool') === want, [board, id] as const, { timeout: 15_000 });
  const boxOf = async (sel: string): Promise<Box> => (await page.locator(sel).first().boundingBox())!;
  const beside = async (dx: number, dy: number) => { const a = await boxOf(`${board} .tx-master-agent`); return { x: dx >= 0 ? a.x + a.width + dx : a.x + dx, y: a.y + dy }; };
  const focusBoard = () => page.locator(`${board} .tl-container`).focus();
  const noteIds = () => page.locator(`${board} .tx-master-note`).evaluateAll((els) => els.map((e) => e.getAttribute('data-note') || ''));
  const note = (id: string) => `${board} .tx-master-note[data-note="${id}"]`;
  const fit = async () => { await dock('fit').click(); await page.waitForTimeout(350); };
  /** A note placed with N where the board is clicked (or, with Enter, in the middle of the view), with this text; answers its id. */
  const placeNote = async (at: { x: number; y: number } | 'middle', text: string): Promise<string> => {
    const before = new Set(await noteIds());
    await focusBoard();
    await page.keyboard.press('n');
    await toolIs('timmy-place');
    if (at === 'middle') await page.keyboard.press('Enter');
    else { await page.mouse.move(at.x, at.y, { steps: 3 }); await page.mouse.click(at.x, at.y); }
    await page.waitForFunction(([sel, n]) => document.querySelectorAll(`${sel} .tx-master-note`).length === n, [board, before.size + 1] as const);
    const id = (await noteIds()).find((x) => !before.has(x))!;
    await page.waitForFunction((sel) => document.activeElement === document.querySelector(`${sel} textarea`), note(id));
    await page.keyboard.insertText(text);
    await page.waitForFunction(([sel, n]) => document.querySelector(sel)?.getAttribute('data-characters') === String(n), [note(id), text.length] as const);
    return id;
  };
  /** Picks one node of the board by its head (as a person does), and waits until the dock knows. */
  const pick = async (sel: string) => { await page.locator(`${sel} .ta-node-head`).click(); await page.waitForTimeout(120); };
  /** Tidy: the nodes arranged around the agent (no node over another), then all in view. */
  const tidy = async () => { await dock('tidy').click(); await page.waitForTimeout(700); };
  const sessionsOf = () => (listSessions(root, { by: 'person' }).json.sessions as Array<{ id: string; harness?: string | null; state?: string }>);
  const term = (id: string) => `${board} .tx-master-session[data-session="${id}"]`;
  const termHas = (id: string, words: RegExp) => page.waitForFunction(([sel, src]) => new RegExp(src).test(document.querySelector(`${sel} .tx-master-term`)?.textContent || ''), [term(id), words.source] as const, { timeout: 40_000 });
  const answered = (words: RegExp) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector('.tx-master-lines')?.textContent || ''), words.source, { timeout: 60_000 });
  /** The shapes of the board the project SAVED, read until `ready` holds (the page saves a moment after a change). */
  const saved = async (ready: (shapes: Saved[]) => boolean): Promise<Saved[]> => {
    const end = Date.now() + 25_000;
    for (;;) {
      const desk = await (await fetch(`${origin}/api/app/desk?board=master-run`, { headers: { Authorization: `Bearer ${token}` } })).json();
      const store = desk && desk.snapshot && desk.snapshot.store ? desk.snapshot.store : {};
      const shapes = (Object.values(store) as Array<Saved & { typeName: string }>).filter((r) => r.typeName === 'shape');
      if (ready(shapes) || Date.now() > end) return shapes;
      await new Promise((ok) => setTimeout(ok, 300));
    }
  };
  const limbs = (shapes: Saved[], kind: string) => shapes.filter((x) => x.type === 'arrow' && x.meta && x.meta.edge === 'timmy-master' && x.meta.kind === kind);
  /** One pixel of tldraw's overlay canvas at a point of the screen: [r, g, b, a]. */
  const overlayAt = (p: { x: number; y: number }) => page.evaluate(({ sel, p: at }) => {
    const canvas = document.querySelector(`${sel} canvas.tl-canvas-overlays`) as HTMLCanvasElement | null;
    if (!canvas) return [-1, -1, -1, -1];
    const r = canvas.getBoundingClientRect();
    const k = canvas.width / r.width;
    return [...canvas.getContext('2d')!.getImageData(Math.round((at.x - r.left) * k), Math.round((at.y - r.top) * k), 1, 1).data];
  }, { sel: board, p });

  let shellNote = ''; let handsNote = ''; let harvestNote = ''; let waitNote = ''; let otherNote = '';

  it('the dock is ten tools of Timmy’s and two view controls; Branch, Add and Harvest wait for something to be picked', async () => {
    const names = await page.locator(`${board} .tx-dock button[data-dock]`).evaluateAll((els) => els.map((e) => `${e.getAttribute('data-dock')}:${(e.textContent || '').trim()}`));
    expect(names.slice(0, 12)).toEqual(['pick:Pick', 'move:Move', 'node:Node', 'note:Note', 'wire:Wire', 'branch:Branch', 'add:Add', 'harvest:Harvest', 'ask:Ask', 'trace:Trace', 'tidy:Tidy', 'fit:Fit']);
    expect(names[12]).toMatch(/^zoom:\d+%$/);
    expect(names.length).toBe(13);
    // the chat pane is narrow here (the board has most of the page): Send is still inside it, whole, and the route beside
    // it gives way (before slice 4 a long route pushed Send and Stop out of the pane, where nothing could press them)
    const pane = await boxOf('.tx-master-repl');
    const send = await boxOf('.tx-master-composer-row .ta-send');
    expect(send.x).toBeGreaterThanOrEqual(pane.x);
    expect(send.x + send.width).toBeLessThanOrEqual(pane.x + pane.width);
    expect(await page.locator('.tx-master-composer-row .ta-route').getAttribute('title')).toMatch(/fake-qwen3:8b/);
    expect(await page.evaluate(() => document.querySelector('.tx-master-repl')!.scrollLeft)).toBe(0);
    expect(await dock('add').isDisabled()).toBe(true);
    expect(await dock('add').getAttribute('title')).toMatch(/Pick one or more notes first/);
    expect(await dock('harvest').isDisabled()).toBe(true);
    expect(await dock('harvest').getAttribute('title')).toMatch(/Pick one or more terminals or tests first/);
    expect(await dock('trace').isDisabled()).toBe(true);
    // Node holds what Harness and Workflow held: the harnesses on this computer, a program, and the workflow nodes
    await dock('node').click();
    const menu = page.locator('[role="menu"][aria-label="Place a node where you click"]');
    await menu.waitFor();
    expect(await menu.locator('[role="group"][aria-label="Harnesses on this computer"] [data-harness]').evaluateAll((els) => els.map((e) => e.getAttribute('data-harness')))).toEqual(expect.arrayContaining(['qwen', 'rig']));
    expect(await menu.locator('[role="group"][aria-label="Workflow nodes"] [data-op]').count()).toBeGreaterThan(0);
    // the new entry: Pydantic AI's deep agent is in the table, and (not being on this machine) is listed as not here
    const away = menu.locator('[role="group"][aria-label="Not on this computer"] [data-harness-away]');
    expect(await away.isDisabled()).toBe(true);
    expect(await away.innerText()).toMatch(/pydantic-deep/);
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'detached' });
    await shot('30-dock');
  });

  it('Branch to the shell: the note’s shell block runs as one command in a real terminal beside it, and its text is kept nowhere', async () => {
    shellNote = await placeNote(await beside(-330, 110), SHELL_NOTE);
    // the note's own state line and buttons: yours until you Add, Branch or Ask
    expect(await page.locator(`${note(shellNote)} [data-note-state]`).innerText()).toBe('yours: sent only when you Add, Branch or Ask');
    expect(await page.locator(`${note(shellNote)} .ta-node-kind`).innerText()).toBe('NOTE');
    await pick(note(shellNote));
    await dock('branch').click();
    const menu = page.locator('[role="menu"][aria-label="Fork the picked notes to these hands"]');
    await menu.waitFor();
    // the hands on this computer: the two FAKE harnesses (one with a one-task form, one without) and the shell (a machine
    // that has other harnesses of the table on its PATH lists those too)
    expect(await menu.locator('[role="group"][aria-label="Hands on this computer"] [data-hand]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-hand')}:${e.getAttribute('data-way')}`))).toEqual(expect.arrayContaining(['qwen:brief', 'rig:task', 'shell:task']));
    expect(await menu.locator('[data-hand="rig"] .ta-menu-hint').innerText()).toBe('one task, then it ends: rig -p {task}');
    // one hand is chosen from the start (the first with a one-task form); here the shell alone is wanted
    for (const id of await menu.locator('[data-hand][aria-checked="true"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-hand')!))) await menu.locator(`[data-hand="${id}"]`).click();
    await menu.locator('[data-hand="shell"]').click();
    expect(await menu.locator('[data-hand][aria-checked="true"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-hand')))).toEqual(['shell']);
    await shot('31-branch-menu');
    expect((await menu.locator('[data-branch-go]').innerText()).replace(/\s+/g, ' ')).toMatch(/^Branch to shell/);
    await menu.locator('[data-branch-go]').click();
    // a real session: /bin/sh -c <the block>, which printed and ended
    await page.waitForSelector(`${board} .tx-master-session`, { timeout: 30_000 });
    const rows = sessionsOf();
    expect(rows.length).toBe(1);
    await termHas(rows[0].id, /branch-42[\s\S]*SIDE-WORK-DONE/);
    await page.waitForSelector(`${term(rows[0].id)}[data-state="ended"]`, { timeout: 30_000 });
    expect(await page.locator(`${term(rows[0].id)} .tx-master-foot-note`).innerText()).toMatch(new RegExp(`^one task · ${SHELL_CODE.length} characters · opened · receipt [0-9a-f]{8}`));
    // the note says what it grew, and the chat pane says what was done
    await page.waitForFunction((sel) => document.querySelector(sel)?.getAttribute('data-branches') === '1', note(shellNote));
    expect(await page.locator(`${note(shellNote)} [data-note-state]`).innerText()).toMatch(/^branched: .+ ended$/);
    expect(await page.locator('.tx-master-lines').innerText()).toMatch(/Branched the note to the shell: it runs the note’s first shell block as one command \(\/bin\/sh -c\) beside it\./);
    // the board the project saves: a brown limb from the note to the terminal, drawn by hand
    const shapes = await saved((s) => limbs(s, 'branch').length === 1);
    const limb = limbs(shapes, 'branch')[0];
    expect([limb.props.color, limb.props.dash, limb.props.arrowheadEnd]).toEqual(['timmy-bark', 'draw', 'dot']);
    expect(limb.meta!.from).toBe(shellNote);
    expect(shapes.find((x) => x.id === limb.meta!.to)!.type).toBe('timmy-session');
    // the text went to the program and nowhere else: the plan holds the one-task form with {task} in place and the task's
    // size and hash; no file of the project's store holds the command
    const record = JSON.parse(readFileSync(join(root, '.timmy', 'sessions', `${rows[0].id}.json`), 'utf8'));
    expect(record.plan.program).toEqual(['/bin/sh', '-c', '{task}']);
    expect(record.plan.task.chars).toBe(SHELL_CODE.length);
    expect(record.plan.task.sha256).toMatch(/^[0-9a-f]{64}$/);
    const store = textsUnder(join(root, '.timmy'));
    expect(store.length).toBeGreaterThan(1);
    expect(store.filter((f) => f.text.includes('SIDE-WORK-DONE') || f.text.includes('branch-$((')).map((f) => f.file)).toEqual([]);
    expect(store.some((f) => f.text.includes(record.plan.task.sha256))).toBe(true);
    await fit();
    await shot('32-branched-to-the-shell');
  });

  it('Branch to two hands at once: rig (FAKE) takes the note as its one task and ends; qwen (FAKE) is opened and the note typed in', async () => {
    handsNote = await placeNote(await beside(-330, 420), HANDS_NOTE);
    await pick(note(handsNote));
    await dock('branch').click();
    const menu = page.locator('[role="menu"][aria-label="Fork the picked notes to these hands"]');
    await menu.waitFor();
    await menu.locator('[data-hand="shell"]').click();
    await menu.locator('[data-hand="rig"]').click();
    await menu.locator('[data-hand="qwen"]').click();
    expect(await menu.locator('[data-hand][aria-checked="true"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-hand')).sort())).toEqual(['qwen', 'rig']);
    expect((await menu.locator('[data-branch-go]').innerText()).replace(/\s+/g, ' ')).toMatch(/^Branch to 2 hands/);
    await menu.locator('[data-branch-go]').click();
    await page.waitForFunction((sel) => document.querySelectorAll(`${sel} .tx-master-session`).length === 3, board, { timeout: 40_000 });
    const rig = sessionsOf().find((s) => s.harness === 'rig')!;
    const qwen = sessionsOf().find((s) => s.harness === 'qwen')!;
    // rig -p <the note>: the FAKE prints the task it was given, and has ended
    await termHas(rig.id, /FAKE rig \(a shell script of the test\) was given one task:[\s\S]*echo typed-in-\$\(\(40\+2\)\)[\s\S]*RIG-ANSWER-OK/);
    await page.waitForSelector(`${term(rig.id)}[data-state="ended"]`, { timeout: 30_000 });
    // qwen has no one-task form: it was opened, then the note was typed in (the FAKE is a shell, so the note ran)
    await termHas(qwen.id, /FAKE qwen[\s\S]*typed-in-42/);
    expect(await page.locator(term(qwen.id)).getAttribute('data-state')).toBe('open');
    await page.waitForFunction(() => /Typed the note into qwen \(23 characters\)\./.test(document.querySelector('.tx-master-lines')?.textContent || ''), undefined, { timeout: 30_000 });
    // the note's own button now names the hands it would go to, and its state names both branches
    await page.waitForFunction((sel) => document.querySelector(sel)?.getAttribute('data-branches') === '2', note(handsNote));
    expect(await page.locator(`${note(handsNote)} [data-note-act="branch"]`).innerText()).toBe('Branch · 2 hands');
    expect(await page.locator(`${note(handsNote)} [data-note-state]`).innerText()).toMatch(/^branched: .*rig ended.*qwen running|^branched: .*qwen running.*rig ended/);
    // rig's record: its one-task form, never the note
    const record = JSON.parse(readFileSync(join(root, '.timmy', 'sessions', `${rig.id}.json`), 'utf8'));
    expect([record.plan.harness, record.plan.program]).toEqual(['rig', ['rig', '-p', '{task}']]);
    expect(record.plan.task.chars).toBe(HANDS_NOTE.length);
    const shapes = await saved((s) => limbs(s, 'branch').length === 3);
    expect(limbs(shapes, 'branch').filter((l) => l.meta!.from === handsNote).length).toBe(2);
    await fit();
    await shot('33-branched-to-two-hands');
  });

  it('Harvest brings a terminal’s last screen back to the board as a note, joined to the terminal', async () => {
    const rig = sessionsOf().find((s) => s.harness === 'rig')!;
    const before = new Set(await noteIds());
    await pick(term(rig.id));
    expect(await dock('harvest').isDisabled()).toBe(false);
    await dock('harvest').click();
    await page.waitForFunction(([sel, n]) => document.querySelectorAll(`${sel} .tx-master-note`).length === n, [board, before.size + 1] as const, { timeout: 30_000 });
    harvestNote = (await noteIds()).find((x) => !before.has(x))!;
    const text = await page.locator(`${note(harvestNote)} textarea`).inputValue();
    expect(text.split('\n')[0]).toBe('From rig (its last screen):');
    expect(text).toMatch(/was given one task:\necho typed-in-\$\(\(40\+2\)\)\nRIG-ANSWER-OK/);
    expect(await page.locator(`${note(harvestNote)} .ta-node-kind`).innerText()).toBe('HARVEST');
    expect(await page.locator(`${note(harvestNote)} [data-note-state]`).innerText()).toBe('from rig: yours now, sent only when you Add or Ask');
    expect(await page.locator(note(harvestNote)).getAttribute('data-harvest')).toBe(rig.id);
    const shapes = await saved((s) => limbs(s, 'harvest').length === 1);
    const limb = limbs(shapes, 'harvest')[0];
    expect([limb.props.color, limb.props.dash, limb.meta!.to]).toEqual(['timmy-bark', 'dotted', harvestNote]);
    // a harvested note is what a program printed, not the person's words: the shell hand does not run it. (The screen
    // here holds a line a shell would run.) Only the shell is ticked for this, then the two harnesses again.
    const sessionsBefore = sessionsOf().length;
    await pick(note(harvestNote));
    await dock('branch').click();
    const menu = page.locator('[role="menu"][aria-label="Fork the picked notes to these hands"]');
    await menu.waitFor();
    const ticked = await menu.locator('[data-hand][aria-checked="true"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-hand')!));
    expect(ticked.sort()).toEqual(['qwen', 'rig']);
    for (const id of ticked) await menu.locator(`[data-hand="${id}"]`).click();
    await menu.locator('[data-hand="shell"]').click();
    await menu.locator('[data-branch-go]').click();
    await page.waitForFunction(() => /Not run by the shell: this note is a terminal’s screen, not your own words\. Copy what you want run into a note of your own\./.test(document.querySelector('.tx-master-lines')?.textContent || ''), undefined, { timeout: 15_000 });
    await page.waitForTimeout(400);
    expect(sessionsOf().length).toBe(sessionsBefore);
    expect(await page.locator(note(harvestNote)).getAttribute('data-branches')).toBe('0');
    await dock('branch').click();
    await menu.waitFor();
    await menu.locator('[data-hand="shell"]').click();
    for (const id of ticked) await menu.locator(`[data-hand="${id}"]`).click();
    expect((await menu.locator('[data-hand][aria-checked="true"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-hand')!))).sort()).toEqual(['qwen', 'rig']);
    await page.keyboard.press('Escape');
    await fit();
    await shot('34-harvested');
  });

  it('Add makes the note an order of the main workflow: it is sent to the agent as a turn, joined to the agent by a green limb', async () => {
    const before = ollama.chats().length;
    expect(await page.locator('.tx-master-line.is-you').count()).toBe(0);
    await page.locator(`${note(harvestNote)} [data-note-act="add"]`).click();
    await answered(/FAKE answer: the first order is taken\./);
    await page.waitForSelector(`${note(harvestNote)}[data-order="done"]`, { timeout: 30_000 });
    expect(await page.locator(`${note(harvestNote)} .ta-node-kind`).innerText()).toBe('ORDER');
    expect(await page.locator(`${note(harvestNote)} [data-note-state]`).innerText()).toBe('added: its turn was answered');
    expect(await page.locator(`${note(harvestNote)} [data-note-act="add"]`).innerText()).toBe('Add again');
    // the conversation holds it as the person's own message, and the FAKE model was sent it
    expect(await page.locator('.tx-master-lines').innerText()).toMatch(/From rig \(its last screen\):/);
    const sent = ollama.chats().slice(before);
    expect(sent.length).toBe(1);
    const last = sent[0].messages[sent[0].messages.length - 1];
    expect(last.role).toBe('user');
    expect(String(last.content)).toMatch(/^From rig \(its last screen\):[\s\S]*RIG-ANSWER-OK/);
    // the board the project saves: a green limb from the order to the agent, and the order knows its turn
    const shapes = await saved((s) => limbs(s, 'add').length === 1 && !!s.find((x) => x.id === harvestNote)?.meta?.order?.turn);
    const limb = limbs(shapes, 'add')[0];
    expect([limb.props.color, limb.props.dash, limb.props.arrowheadEnd, limb.meta!.from]).toEqual(['timmy-leaf', 'solid', 'arrow', harvestNote]);
    expect(shapes.find((x) => x.id === limb.meta!.to)!.type).toBe('timmy-agent');
    const order = shapes.find((x) => x.id === harvestNote)!.meta!.order;
    expect(order.state).toBe('done');
    expect(typeof order.turn).toBe('string');
    expect(order.turn.length).toBeGreaterThan(4);
    await fit();
    await shot('35-added');
  });

  it('an order added while a turn runs waits on the board, can be taken back, and goes in by itself when that turn ends', async () => {
    waitNote = await placeNote('middle', 'when you are done: list what the branches found');
    await tidy();
    const other = await placeNote('middle', 'an order that is taken back');
    otherNote = other;
    await tidy();
    const before = ollama.chats().length;
    // a typed message that takes a while (the FAKE model writes it slowly)
    await page.locator('.tx-master-input').fill('a typed message');
    await page.locator('.tx-master-input').press('Enter');
    await page.waitForFunction(() => /■ Stop/.test(document.querySelector('.tx-master-repl')?.textContent || ''), undefined, { timeout: 20_000 });
    await page.locator(`${note(waitNote)} [data-note-act="add"]`).click();
    await page.locator(`${note(other)} [data-note-act="add"]`).click();
    await page.waitForSelector(`${note(waitNote)}[data-order="queued"]`);
    await page.waitForSelector(`${note(other)}[data-order="queued"]`);
    expect(await page.locator(`${note(waitNote)} [data-note-state]`).innerText()).toBe('waiting for the turn that runs to end');
    expect(await page.locator(`${note(other)} [data-note-state]`).innerText()).toBe('waiting, 1 ahead of it');
    expect(await page.evaluate((sel) => getComputedStyle(document.querySelector(sel)!).borderTopStyle, note(waitNote))).toBe('dashed');
    await shot('36-orders-waiting');
    // nothing more was sent to the model yet: one turn at a time
    expect(ollama.chats().length).toBe(before + 1);
    // the second is taken back: it is a note again, with no limb to the agent
    await page.locator(`${note(other)} [data-note-act="take-back"]`).click();
    await page.waitForSelector(`${note(other)}[data-order=""]`);
    expect(await page.locator(`${note(other)} .ta-node-kind`).innerText()).toBe('NOTE');
    // the typed turn ends, and the order that waited is sent by itself as the next turn
    await answered(/FAKE answer: a slow typed turn is over\./);
    await answered(/FAKE answer: the order that waited is taken\./);
    await expect.poll(async () => `${await page.locator(note(waitNote)).getAttribute('data-order')} · ${await page.locator(`${note(waitNote)} [data-note-state]`).innerText()}`, { timeout: 30_000 }).toBe('done · added: its turn was answered');
    const sent = ollama.chats().slice(before);
    expect(sent.length).toBe(2);
    expect(String(sent[1].messages[sent[1].messages.length - 1].content)).toBe('when you are done: list what the branches found');
    const shapes = await saved((s) => limbs(s, 'add').length === 2 && s.find((x) => x.id === waitNote)?.meta?.order?.state === 'done');
    expect(limbs(shapes, 'add').map((l) => l.meta!.from).sort()).toEqual([harvestNote, waitNote].sort());
    expect(shapes.find((x) => x.id === other)!.meta!.order).toBeNull();
    await fit();
    await shot('37-orders-done');
  });

  it('Trace lights one lineage and dims the rest: the note, its branch, the harvest and the agent it was added to', async () => {
    await tidy();
    const rig = sessionsOf().find((s) => s.harness === 'rig')!;
    await pick(note(harvestNote));
    expect(await dock('trace').isDisabled()).toBe(false);
    await dock('trace').click();
    await page.waitForFunction((sel) => document.querySelector(`${sel} [data-dock="trace"]`)?.getAttribute('aria-pressed') === 'true', board);
    // the harvest came from rig, which came from the hands note; it was added to the agent. The shell branch is not in it.
    expect(await page.locator(`${board} .tx-dock-hint`).innerText()).toBe('Trace: 4 nodes in this lineage. T or Esc ends it.');
    await page.waitForTimeout(200);
    const middle = (b: Box) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
    const lit = [await boxOf(note(harvestNote)), await boxOf(term(rig.id)), await boxOf(note(handsNote)), await boxOf(`${board} .tx-master-agent`)];
    const dim = [await boxOf(note(shellNote)), await boxOf(note(waitNote))];
    for (const b of lit) expect((await overlayAt(middle(b)))[3], 'a lit node is not shaded').toBeLessThan(30);
    for (const b of dim) { const px = await overlayAt(middle(b)); expect(px[3], 'a node outside the lineage is shaded').toBeGreaterThan(150); expect(px[0] + px[1] + px[2]).toBeLessThan(60); }
    await shot('38-trace');
    // Esc ends it
    await focusBoard();
    await page.keyboard.press('Escape');
    await page.waitForFunction((sel) => document.querySelector(`${sel} [data-dock="trace"]`)?.getAttribute('aria-pressed') === 'false', board);
    expect((await overlayAt(middle(dim[0])))[3]).toBeLessThan(30);
  });

  it('the line stands still after a turn that was stopped: the order behind it waits, says why, and goes when a person adds it', async () => {
    const before = ollama.chats().length;
    await page.locator('.tx-master-input').fill('another typed message');
    await page.locator('.tx-master-input').press('Enter');
    await page.waitForFunction(() => /■ Stop/.test(document.querySelector('.tx-master-repl')?.textContent || ''), undefined, { timeout: 20_000 });
    // the note that was taken back is added behind the turn that runs
    await page.locator(`${note(otherNote)} [data-note-act="add"]`).click();
    await page.waitForSelector(`${note(otherNote)}[data-order="queued"]`);
    expect(await page.locator(`${note(otherNote)} [data-note-state]`).innerText()).toBe('waiting for the turn that runs to end');
    // the person stops the turn: the companion says it was stopped
    await page.locator('.tx-master-repl button', { hasText: '■ Stop' }).click();
    await page.waitForFunction(() => !/■ Stop|Stopping…/.test(document.querySelector('.tx-master-repl')?.textContent || ''), undefined, { timeout: 30_000 });
    // the order is still in line, not sent, and says what it waits for
    await expect.poll(() => page.locator(`${note(otherNote)} [data-note-state]`).innerText(), { timeout: 15_000 }).toBe('waiting: the turn before it was stopped. Add (G) sends it');
    expect(await page.evaluate(() => document.querySelector('.tx-master-repl')!.scrollLeft), 'Stop was inside the pane: pressing it moved nothing sideways').toBe(0);
    expect(await page.locator(note(otherNote)).getAttribute('data-order')).toBe('queued');
    await page.waitForTimeout(1200);
    expect(ollama.chats().length).toBe(before + 1);
    await shot('39-line-stands');
    // Add (G) on the picked order is the person saying "go": it is this turn now
    await pick(note(otherNote));
    await focusBoard();
    await page.keyboard.press('g');
    await answered(/FAKE answer: sent after a stop\./);
    await expect.poll(async () => `${await page.locator(note(otherNote)).getAttribute('data-order')} · ${await page.locator(`${note(otherNote)} [data-note-state]`).innerText()}`, { timeout: 30_000 }).toBe('done · added: its turn was answered');
    const sent = ollama.chats().slice(before);
    expect(sent.length).toBe(2);
    expect(String(sent[1].messages[sent[1].messages.length - 1].content)).toBe('an order that is taken back');
  });

  it('opened again while an order’s turn runs and another waits: neither page sends the one that waited, and the new one says what it does not know', async () => {
    const before = ollama.chats().length;
    // every turn the page asks the companion for, from here on (a turn the companion refuses never reaches the model)
    const asked: string[] = [];
    page.on('request', (r) => { if (r.method() === 'POST' && /\/api\/chat\/turn/.test(r.url())) asked.push(String((r.postDataJSON() as { message?: string } | null)?.message ?? '')); });
    // the note that was taken back is added now: no turn runs, so it is this turn (the FAKE model answers it slowly)
    await page.locator(`${note(otherNote)} [data-note-act="add"]`).click();
    await page.waitForSelector(`${note(otherNote)}[data-order="sent"]`);
    expect(await page.locator(`${note(otherNote)} [data-note-state]`).innerText()).toBe('in the workflow: its turn is running');
    // … and the order that was answered before is added again behind it: it waits
    await page.locator(`${note(waitNote)} [data-note-act="add"]`).click();
    await page.waitForSelector(`${note(waitNote)}[data-order="queued"]`);
    await saved((s) => s.find((x) => x.id === waitNote)?.meta?.order?.state === 'queued' && s.find((x) => x.id === otherNote)?.meta?.order?.state === 'sent');
    expect(ollama.chats().length).toBe(before + 1);
    // the page is opened again as `timmy app` opens it (the launch token is in the link, not kept by the page: a plain
    // reload has none). A fragment alone would not load the page again, so the address is left first.
    await page.goto('about:blank');
    await page.goto(`${origin}/app?page=master#t=${token}`);
    await page.waitForSelector(`${board} .tx-dock`, { timeout: 60_000 });
    // the order whose turn was running: sent, and this page did not see how it ended; it keeps its green limb to the agent
    await page.waitForSelector(`${note(otherNote)}[data-order="unseen"]`, { timeout: 30_000 });
    expect(await page.locator(`${note(otherNote)} [data-note-state]`).innerText()).toBe('sent as a turn; this page did not see how it ended (the conversation has it)');
    expect(await page.locator(`${note(otherNote)} .ta-node-kind`).innerText()).toBe('ORDER');
    // the order that waited: held, a note again, with no limb to the agent; Add again is the person's to press
    await page.waitForSelector(`${note(waitNote)}[data-order="held"]`, { timeout: 30_000 });
    expect(await page.locator(`${note(waitNote)} [data-note-state]`).innerText()).toBe('not sent: it was still waiting when this page was closed. Add again sends it');
    expect(await page.locator(`${note(waitNote)} .ta-node-kind`).innerText()).toBe('NOTE');
    expect(await page.locator(`${note(waitNote)} [data-note-act="add"]`).innerText()).toBe('Add again');
    const shapes = await saved((s) => s.find((x) => x.id === waitNote)?.meta?.order?.state === 'held' && s.find((x) => x.id === otherNote)?.meta?.order?.state === 'unseen');
    expect(limbs(shapes, 'add').map((l) => l.meta!.from).sort()).toEqual([harvestNote, otherNote].sort());
    // well past the time the slow answer takes: nothing more was sent to the model
    await page.waitForTimeout(5000);
    expect(ollama.chats().length).toBe(before + 1);
    expect(asked).toEqual(['an order that is taken back']);
    // … and the page that went away asked for none either: the project's log holds no turn the companion refused because
    // another was running (a page whose stream breaks holds its line; it does not send the next order into a running turn)
    const log = await (await fetch(`${origin}/api/master/log?max=400`, { headers: { Authorization: `Bearer ${token}` } })).json();
    expect((log.events as Array<{ tag: string; summary: string }>).filter((e) => e.tag === 'chat.error').map((e) => e.summary)).toEqual([]);
    expect(await page.locator(note(waitNote)).getAttribute('data-order')).toBe('held');
    await fit();
    await shot('40-opened-again');
  });

  it('the page asked nothing outside the companion and logged no error', () => {
    expect(outside).toEqual([]);
    expect(problems).toEqual([]);
  });
});
