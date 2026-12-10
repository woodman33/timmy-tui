/**
 * Round R24, slice 3 (the operator's order of 2026-12-09, 17:38: "the tldraw ui and buttons on the bottom … i only want timmy
 * specific buttons here … custom cursor custom selector and dragging bounding box"), in a real headless Chromium against the
 * real companion: the Master board's own toolbar (the dock) in place of tldraw's generic one.
 *
 *   1. the dock is the board's toolbar: ten tools of Timmy's, Tidy and Fit beside them, the zoom, and none of tldraw's
 *      generic tools or its zoom menu; the board's cursors are Timmy's;
 *   2. the generic tools' keys do nothing; V, H, W and N are the dock's (and, with nothing picked, B, G, R and T change
 *      nothing);
 *   3. a drag on the empty board draws Timmy's drag box with the count of what it holds, and the picked nodes get Timmy's
 *      frame with its label (both read from the pixels tldraw's overlay canvas holds);
 *   4. Note places a note where the person clicks; Ask puts it in the message line and sends nothing;
 *   5. Node opens a real session where the person clicks (yours alone unless "The agent may use it" is on);
 *   6. Wire makes the person's own wire between two nodes; Node adds a workflow node where the person clicks;
 *   7. Tidy arranges the nodes around the agent with none over another; 100 % and Fit move the view.
 *
 * Slice 4 made the dock ten tools: Harness and Workflow are one Node button (one menu), and Branch, Add, Harvest and Trace
 * are new (tests/timmy-app-master-limbs-browser.test.ts has what they do). This file keeps what slice 3 built.
 *
 * Real: the companion, its routes, the app's bundle, the licensed tldraw SDK's own customization API (no CSS hides any of
 * it), the session service, tmux (skipped, by name, on a machine with none), the board the project saves. FAKE, labelled:
 * the harness. `rig` here is a shell script of this test on the PATH that prints a line and becomes /bin/sh. No real
 * harness runs, and no model is chosen or asked (no turn is sent).
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser, Page } from 'playwright';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../scripts/canvas/build-app.mjs';
import { startCompanionServer, type CompanionServer } from '../src/companion/server.js';
import { appRoot } from '../src/companion/timmy-app.js';
import { closeSession, listSessions } from '../src/session/service.js';
import { browserPath, launchBrowser } from './helpers/companion-page-kit.js';

const hasTmux = spawnSync('tmux', ['-V'], { encoding: 'utf8' }).status === 0;
const shots = process.env.TIMMY_MASTER_SHOTS;

type Box = { x: number; y: number; width: number; height: number };
type Saved = { id: string; type: string; x: number; y: number; props: Record<string, any>; meta?: Record<string, any> };

describe.skipIf(!browserPath || !hasTmux)('the Master board’s own toolbar: the dock (a FAKE harness program, real tmux, no model)', () => {
  const kept = { TIMMY_REPO: process.env.TIMMY_REPO, PATH: process.env.PATH, TIMMY_STORE: process.env.TIMMY_STORE };
  let box = ''; let root = ''; let browser: Browser; let companion: CompanionServer; let origin = ''; let token = ''; let page: Page;
  const problems: string[] = [];
  const outside: string[] = [];

  beforeAll(async () => {
    if (!existsSync(join(appRoot(), 'dist', 'app.js'))) await buildApp();
    browser = await launchBrowser();
    box = mkdtempSync(join(tmpdir(), 'r24-dock-'));
    root = join(box, 'project');
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, 'README.md'), '# a project\n');
    // the FAKE harness: a program named rig on the PATH (the harness table's own name for it), which is a shell
    const bin = join(box, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'rig'), '#!/bin/sh\necho "FAKE rig: a shell script of the test, standing in for the harness"\nexec /bin/sh\n');
    chmodSync(join(bin, 'rig'), 0o755);
    process.env.PATH = `${bin}:${process.env.PATH}`;
    const env = { TIMMY_HOME: process.env.TIMMY_HOME, TIMMY_SETTINGS_DIR: process.env.TIMMY_SETTINGS_DIR, PATH: process.env.PATH };
    process.env.TIMMY_REPO = root;
    companion = await startCompanionServer(0, { chatEnv: env, workspace: { env } });
    origin = `http://127.0.0.1:${companion.port}`;
    token = /#t=([0-9a-f]{64})$/.exec(companion.url)![1];

    // (a wide window with the chat pane at its narrowest, so the board has room on both sides of the agent's node)
    const context = await browser.newContext({ viewport: { width: 1900, height: 1100 } });
    await context.route('**/*', (route) => { const u = new URL(route.request().url()); if (u.origin === origin) return route.continue(); outside.push(u.href); return route.abort(); });
    await context.addInitScript(() => { try { localStorage.setItem('timmy-app:master-split', '24'); } catch { /* no storage */ } document.addEventListener('securitypolicyviolation', (e) => console.error(`CSP ${e.effectiveDirective} ${e.blockedURI}`)); });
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
    await browser?.close();
    for (const [k, v] of Object.entries(kept)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    if (box) rmSync(box, { recursive: true, force: true });
  });
  // (as on a person's computer: no TIMMY_STORE, so the session service seals into the project's own store)
  beforeEach(() => { delete process.env.TIMMY_STORE; });

  const shot = async (name: string) => { if (shots) { mkdirSync(shots, { recursive: true }); await page.screenshot({ path: join(shots, `${name}.png`) }); } };
  const board = '.tx-master-board';
  const dock = (id: string) => page.locator(`${board} .tx-dock [data-dock="${id}"]`);
  const tool = () => page.locator(board).getAttribute('data-tool');
  const toolIs = (id: string) => page.waitForFunction(([sel, want]) => document.querySelector(sel)?.getAttribute('data-tool') === want, [board, id] as const, { timeout: 15_000 });
  const boxOf = async (sel: string): Promise<Box> => (await page.locator(sel).first().boundingBox())!;
  const centre = (b: Box) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
  /** A point of the board beside the agent's node: `dx` beyond its right edge (or, negative, before its left edge), `dy` under its top. */
  const beside = async (dx: number, dy: number) => { const a = await boxOf(`${board} .tx-master-agent`); return { x: dx >= 0 ? a.x + a.width + dx : a.x + dx, y: a.y + dy }; };
  /** The board's keyboard: its tldraw container takes the focus (as after a click on the empty board). */
  const focusBoard = () => page.locator(`${board} .tl-container`).focus();
  /**
   * How many opaque amber pixels tldraw's overlay canvas holds in a box of the screen (CSS pixels). The drag box, the
   * selection frame, a landing place and a wire being made are all drawn there, in the theme's selection colour (amber).
   */
  const amberIn = (b: Box) => page.evaluate(({ sel, b: r }) => {
    const canvas = document.querySelector(`${sel} canvas.tl-canvas-overlays`) as HTMLCanvasElement | null;
    if (!canvas) return -1;
    const at = canvas.getBoundingClientRect();
    const k = canvas.width / at.width;
    const x = Math.max(0, Math.round((r.x - at.left) * k)); const y = Math.max(0, Math.round((r.y - at.top) * k));
    const w = Math.max(1, Math.min(canvas.width - x, Math.round(r.width * k))); const h = Math.max(1, Math.min(canvas.height - y, Math.round(r.height * k)));
    const d = canvas.getContext('2d')!.getImageData(x, y, w, h).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && d[i] > 220 && d[i + 1] > 130 && d[i + 1] < 215 && d[i + 2] < 70) n += 1;
    return n;
  }, { sel: board, b });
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

  it('the board’s toolbar is Timmy’s dock: ten tools, Tidy, Fit and the zoom, none of tldraw’s generic tools, Timmy’s cursors', async () => {
    const names = await page.locator(`${board} .tx-dock button[data-dock]`).evaluateAll((els) => els.map((e) => `${e.getAttribute('data-dock')}:${(e.textContent || '').trim()}`));
    expect(names).toEqual(['pick:Pick', 'move:Move', 'node:Node', 'note:Note', 'wire:Wire', 'branch:Branch', 'add:Add', 'harvest:Harvest', 'ask:Ask', 'trace:Trace', 'tidy:Tidy', 'fit:Fit', expect.stringMatching(/^zoom:\d+%$/)]);
    expect(await page.locator(`${board} .tx-dock`).getAttribute('aria-label')).toBe('The board’s tools');
    // tldraw's own toolbar and zoom menu are not rendered at all (its components are replaced through its API, not hidden)
    expect(await page.locator(`${board} .tlui-main-toolbar`).count()).toBe(0);
    expect(await page.locator(`${board} [data-testid^="tools."]`).count()).toBe(0);
    expect(await page.locator(`${board} .tlui-navigation-panel`).count()).toBe(0);
    expect(await page.locator(`${board} [data-testid="minimap.zoom-menu-button"]`).count()).toBe(0);
    // Pick is the board's tool, and said so to a screen reader; Ask waits for something to be picked
    expect(await tool()).toBe('select');
    expect(await dock('pick').getAttribute('aria-pressed')).toBe('true');
    expect(await dock('move').getAttribute('aria-pressed')).toBe('false');
    expect(await dock('ask').isDisabled()).toBe(true);
    expect(await dock('ask').getAttribute('title')).toMatch(/Pick one or more nodes first/);
    // so do Add, Harvest and Trace; each says what it waits for
    for (const [id, why] of [['add', /Pick one or more notes first/], ['harvest', /Pick one or more terminals or tests first/], ['trace', /Pick a node first/]] as const) {
      expect(await dock(id).isDisabled(), id).toBe(true);
      expect(await dock(id).getAttribute('title'), id).toMatch(why);
    }
    // the cursors are tldraw's own cursor variables, carrying Timmy's images on this board
    const cursors = await page.evaluate((sel) => {
      const cs = getComputedStyle(document.querySelector(`${sel} .tl-container`)!);
      return ['default', 'pointer', 'cross', 'grab', 'grabbing'].map((k) => (/data-timmy='([a-z-]+)'/.exec(cs.getPropertyValue(`--tl-cursor-${k}`)) || [])[1] || 'tldraw');
    }, board);
    expect(cursors).toEqual(['pick', 'press', 'place', 'move', 'moving']);
    expect(await page.evaluate((sel) => getComputedStyle(document.querySelector(`${sel} .tl-canvas`)!).cursor, board)).toMatch(/data-timmy='pick'/);
    // the SDK's licence state is still said in words on the page (nothing of the SDK's notice is hidden), with whether Timmy
    // had a key to hand the SDK: the page says that a key is missing, never the key
    // (round R25: the state is the SDK's own word in the summary, always whole; the whole sentence is one press away)
    await page.waitForFunction(() => /tldraw: /.test(document.querySelector('.tx-master-kept')?.textContent || ''));
    const word = page.locator('.tx-master-licence');
    expect(await word.innerText()).toMatch(/^tldraw: [a-z-]+$/);
    await word.click();
    const licence = await page.locator('#tx-master-licence-words > span').innerText();
    if (!process.env.TLDRAW_LICENSE_KEY) expect(licence).toMatch(/no tldraw key was given to Timmy \(TLDRAW_LICENSE_KEY is not set where it was started\) · tldraw: unlicensed/);
    else expect(licence).not.toContain(process.env.TLDRAW_LICENSE_KEY);
    expect(await word.getAttribute('title')).toBe(licence);
    await page.keyboard.press('Escape');
    expect(await page.locator('#tx-master-licence-words').count()).toBe(0);
    // the page's tools row no longer repeats what the dock does
    expect(await page.locator('.ta-toolsrow [data-master="add-harness"]').count()).toBe(0);
    await shot('10-dock');
  });

  it('the generic tools’ keys do nothing on this board; V and H are Pick and Move', async () => {
    await focusBoard();
    for (const key of ['d', 'o', 'e', 'l', 'f', 'k', 'z', 'q']) {
      await page.keyboard.press(key);
      await page.waitForTimeout(40);
      expect(await tool(), `the key ${key}`).toBe('select');
    }
    // B, G, R and T are Timmy's (Branch, Add, Harvest, Trace: tldraw's own r, g and t start its rectangle, geo and text
    // tools): with nothing picked they change neither the tool nor the board, and no trace is shown
    for (const key of ['b', 'g', 'r', 't']) {
      await page.keyboard.press(key);
      await page.waitForTimeout(60);
      expect(await tool(), `the key ${key}`).toBe('select');
    }
    expect(await dock('trace').getAttribute('aria-pressed')).toBe('false');
    expect(await page.locator(`${board} .tl-shape`).evaluateAll((els) => els.map((e) => e.getAttribute('data-shape-type')).sort())).toEqual(['timmy-agent', 'timmy-log']);
    expect((listSessions(root, { by: 'person' }).json.sessions as unknown[]).length).toBe(0);
    await page.keyboard.press('h');
    await toolIs('hand');
    expect(await dock('move').getAttribute('aria-pressed')).toBe('true');
    expect(await page.evaluate((sel) => getComputedStyle(document.querySelector(`${sel} .tl-canvas`)!).cursor, board)).toMatch(/data-timmy='move'/);
    await page.keyboard.press('v');
    await toolIs('select');
    // a double click on the empty board makes nothing (tldraw's own default makes a text shape there)
    const p = await beside(160, 40);
    await page.mouse.dblclick(p.x, p.y);
    await page.waitForTimeout(250);
    expect(await page.locator(`${board} .tl-shape`).evaluateAll((els) => els.map((e) => e.getAttribute('data-shape-type')).sort())).toEqual(['timmy-agent', 'timmy-log']);
    // tldraw's right-click menu is still its own, and opens without the actions this board dropped
    await page.mouse.click(p.x, p.y, { button: 'right' });
    await page.waitForSelector('[data-testid="context-menu"]', { timeout: 10_000 });
    // … at the pointer (nothing of this page moves where tldraw places its menus)
    const menu = (await page.locator('[data-testid="context-menu"]').boundingBox())!;
    expect(Math.abs(menu.x - p.x)).toBeLessThan(24);
    expect(Math.abs(menu.y - p.y)).toBeLessThan(24);
    expect(await page.locator('[data-testid="context-menu"] [data-testid="context-menu.select-all"]').count()).toBe(1);
    expect(await page.locator('[data-testid="context-menu"] [data-testid="context-menu.insert-media"]').count()).toBe(0);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('[data-testid="context-menu"]'));
  });

  it('a drag on the empty board draws Timmy’s drag box with its count; the picked nodes take Timmy’s frame and label', async () => {
    const agent = await boxOf(`${board} .tx-master-agent`);
    const log = await boxOf(`${board} .tx-master-log`);
    const whole = await boxOf(board);
    const from = { x: agent.x - 60, y: Math.max(whole.y + 6, agent.y - 26) };
    const to = { x: Math.max(agent.x + agent.width, log.x + log.width) + 50, y: log.y + log.height + 14 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 10 });
    await page.waitForTimeout(150);
    // Timmy's box: solid amber corners (tldraw's own brush is a faint 1 px line all round), and the count under its corner
    expect(await amberIn({ x: from.x - 2, y: from.y - 2, width: 12, height: 12 }), 'the box’s first corner').toBeGreaterThan(20);
    expect(await amberIn({ x: to.x - 100, y: to.y - 30, width: 96, height: 26 }), 'the count beside the pointer').toBeGreaterThan(40);
    expect(await amberIn({ x: agent.x - 6, y: agent.y - 30, width: 110, height: 22 }), 'the frame’s label waits for the release').toBe(0);
    await shot('11-drag-box');
    await page.mouse.up();
    await page.waitForTimeout(200);
    // both nodes are picked: the frame's brackets sit just outside them and its label above their top left corner
    expect(await amberIn({ x: agent.x - 8, y: agent.y - 8, width: 14, height: 14 }), 'the frame’s corner').toBeGreaterThan(20);
    expect(await amberIn({ x: agent.x - 6, y: agent.y - 30, width: 110, height: 22 }), 'the frame’s label').toBeGreaterThan(40);
    expect(await dock('ask').isDisabled()).toBe(false);
    await shot('12-picked');
    // Ask puts them in the message line, one line each, and sends nothing
    await dock('ask').click();
    await page.waitForFunction(() => /^About these on the board:/.test((document.querySelector('.tx-master-input') as HTMLTextAreaElement)?.value || ''));
    expect(await page.locator('.tx-master-input').inputValue()).toBe('About these on the board:\n- the agent’s own node\n- the session receipts\n\n');
    expect(await page.evaluate(() => document.activeElement === document.querySelector('.tx-master-input'))).toBe(true);
    expect(await page.locator('.tx-master-line.is-you').count()).toBe(0);
    await page.locator('.tx-master-input').fill('');
    // a click on the empty board picks nothing again
    const p = await beside(200, 30);
    await page.mouse.click(p.x, p.y);
    await page.waitForFunction((sel) => (document.querySelector(`${sel} [data-dock="ask"]`) as HTMLButtonElement).disabled, board);
  });

  it('Note places a note where the person clicks; it is the person’s, and Ask puts it in the message line', async () => {
    await dock('note').click();
    await toolIs('timmy-place');
    expect(await page.locator(`${board} .tx-dock-hint`).innerText()).toBe('Click the board where the note goes. Enter puts it in the middle of the view. Esc cancels.');
    expect(await page.evaluate((sel) => getComputedStyle(document.querySelector(`${sel} .tl-canvas`)!).cursor, board)).toMatch(/data-timmy='place'/);
    // Esc cancels: nothing is placed, and Pick is the tool again
    await page.keyboard.press('Escape');
    await toolIs('select');
    expect(await page.locator(`${board} .tx-master-note`).count()).toBe(0);
    // N is its key; where the node would land is drawn under the pointer
    await focusBoard();
    await page.keyboard.press('n');
    await toolIs('timmy-place');
    const p = await beside(190, 120);
    await page.mouse.move(p.x - 30, p.y - 20);
    await page.mouse.move(p.x, p.y, { steps: 4 });
    await page.waitForTimeout(120);
    // (round R25: the board has more room, so it opens at 100 % here and the landing place is drawn at the note's full size;
    // the box read is wide enough for its outline at 100 %, where a note is 320 × 210 around the pointer)
    expect(await amberIn({ x: p.x - 190, y: p.y - 140, width: 380, height: 280 }), 'the landing place').toBeGreaterThan(60);
    await shot('13-note-landing');
    await page.mouse.click(p.x, p.y);
    await page.waitForSelector(`${board} .tx-master-note`);
    await toolIs('select');
    const note = await boxOf(`${board} .tx-master-note`);
    expect(Math.abs(centre(note).x - p.x)).toBeLessThan(6);
    expect(Math.abs(centre(note).y - p.y)).toBeLessThan(6);
    // the note takes the keyboard: what is typed is the note's, not a key of the board
    await page.waitForFunction((sel) => document.activeElement === document.querySelector(`${sel} .tx-master-note textarea`), board);
    const words = 'have the rig refactor the parser; keep the tests green';
    await page.keyboard.type(words);
    expect(await tool()).toBe('select');
    await page.waitForFunction(([sel, n]) => (document.querySelector(`${sel} .tx-master-note .ta-node-status`)?.textContent || '') === `${n} of 2000`, [board, words.length] as const);
    // its own Ask puts it in the message line, and sends nothing
    await page.locator(`${board} .tx-master-note [data-note-act="ask"]`).click();
    await page.waitForFunction(() => /^About this on the board:/.test((document.querySelector('.tx-master-input') as HTMLTextAreaElement)?.value || ''));
    expect(await page.locator('.tx-master-input').inputValue()).toBe('About this on the board:\n- note: “have the rig refactor the parser; keep the tests green”\n\n');
    expect(await page.locator('.tx-master-line.is-you').count()).toBe(0);
    await page.locator('.tx-master-input').fill('');
    // the board the project saves holds the note with its text
    const shapes = await saved((s) => s.some((x) => x.type === 'timmy-note' && /keep the tests green/.test(x.props.text)));
    expect(shapes.filter((x) => x.type === 'timmy-note').map((x) => x.props.text)).toEqual(['have the rig refactor the parser; keep the tests green']);
    await shot('14-note');
  });

  it('Node opens a real session where the person clicks: yours alone, unless “The agent may use it” is on', async () => {
    await dock('node').click();
    const menu = page.locator('[role="menu"][aria-label="Place a node where you click"]');
    await menu.waitFor();
    // the harnesses this computer has come first (rig is this test's FAKE one); the ones whose programs are not on the PATH
    // are one line, off, that names them (seventeen of them made the menu taller than the screen)
    expect(await menu.locator('[role="group"][aria-label="Harnesses on this computer"] [data-harness="rig"]').isDisabled()).toBe(false);
    const away = menu.locator('[role="group"][aria-label="Not on this computer"] [data-harness-away]');
    expect(await away.count()).toBe(1);
    expect(await away.isDisabled()).toBe(true);
    expect(Number(await away.getAttribute('data-harness-away'))).toBeGreaterThan(5);
    expect(await away.innerText()).toMatch(/more of Timmy’s table, not found on the PATH/);
    expect(await away.innerText()).toMatch(/pydantic-deep/);
    // the whole menu is on the screen
    const sheet = (await menu.boundingBox())!;
    expect(sheet.y).toBeGreaterThanOrEqual(0);
    expect(sheet.y + sheet.height).toBeLessThanOrEqual(1100);
    expect(await menu.locator('[data-harness="shell"]').count()).toBe(1);
    expect(await menu.locator('[role="menuitemcheckbox"]').getAttribute('aria-checked')).toBe('false');
    await shot('15-harness-menu');
    await menu.locator('[data-harness="rig"]').click();
    await toolIs('timmy-place');
    expect(await page.locator(`${board} .tx-dock-hint`).innerText()).toMatch(/^Click the board where rig’s terminal goes\./);
    // nothing is opened by choosing: the session starts with the click that places it
    expect((listSessions(root, { by: 'person' }).json.sessions as unknown[]).length).toBe(0);
    const p = await beside(-290, 330);
    await page.mouse.move(p.x, p.y, { steps: 3 });
    await page.mouse.click(p.x, p.y);
    await page.waitForSelector(`${board} .tx-master-session[data-state="open"]`, { timeout: 30_000 });
    await toolIs('select');
    await page.waitForFunction(() => /opened s_[a-z0-9]+ · tmux · rig/.test(document.querySelector('.tx-master-lines')?.textContent || ''));
    const node = await boxOf(`${board} .tx-master-session`);
    expect(Math.abs(centre(node).x - p.x)).toBeLessThan(8);
    expect(Math.abs(centre(node).y - p.y)).toBeLessThan(8);
    await page.waitForFunction((sel) => /FAKE rig/.test(document.querySelector(`${sel} .tx-master-session .tx-master-term`)?.textContent || ''), board, { timeout: 30_000 });
    expect((await page.locator(`${board} .tx-master-session .tx-master-facts`).innerText()).replace(/\s+/g, ' ')).toMatch(/agents may not use it \(yours alone\)/);
    const rows = listSessions(root, { by: 'person' }).json.sessions as Array<{ id: string; harness?: string; agents?: boolean }>;
    expect(rows.map((r) => [r.harness, !!r.agents])).toEqual([['rig', false]]);
    await shot('16-harness-placed');
    // with the box ticked, a shell is opened with "agents": the page's own dashed arrow from the agent says it may use it
    await dock('node').click();
    await menu.waitFor();
    await menu.locator('[role="menuitemcheckbox"]').click();
    expect(await menu.locator('[role="menuitemcheckbox"]').getAttribute('aria-checked')).toBe('true');
    await menu.locator('[data-harness="shell"]').click();
    await toolIs('timmy-place');
    const q = await beside(330, 520);
    await page.mouse.click(q.x, q.y);
    await page.waitForFunction((sel) => document.querySelectorAll(`${sel} .tx-master-session[data-state="open"]`).length === 2, board, { timeout: 30_000 });
    const shapes = await saved((s) => s.filter((x) => x.type === 'timmy-session').length === 2 && s.some((x) => x.type === 'arrow' && x.meta?.kind === 'may-use'));
    expect(shapes.filter((x) => x.type === 'arrow' && x.meta?.edge === 'timmy-master').map((x) => `${x.meta!.kind}:${x.props.dash}`)).toEqual(['may-use:dashed']);
    expect((listSessions(root, { by: 'person' }).json.sessions as Array<{ agents?: boolean }>).map((r) => !!r.agents).sort()).toEqual([false, true]);
  });

  it('Wire makes the person’s own wire between two nodes; Node adds a workflow node where the person clicks', async () => {
    await focusBoard();
    await page.keyboard.press('w');
    await toolIs('timmy-wire');
    expect(await dock('wire').getAttribute('aria-pressed')).toBe('true');
    expect(await page.locator(`${board} .tx-dock-hint`).innerText()).toBe('Drag from one node to another. Esc goes back to Pick.');
    const note = centre(await boxOf(`${board} .tx-master-note`));
    const rig = centre(await boxOf(`${board} .tx-master-session`));
    await page.mouse.move(note.x, note.y);
    await page.mouse.down();
    await page.mouse.move((note.x + rig.x) / 2, (note.y + rig.y) / 2, { steps: 6 });
    await page.waitForTimeout(120);
    expect(await page.locator(`${board} .tx-dock-hint`).innerText()).toMatch(/^Now the node this wire goes to/);
    await page.mouse.move(rig.x, rig.y, { steps: 6 });
    await page.waitForTimeout(120);
    await shot('17-wiring');
    await page.mouse.up();
    await toolIs('select');
    const shapes = await saved((s) => s.some((x) => x.type === 'arrow' && x.meta?.kind === 'wired'));
    const wire = shapes.find((x) => x.type === 'arrow' && x.meta?.kind === 'wired')!;
    const typeOf = (id: string) => shapes.find((x) => x.id === id)?.type;
    expect([wire.meta!.edge, typeOf(wire.meta!.from), typeOf(wire.meta!.to), wire.props.dash, wire.props.color]).toEqual(['timmy-master', 'timmy-note', 'timmy-session', 'dotted', 'grey']);
    // the wire is picked, and Ask says it in the person's own words; nothing was typed into the session by wiring it
    await dock('ask').click();
    await page.waitForFunction(() => /wire: a note is wired to session s_/.test((document.querySelector('.tx-master-input') as HTMLTextAreaElement)?.value || ''));
    await page.locator('.tx-master-input').fill('');
    // Node, again: the operations this Timmy offers are in the same menu; the one chosen lands where the person clicks
    await dock('node').click();
    const menu = page.locator('[role="menu"][aria-label="Place a node where you click"]');
    await menu.waitFor();
    const first = menu.locator('[role="group"][aria-label="Workflow nodes"] [data-op]').first();
    const label = (await first.innerText()).split('\n')[0].trim();
    await first.click();
    await toolIs('timmy-place');
    expect(await page.locator(`${board} .tx-dock-hint`).innerText()).toBe(`Click the board where the ${label} node goes. Enter puts it in the middle of the view. Esc cancels.`);
    // (the keyboard's way: Enter puts it in the middle of the view)
    await page.keyboard.press('Enter');
    await page.waitForSelector(`${board} .tl-shape[data-shape-type="timmy-op"]`);
    await toolIs('select');
    const op = await boxOf(`${board} .tl-shape[data-shape-type="timmy-op"]`);
    const view = await boxOf(`${board} .tl-canvas`);
    expect(Math.abs(centre(op).x - centre(view).x)).toBeLessThan(8);
    expect(Math.abs(centre(op).y - centre(view).y)).toBeLessThan(8);
    await page.waitForFunction(() => /Added a workflow node: /.test(document.querySelector('.tx-master-lines')?.textContent || ''));
    await shot('18-workflow');
  });

  it('Tidy arranges the nodes around the agent with none over another; 100 % and Fit move the view', async () => {
    await dock('tidy').click();
    const roleOf: Record<string, string> = { 'timmy-agent': 'agent', 'timmy-log': 'log', 'timmy-session': 'session', 'timmy-note': 'note', 'timmy-op': 'op' };
    const apart = (list: Saved[]) => list.every((a, i) => list.slice(i + 1).every((b) => a.x + a.props.w <= b.x || b.x + b.props.w <= a.x || a.y + a.props.h <= b.y || b.y + b.props.h <= a.y));
    const settled = (s: Saved[]) => {
      const nodes = s.filter((x) => roleOf[x.type]);
      const agent = nodes.find((x) => x.type === 'timmy-agent');
      const note = nodes.find((x) => x.type === 'timmy-note');
      return !!agent && !!note && note.x + note.props.w <= agent.x - 80 && apart(nodes);
    };
    const shapes = await saved(settled);
    const nodes = shapes.filter((x) => roleOf[x.type]);
    const agent = nodes.find((x) => x.type === 'timmy-agent')!;
    expect(nodes.map((x) => roleOf[x.type]).sort()).toEqual(['agent', 'log', 'note', 'op', 'session', 'session']);
    expect(apart(nodes), 'no node over another').toBe(true);
    // the receipts under the agent, the terminals to its right, the workflow node under them, the note to its left
    const log = nodes.find((x) => x.type === 'timmy-log')!;
    expect([log.x, log.y]).toEqual([agent.x, agent.y + agent.props.h + 40]);
    const terminals = nodes.filter((x) => x.type === 'timmy-session').sort((a, b) => a.y - b.y);
    expect(terminals.map((t) => [t.x, t.y])).toEqual([[agent.x + agent.props.w + 80, agent.y], [agent.x + agent.props.w + 80, agent.y + terminals[0].props.h + 40]]);
    const op = nodes.find((x) => x.type === 'timmy-op')!;
    expect(op.x).toBeGreaterThanOrEqual(agent.x + agent.props.w + 80);
    expect(op.y).toBe(terminals[1].y + terminals[1].props.h + 80);
    const note = nodes.find((x) => x.type === 'timmy-note')!;
    expect(note.x + note.props.w).toBe(agent.x - 80);
    await page.waitForTimeout(500);
    await shot('19-tidied');
    // 100 %: the zoom says so; Fit: every node is inside the board again
    await dock('zoom').click();
    await page.waitForFunction((sel) => (document.querySelector(`${sel} [data-dock="zoom"]`)?.textContent || '') === '100%', board, { timeout: 15_000 });
    await dock('fit').click();
    await page.waitForFunction((sel) => {
      const b = document.querySelector(sel)!.getBoundingClientRect();
      return [...document.querySelectorAll(`${sel} .tx-master-node`)].every((n) => { const r = n.getBoundingClientRect(); return r.left >= b.left && r.right <= b.right && r.top >= b.top && r.bottom <= b.bottom; });
    }, board, { timeout: 15_000 });
    expect(Number((await dock('zoom').innerText()).replace('%', ''))).toBeLessThanOrEqual(100);
    await shot('20-fit');
  });

  it('text pasted onto the board becomes a note; a node taken off the board takes its wire with it', async () => {
    await focusBoard();
    await page.evaluate((sel) => {
      const data = new DataTransfer();
      data.setData('text/plain', 'pasted from the clipboard of the test');
      document.querySelector(`${sel} .tl-container`)!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, board);
    await page.waitForFunction((sel) => [...document.querySelectorAll(`${sel} .tx-master-note textarea`)].some((t) => (t as HTMLTextAreaElement).value === 'pasted from the clipboard of the test'), board, { timeout: 15_000 });
    expect(await page.locator(`${board} .tl-shape`).evaluateAll((els) => els.map((e) => e.getAttribute('data-shape-type')).filter((t) => !/^timmy-|^arrow$/.test(t || '')))).toEqual([]);
    // the first note has the person's wire to a terminal: picked with a click on its head and deleted, it takes the wire along
    const before = await saved((s) => s.filter((x) => x.type === 'timmy-note').length === 2);
    expect(before.filter((x) => x.type === 'arrow' && x.meta?.kind === 'wired')).toHaveLength(1);
    const wired = before.find((x) => x.type === 'arrow' && x.meta?.kind === 'wired')!.meta!.from as string;
    const head = await boxOf(`${board} .tx-master-note[data-note="${wired}"] .ta-node-head`);
    await page.mouse.click(head.x + 30, head.y + head.height / 2);
    await focusBoard();
    await page.keyboard.press('Delete');
    const after = await saved((s) => s.filter((x) => x.type === 'timmy-note').length === 1);
    expect(after.filter((x) => x.type === 'timmy-note').map((x) => x.props.text)).toEqual(['pasted from the clipboard of the test']);
    expect(after.filter((x) => x.type === 'arrow' && x.meta?.kind === 'wired')).toHaveLength(0);
    expect(after.filter((x) => x.type === 'arrow' && x.meta?.kind === 'may-use')).toHaveLength(1);
    // one undo brings the note back with its wire
    await page.keyboard.press('Control+z');
    const back = await saved((s) => s.filter((x) => x.type === 'timmy-note').length === 2 && s.some((x) => x.type === 'arrow' && x.meta?.kind === 'wired'));
    expect(back.filter((x) => x.type === 'timmy-note')).toHaveLength(2);
    expect(back.filter((x) => x.type === 'arrow' && x.meta?.kind === 'wired').map((x) => x.meta!.from)).toEqual([wired]);
  });

  it('on a narrow board the dock keeps every button, as its glyph alone, and stays inside the board', async () => {
    await page.setViewportSize({ width: 1040, height: 900 });
    await page.waitForFunction((sel) => { const l = document.querySelector(`${sel} .tx-dock [data-dock="pick"] .tx-dock-label`); return !!l && l.getBoundingClientRect().width <= 2; }, board, { timeout: 15_000 });
    const whole = await boxOf(board);
    const bar = await boxOf(`${board} .tx-dock`);
    expect(bar.x).toBeGreaterThanOrEqual(whole.x);
    expect(bar.x + bar.width).toBeLessThanOrEqual(whole.x + whole.width);
    expect(await page.locator(`${board} .tx-dock button[data-dock]:visible`).evaluateAll((els) => els.map((e) => e.getAttribute('data-dock')))).toEqual(['pick', 'move', 'node', 'note', 'wire', 'branch', 'add', 'harvest', 'ask', 'trace', 'tidy', 'fit']);
    // each still has its name for a screen reader
    expect(await dock('wire').evaluate((e) => (e.textContent || '').trim())).toBe('Wire');
    await shot('21-narrow');
    await page.setViewportSize({ width: 1900, height: 1100 });
  });

  it('the page asked only its own companion, and nothing it loaded failed', () => {
    expect(outside.join('\n')).toBe('');
    expect(problems.join('\n')).toBe('');
  });
});
