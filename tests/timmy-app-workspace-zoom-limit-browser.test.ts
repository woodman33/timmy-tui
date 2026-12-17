/**
 * The Workspace's board on a zoom limit, on a window size where tldraw's end-of-move arithmetic comes out 0 / 0, in a real
 * headless Chromium against the real companion.
 *
 * Found on 2026-12-10 (GitHub's runs of the full suite, twice in five; then a slowed browser here): a page error on the
 * Workspace, "At camera.x: Expected a number, got NaN", the board replaced by tldraw's error screen and its tools left off.
 * tldraw 5.5.2 ends a camera move that has a duration by working the zoom out again from the stage's width; on some stage
 * widths that is one rounding step past a zoom limit. If the move ends in one step (no frame in between) with the camera
 * already exactly on that limit, the focal point tldraw then moves is 0 / 0 (tests/timmy-app-camera-guard.test.ts has the
 * arithmetic). One step is what a busy page gives now and then, and what a reader who asked their system for reduced
 * motion gets every time: so these cases ask for reduced motion, and nothing in them depends on timing.
 *
 * Which sizes: the desk is fitted to the stage's height, so each window height has its own zoom limits. Worked out for the
 * first desk, window heights 700 to 1,000 px and stage widths 1,170 to 1,370 px: the upper limit breaks on 1,439 of the
 * 60,501 sizes (59 of the 301 heights, 3 to 39 widths each), the lower one on 1,565 (66 heights), never both: about one
 * window size in twenty. The cases find such a size by measuring the page, not from that table; the first is 1452 × 894.
 *
 * Before companion/timmy-app/src/camera-guard.js, both cases ended in the page error.
 *
 * Real: the companion, its routes, the app's bundle, tldraw, the file that is imported. FAKE, labelled: the model, a
 * scripted stand-in for Ollama (tests/fixtures/fake-ollama-chat.ts) that is only listed here, never asked; and the app
 * result that is imported, a file and a receipt written by this test, not made by an app.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser, BrowserContext, Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../scripts/canvas/build-app.mjs';
import { startCompanionServer, type CompanionServer } from '../src/companion/server.js';
import { appRoot } from '../src/companion/timmy-app.js';
import { projectId } from '../src/project/index.js';
import { appendReceipt } from '../src/utils/receipts.js';
import { browserPath, launchBrowser } from './helpers/companion-page-kit.js';
import { startFakeOllama, type FakeOllama } from './fixtures/fake-ollama-chat.js';

const WINDOW = { width: 1440, height: 900 };
/** The Workspace's last zoom step (ZOOM_STEPS in companion/timmy-app/src/pages/canvas.jsx): the upper limit is this times the fit. */
const TOP_STEP = 2;
/** How far inside a limit a move of ours ends (ZOOM_MARGIN in companion/timmy-app/src/camera-guard.js). */
const MARGIN = 1e-9;
/**
 * tldraw reads its container's size when the window says it changed, at most every 200 ms: after a resize the page is told
 * once more, with this long before and after, before the stage is asked anything. (The cases themselves act on a page that
 * was opened at its size and never resized; only the search for a size, and a second try after the desk grew, resize.)
 */
const AFTER_RESIZE = 350;
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80" fill="#8ABBE3"/></svg>';
const FILE = 'from-apps/animate/j1/frame.svg';
const sha = (b: string) => createHash('sha256').update(b).digest('hex');

/**
 * tldraw's arithmetic at the end of a move that ends on the limit the camera is on: the zoom worked out again from the
 * stage's width comes back past the limit, and the two zooms' reciprocals are the same number, so the focal point is 0 / 0.
 */
const breaks = (width: number, limit: number): boolean => { const back = width / (width / limit); return back > limit && 1 / back === 1 / limit; };

