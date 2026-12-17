/**
 * Round R26 (the operator's order of 2026-12-17, 01:33: "have the agent prompt text box be malleable and draggable – it's way
 * too small for any prompts over 2 sentences. declutter the UI also … and have hover pop ups over our tool bars"), in a real
 * headless Chromium against the real companion:
 *
 *   1. the prompt box starts at three lines and is as tall as what is typed in it;
 *   2. a very long prompt stops at a share of the window and scrolls, with Send and the conversation still in reach;
 *   3. its top edge sets the height by hand (pointer and keyboard), the height is kept, a double-click gives it back;
 *   4. Float lifts it off the chat: moved by its bar, resized from its corner, over the board, its palette outside it;
 *   5. what was set is kept when the page is opened again, and Dock puts the box back;
 *   6. every tool says what it does, with its key, when the pointer rests on it, and its own `title` is put back after;
 *   7. a tool that is off says why;
 *   8. a press closes the pop-up, the keyboard shows it, Escape closes it, typing is never covered, and a control whose
 *      words only repeat its label gets none;
 *   9. tldraw's own notice is never touched;
 *  10. less on the page: with no model chosen the way on is a button (two of them), and the receipts node says how a
 *      receipt is kept only when there is one.
 *
 * Real: the companion, its routes, the app's bundle, the tldraw SDK (unlicensed here, so its own notice is on the page).
 * Nothing is faked and nothing is sent: no model is chosen, no turn runs, no session is opened.
 * NOT covered here: the footer of the receipts node once there is a receipt (no session is opened in this file).
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser, BrowserContext, Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../scripts/canvas/build-app.mjs';
import { startCompanionServer, type CompanionServer } from '../src/companion/server.js';
import { appRoot } from '../src/companion/timmy-app.js';
import { browserPath, launchBrowser } from './helpers/companion-page-kit.js';

const shots = process.env.TIMMY_MASTER_SHOTS;
const WINDOW = { width: 1440, height: 900 };
const LONG = 'Refactor the billing module so every charge goes through one function. Keep the public API the same and add tests for the three failure paths we saw last week. Then open a session with opencode on the OpenRouter route and have it review the diff. When the review is done, summarise what changed in five lines. Finally, list anything you were not able to verify.';
const KEPT = 'timmy-app:master-composer';

type Box = { x: number; y: number; width: number; height: number };
type Tip = { name: string; text: string; key: string; x: number; y: number; width: number; height: number } | null;

describe.skipIf(!browserPath)('the Master page’s prompt box and pop-ups (no model chosen, nothing sent)', () => {
  const kept = { TIMMY_REPO: process.env.TIMMY_REPO };
  let box = ''; let root = ''; let browser: Browser; let companion: CompanionServer; let origin = ''; let token = '';
  let context: BrowserContext; let page: Page;
  const problems: string[] = [];
  const outside: string[] = [];
  const master = '.ta-page[data-page="master"]';
  const board = '.tx-master-board';
  const input = '.tx-master-input';
  const floated = '.tx-master-composer.is-float';

  /** Opens the app the way `timmy app` does: with its token (a browser reload drops the token by design). */
  const openMaster = async () => {
    await page.goto(`${origin}/app?page=master#t=${token}`);
    await page.waitForSelector(`${master} .tx-master-split`, { timeout: 60_000 });
    await page.waitForSelector(`${board} .tx-master-agent`, { timeout: 60_000 });
    await page.waitForSelector(`${board} .tx-dock`, { timeout: 60_000 });
    await page.waitForFunction((sel) => { const el = document.querySelector(sel) as HTMLTextAreaElement | null; return !!el && !el.disabled; }, input, { timeout: 30_000 });
  };
  const at = async (sel: string): Promise<Box> => (await page.locator(sel).first().boundingBox())!;
  const centre = (b: Box) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
  const shot = async (name: string) => { if (shots) { mkdirSync(shots, { recursive: true }); await page.screenshot({ path: join(shots, `${name}.png`) }); } };
  const dock = (id: string) => page.locator(`${board} .tx-dock [data-dock="${id}"]`);
  const heightOf = () => page.locator(input).evaluate((el) => (el as HTMLElement).clientHeight);
  const needOf = () => page.locator(input).evaluate((el) => (el as HTMLElement).scrollHeight);
  const keptShape = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key) || '{}'), KEPT);
  /** The words typed in, and the box grown (or shrunk) to them. */
  const write = async (words: string) => { await page.locator(input).fill(words); await page.waitForTimeout(150); };
  const drag = async (from: { x: number; y: number }, dx: number, dy: number) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(150);
  };
  const tipNow = (): Promise<Tip> => page.evaluate(() => {
    const t = document.querySelector('.ta-tip.is-on');
    if (!t) return null;
    const r = t.getBoundingClientRect();
    const words = (q: string) => (t.querySelector(q)?.textContent || '').trim();
    return { name: words('.ta-tip-name'), text: words('.ta-tip-text'), key: words('.ta-tip-key'), x: r.x, y: r.y, width: r.width, height: r.height };
  });
  /** The pop-up, once it is up (it waits a moment before it shows). */
  const tipUp = async (): Promise<NonNullable<Tip>> => { await page.waitForSelector('.ta-tip.is-on', { timeout: 5_000 }); return (await tipNow())!; };
  /** The pop-up there is after longer than one takes to show: null when there is none (a failure then shows the one there was). */
  const lateTip = async (): Promise<Tip> => { await page.waitForTimeout(500); return tipNow(); };
  const away = async () => { await page.mouse.move(720, 420); await page.waitForTimeout(120); };

  beforeAll(async () => {
    if (!existsSync(join(appRoot(), 'dist', 'app.js'))) await buildApp();
    browser = await launchBrowser();
    box = mkdtempSync(join(tmpdir(), 'r26-master-prompt-'));
    root = join(box, 'project');
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, 'README.md'), '# a project\n');
    const env = { TIMMY_HOME: process.env.TIMMY_HOME, TIMMY_SETTINGS_DIR: process.env.TIMMY_SETTINGS_DIR, PATH: process.env.PATH };
    process.env.TIMMY_REPO = root;
    companion = await startCompanionServer(0, { chatEnv: env, workspace: { env } });
    origin = `http://127.0.0.1:${companion.port}`;
    token = /#t=([0-9a-f]{64})$/.exec(companion.url)![1];
    context = await browser.newContext({ viewport: WINDOW });
    await context.route('**/*', (route) => { const u = new URL(route.request().url()); if (u.origin === origin || u.protocol === 'about:') return route.continue(); outside.push(u.href); return route.abort(); });
    await context.addInitScript(() => { document.addEventListener('securitypolicyviolation', (e) => console.error(`CSP ${e.effectiveDirective} ${e.blockedURI}`)); });
    page = await context.newPage();
    page.on('pageerror', (e) => problems.push(`pageerror ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') problems.push(`console ${m.text()}`); });
    await openMaster();
  }, 600_000);
  afterAll(async () => {
    await companion?.shutdown();
    await browser?.close();
    for (const [k, v] of Object.entries(kept)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    if (box) rmSync(box, { recursive: true, force: true });
  });

  it('1. the prompt box starts at three lines and is as tall as a five-sentence prompt', async () => {
    await shot('prompt-1-open');
    const empty = await heightOf();
    expect(empty, 'three lines of 13 px text').toBeGreaterThanOrEqual(60);
    // its hint is on two lines of its own, not one line wrapped where the box happens to end
    expect((await page.locator(input).getAttribute('placeholder'))!.split('\n')).toEqual(['Message Timmy…', '/ skills   @ integrations   + harness']);
    await write(LONG);
    const [h, need] = [await heightOf(), await needOf()];
    expect(h, 'the box is as tall as its words').toBeGreaterThanOrEqual(need - 1);
    expect(h, 'and taller than it was').toBeGreaterThan(empty + 60);
    await shot('prompt-2-long');
    // with the words taken out it is three lines again
    await write('');
    expect(await heightOf()).toBe(empty);
  });

  it('2. a very long prompt stops at a share of the window and scrolls; Send and the conversation stay in reach', async () => {
    await write(Array.from({ length: 60 }, (_, i) => `Line ${i + 1} of a long brief.`).join('\n'));
    const cap = Math.max(140, Math.round(WINDOW.height * 0.42));
    const [h, need] = [await heightOf(), await needOf()];
    expect(h, 'the box’s height').toBeLessThanOrEqual(cap + 1);
    expect(h, 'the box takes the room it is allowed').toBeGreaterThanOrEqual(cap - 24);
    expect(need, 'the rest scrolls inside it').toBeGreaterThan(h);
    const send = await at(`${master} .tx-master-composer .ta-send`);
    expect(send.y, 'Send is on the page').toBeGreaterThanOrEqual(0);
    expect(send.y + send.height).toBeLessThanOrEqual(WINDOW.height);
    expect((await at(`${master} .tx-master-lines`)).height, 'the conversation keeps room').toBeGreaterThan(120);
    await write(LONG);
  });

  it('3. the top edge sets the height by hand, it is kept, and a double-click gives it back', async () => {
    const grip = '[data-master="prompt-grip"]';
    const auto = await heightOf();
    await drag(centre(await at(grip)), 0, -150);
    const tall = await heightOf();
    expect(Math.abs(tall - auto - 150), `dragged up 150 px: ${auto} → ${tall}`).toBeLessThanOrEqual(14);
    expect((await keptShape()).h, 'kept in this browser').toBe(tall);
    await page.locator(grip).dblclick();
    await page.waitForFunction(([sel, want]) => (document.querySelector(sel as string) as HTMLElement).clientHeight === want, [input, auto] as const, { timeout: 5_000 });
    expect((await keptShape()).h ?? null).toBeNull();
    // by keyboard: the edge is a separator a person can tab to; the arrows move it 24 px, Home gives the height back
    await page.locator(grip).focus();
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await page.waitForTimeout(120);
    expect(await heightOf()).toBe(auto + 48);
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(120);
    expect(await heightOf()).toBe(auto + 24);
    await page.keyboard.press('Home');
    await page.waitForTimeout(120);
    expect(await heightOf()).toBe(auto);
  });

  it('4. Float lifts it off the chat: it moves by its bar, resizes from its corner, and stands over the board', async () => {
    await page.locator('[data-master="prompt-float"]').click();
    await page.waitForSelector(floated);
    const first = await at(floated);
    expect(await page.locator(input).inputValue(), 'its words came with it').toBe(LONG);
    expect(await page.evaluate((sel) => document.activeElement === document.querySelector(sel), input), 'the caret is in it').toBe(true);
    expect(await page.locator(`${master} .tx-master-composer-away`).innerText()).toContain('The prompt box is floating.');

    const bar = await at('[data-master="prompt-bar"]');
    await drag({ x: bar.x + 60, y: bar.y + bar.height / 2 }, 260, -330);
    const moved = await at(floated);
    expect(Math.abs(moved.x - first.x - 260), `moved right: ${first.x} → ${moved.x}`).toBeLessThanOrEqual(3);
    expect(Math.abs(moved.y - first.y + 330), `moved up: ${first.y} → ${moved.y}`).toBeLessThanOrEqual(3);
    // over the board, with nothing of the page on top of it
    const whole = await at(board);
    expect(moved.x).toBeGreaterThanOrEqual(whole.x);
    expect(moved.x + moved.width).toBeLessThanOrEqual(whole.x + whole.width + 1);
    const onTop = await page.evaluate((sel) => {
      const el = document.querySelector(sel)!; const r = el.getBoundingClientRect();
      return [[r.left + 20, r.top + 50], [r.right - 30, r.top + 50], [r.left + r.width / 2, r.bottom - 40]].every(([x, y]) => el.contains(document.elementFromPoint(x, y)));
    }, floated);
    expect(onTop, 'the floated box is the topmost thing where it stands').toBe(true);
    await shot('prompt-3-floating');

    const h0 = await heightOf();
    const corner = await at('[data-master="prompt-corner"]');
    await drag({ x: corner.x + 9, y: corner.y + 9 }, 120, 90);
    const sized = await at(floated);
    expect(Math.abs(sized.width - moved.width - 120), `wider: ${moved.width} → ${sized.width}`).toBeLessThanOrEqual(3);
    expect(Math.abs((await heightOf()) - h0 - 90), 'taller by the same drag').toBeLessThanOrEqual(3);
    // "Auto height" is offered once the height was set by hand, and gives it back
    await page.locator('[data-master="prompt-auto"]').click();
    await page.waitForFunction((sel) => { const el = document.querySelector(sel) as HTMLElement; return el.clientHeight >= el.scrollHeight - 1 && el.clientHeight <= el.scrollHeight + 1; }, input, { timeout: 5_000 });
    expect(await page.locator('[data-master="prompt-auto"]').count()).toBe(0);

    // by keyboard: the bar takes the focus, and the arrows move the box 24 px
    const before = await at(floated);
    await page.locator('[data-master="prompt-bar"]').focus();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(120);
    const nudged = await at(floated);
    expect(Math.round(nudged.x - before.x)).toBe(-24);
    expect(Math.round(nudged.y - before.y)).toBe(24);

    // its palette opens outside it, so the box does not jump under the pointer
    await write('/');
    await page.waitForSelector(`${floated} .tx-master-palette`);
    const [pal, boxNow] = [await at(`${floated} .tx-master-palette`), await at(floated)];
    expect(boxNow.y, 'the box stood still').toBe(nudged.y);
    expect(pal.y + pal.height <= boxNow.y + 1 || pal.y >= boxNow.y + boxNow.height - 1, `the palette (${Math.round(pal.y)}–${Math.round(pal.y + pal.height)}) is outside the box (${Math.round(boxNow.y)}–${Math.round(boxNow.y + boxNow.height)})`).toBe(true);
    await write(LONG);
  });

  it('5. what was set is kept when the page is opened again, and Dock puts the box back', async () => {
    const left = await at(floated);
    await page.goto('about:blank');
    await openMaster();
    await page.waitForSelector(floated);
    const again = await at(floated);
    expect([Math.round(again.x), Math.round(again.y), Math.round(again.width)]).toEqual([Math.round(left.x), Math.round(left.y), Math.round(left.width)]);
    // from the chat pane, where the box was
    await page.locator('[data-master="prompt-dock-here"]').click();
    await page.waitForSelector(`${master} .tx-master-composer[data-composer="docked"]`);
    expect(await page.locator(floated).count()).toBe(0);
    expect(await page.locator(`${master} .tx-master-composer-away`).count()).toBe(0);
    // floated again it is where it was left; its own Dock button, and a double-click on its bar, put it back too
    await page.locator('[data-master="prompt-float"]').click();
    await page.waitForSelector(floated);
    expect(Math.round((await at(floated)).x)).toBe(Math.round(left.x));
    await page.locator('[data-master="prompt-dock"]').click();
    await page.waitForSelector(`${master} .tx-master-composer[data-composer="docked"]`);
    await page.locator('[data-master="prompt-float"]').click();
    await page.waitForSelector(floated);
    const bar = await at('[data-master="prompt-bar"]');
    await page.mouse.dblclick(bar.x + 80, bar.y + bar.height / 2);
    await page.waitForSelector(`${master} .tx-master-composer[data-composer="docked"]`);
    expect((await keptShape()).float).toBe(false);
  });

  it('6. every tool says what it does, with its key, when the pointer rests on it; its own title is put back after', async () => {
    await away();
    await dock('move').hover();
    const tip = await tipUp();
    expect(tip).toMatchObject({ name: 'Move', text: 'Drag the board itself.', key: 'H' });
    expect(await page.locator('#ta-tip').getAttribute('role')).toBe('tooltip');
    // while it shows, the browser's own late tip is held back, and the tool is described by the pop-up
    expect(await dock('move').getAttribute('title')).toBeNull();
    expect(await dock('move').getAttribute('aria-describedby')).toBe('ta-tip');
    // it is on the page, clear of the tool it is for
    const tool = await at(`${board} .tx-dock [data-dock="move"]`);
    expect(tip.x).toBeGreaterThanOrEqual(0);
    expect(tip.x + tip.width).toBeLessThanOrEqual(WINDOW.width);
    expect(tip.y + tip.height <= tool.y + 1 || tip.y >= tool.y + tool.height - 1, 'the pop-up does not cover its tool').toBe(true);
    await shot('prompt-4-tip');
    await away();
    expect(await lateTip()).toBeNull();
    expect(await dock('move').getAttribute('title')).toBe('Drag the board itself. (H)');
    expect(await dock('move').getAttribute('aria-describedby')).toBeNull();
    // the rest of the tools a person can use with nothing picked
    for (const [id, words, key] of [['pick', /^Pick nodes, move them/, 'V'], ['note', /^Write a note on the board/, 'N'], ['wire', /^Connect two nodes/, 'W'], ['tidy', /^Arrange the nodes around the agent/, ''], ['fit', /^Show every node/, '⇧1']] as const) {
      await dock(id).hover();
      const t = await tipUp();
      expect(t.text, `the pop-up of ${id}`).toMatch(words);
      expect(t.key, `the key of ${id}`).toBe(key);
      await away();
    }
    // the chat's own controls have theirs
    await page.locator('[data-master="prompt-float"]').hover();
    expect((await tipUp()).text).toMatch(/^Float the prompt box/);
    await away();
    await page.locator(`${master} .tx-master-divider`).hover();
    expect((await tipUp()).text).toBe('Drag to resize the chat and the board');
    await away();
    // and the summary's two buttons say where they go: Records opens on this page, Receipts is a page of its own
    await page.locator(`${master} [data-master="records"]`).hover();
    expect((await tipUp()).text).toBe('This page’s own requests to the companion on this computer');
    await away();
    await page.locator(`${master} .ta-tool[data-tool="Receipts"]`).hover();
    expect(await tipUp()).toMatchObject({ name: 'Receipts', text: 'Open Runs & receipts for this project' });
    await away();
  });

  it('7. a tool that is off says why', async () => {
    await write('');
    const add = centre(await at(`${board} .tx-dock [data-dock="add"]`));
    await page.mouse.move(add.x - 2, add.y - 2);
    await page.mouse.move(add.x, add.y);
    const why = await tipUp();
    expect(why.text).toMatch(/^Pick one or more notes first/);
    expect(why.key, 'no key is offered for a tool that is off').toBe('');
    expect(await dock('add').getAttribute('title'), 'a disabled tool keeps its title').toMatch(/^Pick one or more notes first/);
    await shot('prompt-5-tip-off');
    await away();
    expect(await lateTip()).toBeNull();
    // Send, with nothing typed
    const send = centre(await at(`${master} .tx-master-composer .ta-send`));
    await page.mouse.move(send.x - 2, send.y - 2);
    await page.mouse.move(send.x, send.y);
    expect((await tipUp()).text).toBe('Type a message first');
    await away();
  });

  it('8. a press closes it, the keyboard shows it, Escape closes it, and typing is never covered', async () => {
    await dock('fit').hover();
    await tipUp();
    await dock('fit').click();
    expect(await lateTip(), 'no pop-up after the press, with the pointer still on the tool').toBeNull();
    expect(await dock('fit').getAttribute('title')).toBe('Show every node. (⇧1)');
    await away();
    // Tab from the prompt box reaches Float, and its pop-up shows without a pointer
    // (with no model chosen, the first stop after the box is the way on; Float is the next)
    await page.locator(input).focus();
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-master'))).toBe('choose-model-line');
    expect((await tipUp()).text).toBe('Open Models & accounts to choose where the model runs');
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-master'))).toBe('prompt-float');
    await page.waitForFunction(() => /^Float the prompt box/.test(document.querySelector('.ta-tip.is-on .ta-tip-text')?.textContent || ''), null, { timeout: 5_000 });
    expect(await page.locator('[data-master="prompt-float"]').getAttribute('title'), 'a focused control keeps its title').toMatch(/^Float the prompt box/);
    await page.keyboard.press('Escape');
    expect(await lateTip()).toBeNull();
    // the box a person types in
    await page.locator(input).hover();
    expect(await lateTip()).toBeNull();
    // a control whose words only repeat what it shows gets none; one that says where it goes has it beside the menu
    await page.locator('.ta-rail [data-nav="logs"]').hover();
    expect(await lateTip(), 'Logs: its title is its label').toBeNull();
    await page.locator('.ta-rail [data-nav="models"]').hover();
    const beside = await tipUp();
    expect(beside.text).toMatch(/Models & accounts/);
    const item = await at('.ta-rail [data-nav="models"]');
    expect(beside.x, 'beside its item of the menu, not over it').toBeGreaterThanOrEqual(item.x + item.width);
    expect(beside.y + beside.height > item.y && beside.y < item.y + item.height, 'level with its item').toBe(true);
    await away();
  });

  it('9. tldraw’s own notice is never touched: hovered, its title is still on it and no pop-up of Timmy’s shows', async () => {
    // (unlicensed in a test, so tldraw draws its notice; where it draws none, an element of the same class stands in for it
    // and the file says so)
    let standIn = false;
    if (!(await page.locator(`${board} [class*="tl-watermark"]`).count())) {
      standIn = true;
      await page.evaluate((sel) => { const a = document.createElement('a'); a.className = 'tl-watermark_SEE-LICENSE'; a.title = 'A STAND-IN for tldraw’s notice (this test’s own element)'; a.textContent = 'stand-in'; a.style.cssText = 'position:absolute;right:8px;bottom:8px;z-index:5'; document.querySelector(sel)!.appendChild(a); }, board);
    }
    const notice = page.locator(`${board} [class*="tl-watermark"]`).first();
    const titled = page.locator(`${board} [class*="tl-watermark"][title], ${board} [class*="tl-watermark"] [title]`).first();
    const before = (await titled.count()) ? await titled.getAttribute('title') : null;
    const spot = centre((await notice.boundingBox())!);
    await page.mouse.move(spot.x - 2, spot.y - 2);
    await page.mouse.move(spot.x, spot.y);
    const chain = await page.evaluate(([x, y]) => { const out: string[] = []; for (let n = document.elementFromPoint(x, y) as Element | null; n && out.length < 12; n = n.parentElement) out.push(`${n.tagName.toLowerCase()}.${String(n.className).slice(0, 40)}${n.hasAttribute('title') ? ` [title=${n.getAttribute('title')!.slice(0, 30)}]` : ''}`); return out.join(' < '); }, [spot.x, spot.y] as const);
    expect(await lateTip(), `no pop-up of Timmy’s over ${standIn ? 'the STAND-IN notice' : 'tldraw’s notice'} (under the pointer: ${chain})`).toBeNull();
    if (before !== null) expect(await titled.getAttribute('title')).toBe(before);
    expect(await notice.isVisible()).toBe(true);
    if (standIn) await page.evaluate(() => document.querySelector('.tl-watermark_SEE-LICENSE')?.remove());
    await away();
  });

  it('10. less on the page: with no model chosen the way on is a button, and the receipts node keeps its footer for a receipt', async () => {
    // the greeting says the three signs once (in the prompt box), and offers the way on as a button
    const hello = page.locator(`${master} .tx-master-line.is-hello`);
    expect((await hello.innerText()).replace(/\s+/g, ' ')).toBe('T No model is chosen for this project yet. Choose a model');
    // the agent's empty log says how it fills, in two sentences; the receipts node has no footer under an empty list
    expect((await page.locator(`${board} .tx-master-agent`).innerText()).replace(/\s+/g, ' ')).toContain('No step of the agent is in the project’s log yet. Send a message: each step of the turn is listed here as it happens.');
    expect(await page.locator(`${board} .tx-master-log .tx-master-log-none`).innerText()).toContain('No session receipt in this project yet.');
    expect(await page.locator(`${board} .tx-master-log .tx-master-log-foot`).count()).toBe(0);
    // the button goes to Models & accounts (what /model does)
    await page.locator('[data-master="choose-model"]').click();
    await page.waitForSelector('.ta-page[data-page="models"]', { timeout: 30_000 });
    await page.locator('.ta-rail [data-nav="master"]').click();
    await page.waitForSelector(`${board} .tx-master-agent`, { timeout: 60_000 });
    // the line under the prompt box is the same way on, for when the greeting has scrolled away
    const line = page.locator(`${master} .tx-master-composer-row .ta-route [data-master="choose-model-line"]`);
    expect((await line.innerText()).replace(/\s+/g, ' ')).toBe('no model chosen · choose one');
    const [row, lineBox, send] = [await at(`${master} .tx-master-composer-row`), (await line.boundingBox())!, await at(`${master} .tx-master-composer .ta-send`)];
    expect(lineBox.x + lineBox.width, 'the line ends before Float and Send').toBeLessThanOrEqual(send.x);
    expect(lineBox.x).toBeGreaterThanOrEqual(row.x);
    await line.click();
    await page.waitForSelector('.ta-page[data-page="models"]', { timeout: 30_000 });
    await page.locator('.ta-rail [data-nav="master"]').click();
    await page.waitForSelector(`${board} .tx-master-agent`, { timeout: 60_000 });
    await shot('prompt-6-less');
  });

  it('the page asked only its own companion, and nothing it loaded failed', () => {
    expect(outside.join('\n')).toBe('');
    expect(problems.join('\n')).toBe('');
  });
});
