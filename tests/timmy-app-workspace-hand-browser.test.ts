/**
 * The Workspace's Hand tool moves the view from anywhere on the desk, in a real headless Chromium against the real companion.
 *
 * Found on 2026-12-10 while following a failure of tests/timmy-app-g-browser.test.ts that came in 2 of 5 runs of many files
 * side by side ("Cannot read properties of null (reading 'x')": the card that test pans to never came into the stage). With
 * the Hand tool, a drag that began over a card's body or a Rive component's face did nothing: those keep the pointer for
 * their own controls, so tldraw never saw the drag. A drag that began on the bare desk, a card's header or a note panned.
 * That test drags from two fixed points of the stage; whenever one of them lay over a card's body, the view stopped there.
 *
 * Now, while the Hand is the tool, what is on the desk does not take the pointer; with Arrange it does, as before.
 *
 * (That failure had a second cause, found on 2026-12-12 and corrected in that test: the card it panned to was whichever
 * card came last in the page, and one of the seven lies below the rows the view is on, out of reach of a drag along them.)
 *
 * Real: the companion, its routes, the app's bundle, tldraw. FAKE, labelled: the model, a scripted stand-in for Ollama
 * (tests/fixtures/fake-ollama-chat.ts) that is only listed here, never asked.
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
import { startFakeOllama, type FakeOllama } from './fixtures/fake-ollama-chat.js';

/** What a drag can begin over, on the first desk: the selector of the part, and what it is called. */
const OVER = [
  ['.tl-shape[data-shape-type="timmy-rive"] .tr-face', 'a Rive component\'s face'],
  ['.tl-shape[data-shape-type="timmy-card"] .ta-desk-card-body', 'a card\'s body'],
  ['.tl-shape[data-shape-type="timmy-card"] .ta-desk-card-head', 'a card\'s header'],
] as const;
const DRAG = 80;

describe.skipIf(!browserPath)('the Workspace\'s Hand tool moves the view from anywhere on the desk (reduced motion, so a drag ends where it is let go; a FAKE model that is never asked)', () => {
  const kept = { TIMMY_REPO: process.env.TIMMY_REPO };
  let box = ''; let browser: Browser; let companion: CompanionServer; let ollama: FakeOllama; let origin = ''; let token = '';
  const opened: BrowserContext[] = [];

  beforeAll(async () => {
    if (!existsSync(join(appRoot(), 'dist', 'app.js'))) await buildApp();
    browser = await launchBrowser();
    box = mkdtempSync(join(tmpdir(), 'workspace-hand-'));
    const root = join(box, 'project');
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, 'README.md'), '# a project\n');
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

  const drawn = (page: Page) => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 60)))));
  const tool = async (page: Page, label: string) => { await page.click(`[data-tool="${label}"]`); await drawn(page); };
  /** The Workspace zoomed in to its closest view, so the desk is wider than the stage and the view can move. */
  const openZoomedIn = async (): Promise<{ page: Page; problems: string[] }> => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    opened.push(context);
    const page = await context.newPage();
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(`pageerror ${e.message}`));
    await page.goto(`${origin}/app?page=canvas#t=${token}`);
    await page.waitForSelector('[data-tool="Import"]:not([disabled])', { timeout: 60_000 });
    await page.waitForTimeout(400);
    await tool(page, 'Fit workspace');
    for (let i = 0; i < 3; i++) await tool(page, 'Zoom in');
    return { page, problems };
  };
  /** A point over a part that is the topmost thing there (not under a panel that floats on the stage), with the shape it is in. */
  const pointOver = (page: Page, selector: string) => page.evaluate((sel) => {
    const stage = document.querySelector('.ta-stage .tl-container')!.getBoundingClientRect();
    for (const e of document.querySelectorAll(sel)) {
      const r = e.getBoundingClientRect();
      for (const [fx, fy] of [[0.5, 0.5], [0.3, 0.6], [0.7, 0.4], [0.5, 0.8]]) {
        const x = r.left + r.width * fx; const y = r.top + r.height * fy;
        if (x < stage.left + 120 || x > stage.right - 20 || y < stage.top + 20 || y > stage.bottom - 20) continue;
        const top = document.elementFromPoint(x, y);
        if (top && (top === e || e.contains(top))) { const s = e.closest('.tl-shape')!.getBoundingClientRect(); return { x, y, shapeX: s.left }; }
      }
    }
    return null;
  }, selector);
  /**
   * How far the shape under the point moved on screen when the pointer was dragged left from it with a tool. (The point is
   * found with Arrange, while the part takes the pointer and so can be asked for by its place.)
   */
  const dragFrom = async (page: Page, selector: string, with_: 'Hand' | 'Arrange'): Promise<number> => {
    await tool(page, 'Arrange');
    const from = await pointOver(page, selector);
    expect(from, `a point over ${selector} in the stage`).not.toBeNull();
    await tool(page, with_);
    await page.mouse.move(from!.x, from!.y);
    await page.mouse.down();
    await page.mouse.move(from!.x - DRAG, from!.y, { steps: 5 });
    await page.mouse.up();
    await drawn(page);
    // the same shape, wherever it is now (its part under the point has moved with it)
    const now = await page.evaluate(([sel, x, y]) => {
      for (const e of document.querySelectorAll(sel as string)) { const r = e.getBoundingClientRect(); if ((x as number) - 400 < r.right && (x as number) + 400 > r.left && (y as number) >= r.top - 1 && (y as number) <= r.bottom + 1) return e.closest('.tl-shape')!.getBoundingClientRect().left; }
      return null;
    }, [selector, from!.x, from!.y] as const);
    expect(now, `the shape of ${selector} is still drawn`).not.toBeNull();
    return now! - from!.shapeX;
  };

  it('with the Hand, a drag that begins over a Rive face, a card\'s body or a card\'s header moves the view by the drag', async () => {
    const { page, problems } = await openZoomedIn();
    for (const [selector, name] of OVER) {
      const moved = await dragFrom(page, selector, 'Hand');
      expect(Math.abs(moved + DRAG), `a drag of ${DRAG} px to the left that began over ${name} moved what is under it by ${moved} px`).toBeLessThan(3);
    }
    expect(problems).toEqual([]);
  }, 180_000);

  it('with Arrange, a card\'s body and a Rive face keep the pointer for their own controls: a drag over them does not move the view', async () => {
    const { page, problems } = await openZoomedIn();
    for (const [selector, name] of OVER.slice(0, 2)) {
      const moved = await dragFrom(page, selector, 'Arrange');
      expect(moved, `a drag that began over ${name}, with Arrange`).toBe(0);
    }
    expect(problems).toEqual([]);
  }, 180_000);
});