describe.skipIf(!browserPath)('the Workspace\'s board on a zoom limit, on a window size where tldraw\'s arithmetic is 0 / 0 (reduced motion; a FAKE model that is never asked, a FAKE app result)', () => {
  const kept = { TIMMY_REPO: process.env.TIMMY_REPO };
  let box = ''; let browser: Browser; let companion: CompanionServer; let ollama: FakeOllama; let origin = ''; let token = '';
  const opened: BrowserContext[] = [];

  beforeAll(async () => {
    if (!existsSync(join(appRoot(), 'dist', 'app.js'))) await buildApp();
    browser = await launchBrowser();
    box = mkdtempSync(join(tmpdir(), 'workspace-zoom-limit-'));
    const root = join(box, 'project');
    mkdirSync(join(root, 'from-apps', 'animate', 'j1'), { recursive: true });
    writeFileSync(join(root, 'README.md'), '# a project\n');
    writeFileSync(join(root, FILE), SVG);
    appendReceipt('runs', {
      kind: 'miniapp', subject: 'miniapp · animate · export · succeeded', policy: 'app-initiated', status: 'ok', project: 'project', project_id: projectId(root),
      job: { id: 'j1', kind: 'export', label: 'export', state: 'succeeded' },
      outputs: [{ path: FILE, sha256: sha(SVG), bytes: SVG.length }],
      miniapp: { app: 'animate', title: 'Timmy Animate', revision: null, record_sha256: sha('r'), started_by: 'test', principal: 'operator' },
    }, root);
    ollama = await startFakeOllama({ models: [{ name: 'fake-qwen3:8b', capabilities: ['completion', 'tools'] }], chat: [] });
    const home = process.env.TIMMY_HOME!;
    writeFileSync(join(home, 'setup.json'), JSON.stringify({ version: 1, by: 'test', answers: { chat: 'local', ollama: ollama.host } }));
    writeFileSync(join(home, 'providers.json'), JSON.stringify({ ollama_host: ollama.url }));
    const env = { TIMMY_HOME: home, TIMMY_SETTINGS_DIR: process.env.TIMMY_SETTINGS_DIR, PATH: process.env.PATH };
    process.env.TIMMY_REPO = root;
    companion = await startCompanionServer(0, { chatEnv: env, workspace: { env } });
    origin = `http://127.0.0.1:${companion.port}`;
    token = /#t=([0-9a-f]{64})$/.exec(companion.url)![1];
  }, 600_000);
  afterAll(async () => {
    for (const c of opened) await c.close().catch(() => undefined);
    await companion?.shutdown();
    await ollama?.close();
    await browser?.close();
    for (const [k, v] of Object.entries(kept)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    if (box) rmSync(box, { recursive: true, force: true });
  });

  /** The Workspace in a window of a size, for a reader who asked for reduced motion: every camera move is one step. */
  const open = async (viewport: { width: number; height: number } = WINDOW): Promise<{ page: Page; problems: string[] }> => {
    const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
    opened.push(context);
    const page = await context.newPage();
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(`pageerror ${e.message}`));
    await page.goto(`${origin}/app?page=canvas#t=${token}`);
    await page.waitForSelector('[data-tool="Import"]:not([disabled])', { timeout: 60_000 });
    expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), 'the page is told reduced motion').toBe(true);
    // (the page's own first layout has settled, and tldraw has read the stage it ended with)
    await page.waitForTimeout(AFTER_RESIZE);
    await drawn(page);
    return { page, problems };
  };
  const drawn = (page: Page) => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 60)))));
  /** The camera's zoom as tldraw publishes it on its container, in full. */
  const zoom = (page: Page) => page.evaluate(() => Number((document.querySelector('.ta-stage .tl-container') as HTMLElement).style.getPropertyValue('--tl-zoom')));
  const stageWidth = (page: Page) => page.evaluate(() => document.querySelector('.ta-stage .tl-container')!.getBoundingClientRect().width);
  const tool = async (page: Page, label: string) => { await page.click(`[data-tool="${label}"]`); await drawn(page); };
  const resize = async (page: Page, width: number, height: number) => {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(AFTER_RESIZE);
    await page.evaluate(() => { window.dispatchEvent(new Event('resize')); });
    await page.waitForTimeout(AFTER_RESIZE);
  };
  /** Zoom in, a step a click, up to the limit and no further (the click after that is what the first case is about). */
  const toTheLimit = async (page: Page, limit: number): Promise<number> => {
    for (let i = 0; i < 10 && await zoom(page) < limit; i++) await tool(page, 'Zoom in');
    return zoom(page);
  };
  /**
   * A window size on which the board's upper zoom limit breaks tldraw's arithmetic, found by measuring the page: at each
   * height the fitted desk's zoom is read (the limit is the last zoom step times it), then a stage width that breaks at that
   * limit is looked for, the window set to it, and both read again. The desk is left fitted.
   */
  const sizeThatBreaks = async (page: Page): Promise<{ limit: number; stage: number; width: number; height: number }> => {
    for (let height = WINDOW.height; height > WINDOW.height - 150; height--) {
      await resize(page, WINDOW.width, height);
      await tool(page, 'Fit workspace');
      const limit = TOP_STEP * await zoom(page);
      const beside = WINDOW.width - await stageWidth(page);
      const stage = Array.from({ length: 200 }, (_, i) => WINDOW.width - beside + i).find((w) => breaks(w, limit));
      if (stage === undefined) continue;
      await resize(page, stage + beside, height);
      await tool(page, 'Fit workspace');
      if (await stageWidth(page) === stage && TOP_STEP * await zoom(page) === limit) return { limit, stage, width: stage + beside, height };
    }
    throw new Error('no window size was found on which the upper zoom limit breaks the arithmetic');
  };
  /**
   * The Workspace opened in a window of such a size (found on another page, which is then closed), its desk fitted: this
   * page is never resized, so the stage tldraw knows is the stage that is measured.
   */
  const openWhereItBreaks = async (): Promise<{ page: Page; problems: string[]; size: { limit: number; stage: number; width: number; height: number } }> => {
    const search = await open();
    const size = await sizeThatBreaks(search.page);
    await search.page.context().close();
    const { page, problems } = await open({ width: size.width, height: size.height });
    await tool(page, 'Fit workspace');
    expect(await stageWidth(page), 'the stage of the page opened at that size').toBe(size.stage);
    expect(TOP_STEP * await zoom(page), 'its upper zoom limit').toBe(size.limit);
    expect(breaks(size.stage, size.limit), 'the arithmetic breaks there').toBe(true);
    return { page, problems, size };
  };
  const boardIsUp = async (page: Page, problems: string[], when: string) => {
    expect(problems, when).toEqual([]);
    expect(await page.locator('.ta-stage .tl-error-boundary').count(), `tldraw's error screen, ${when}`).toBe(0);
    expect(await page.locator('[data-tool="Import"]:not([disabled])').count(), `the board's tools, ${when}`).toBe(1);
  };

  it('Zoom in pressed again on the limit: nothing moves, no page error, the board and its tools stay', async () => {
    const { page, problems, size } = await openWhereItBreaks();
    const where = `on a stage ${size.stage} px wide in a window ${size.width} × ${size.height}`;
    expect(await toTheLimit(page, size.limit), 'the camera is exactly on the limit').toBe(size.limit);
    await page.click('[data-tool="Zoom in"]');
    await drawn(page);
    await boardIsUp(page, problems, `after Zoom in on the limit, ${where}`);
    expect(await zoom(page), 'the camera is where it was').toBe(size.limit);
    for (let i = 0; i < 2; i++) await tool(page, 'Zoom in');
    await boardIsUp(page, problems, `after Zoom in on the limit three times, ${where}`);
    // and the camera still answers: out a step, and back
    await tool(page, 'Zoom out');
    expect(await zoom(page)).toBeLessThan(size.limit);
    expect(await toTheLimit(page, size.limit)).toBe(size.limit);
    await boardIsUp(page, problems, 'after zooming out and in again');
  }, 240_000);

  it('an import with the camera already on the limit: the card is brought into view, the move ends a billionth inside the limit, no page error', async () => {
    const first = await openWhereItBreaks();
    const { page, problems } = first;
    const cards = () => page.locator('.tl-shape[data-shape-type="timmy-display"]').count();
    let made = 0; // imports made with the camera on the limit the import's own move ends at
    for (let attempt = 1; attempt <= 6 && !made; attempt++) {
      // (an import can grow the desk, and with it the limits: a later attempt measures the desk as it is then)
      const size = attempt === 1 ? first.size : await sizeThatBreaks(page);
      expect(await toTheLimit(page, size.limit), 'the camera is exactly on the limit').toBe(size.limit);
      const before = await cards();
      await tool(page, 'Import');
      await page.click(`[data-import="${FILE}"]`);
      await expect.poll(async () => problems.length > 0 || await cards() === before + 1, { timeout: 30_000 }).toBe(true);
      await drawn(page); await drawn(page);
      await boardIsUp(page, problems, `after import ${attempt}, on a stage ${size.stage} px wide in a window ${size.width} × ${size.height}`);
      // the card is in view: wholly inside the stage
      const stage = (await page.locator('.ta-stage .tl-container').boundingBox())!;
      const card = (await page.locator('.tl-shape[data-shape-type="timmy-display"]').last().boundingBox())!;
      expect(card, `the card of import ${attempt} is drawn`).not.toBeNull();
      expect([card.x >= stage.x - 1, card.y >= stage.y - 1, card.x + card.width <= stage.x + stage.width + 1, card.y + card.height <= stage.y + stage.height + 1], `the card of import ${attempt} is wholly inside the stage`).toEqual([true, true, true, true]);
      const z = await zoom(page);
      // was the limit still the one measured (the desk did not grow under this import)? Then the move was made on it.
      await tool(page, 'Fit workspace');
      if (TOP_STEP * await zoom(page) !== size.limit) continue;
      made++;
      expect(z, 'the move ends inside the limit').toBeLessThan(size.limit * (1 - MARGIN / 2));
      expect(z, 'by a billionth of it, no more').toBeGreaterThan(size.limit * (1 - MARGIN * 2));
    }
    expect(made, 'an import was made with the camera already on the limit its move ends at').toBe(1);
    await boardIsUp(page, problems, 'at the end');
  }, 480_000);
});
