/**
 * The Master board's Move tool moves the board from anywhere on it, in a real headless Chromium against the real companion.
 *
 * Found on 2026-12-10, after the same was found on the Workspace (tests/timmy-app-workspace-hand-browser.test.ts): with Move
 * chosen, a drag that began over a node's list (the log's rows, a pane's rows) did nothing, because the list keeps the
 * pointer for its own scrolling and selecting; a drag that began anywhere else moved the board. Now, while Move is the
 * tool, what is on the board does not take the pointer; with Pick it does, as before.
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

const ROWS = '.tx-master-board .tl-shape .tx-master-log-rows';
const DRAG = 60;

describe.skipIf(!browserPath)('the Master board\'s Move tool moves the board from anywhere on it (reduced motion, so a drag ends where it is let go; a FAKE model that is never asked)', () => {
  const kept = { TIMMY_REPO: process.env.TIMMY_REPO };
  let box = ''; let browser: Browser; let companion: CompanionServer; let ollama: FakeOllama; let origin = ''; let token = '';
  const opened: BrowserContext[] = [];

  beforeAll(async () => {
    if (!existsSync(join(appRoot(), 'dist', 'app.js'))) await buildApp();
    browser = await launchBrowser();
    box = mkdtempSync(join(tmpdir(), 'master-move-'));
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
  const openMaster = async (): Promise<{ page: Page; problems: string[] }> => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    opened.push(context);
    const page = await context.newPage();
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(`pageerror ${e.message}`));
    await page.goto(`${origin}/app?page=master#t=${token}`);
    await page.waitForSelector(ROWS, { timeout: 60_000 });
    await page.waitForTimeout(600);
    return { page, problems };
  };
  /** A point over the log's rows that is the topmost thing there, and where the log's node is now. */
  const overTheRows = (page: Page) => page.evaluate((sel) => {
    const e = document.querySelector(sel)!;
    const r = e.getBoundingClientRect();
    for (const [fx, fy] of [[0.5, 0.5], [0.3, 0.3], [0.7, 0.7], [0.5, 0.2], [0.5, 0.8]]) {
      const x = r.left + r.width * fx; const y = r.top + r.height * fy;
      const top = document.elementFromPoint(x, y);
      if (top && (top === e || e.contains(top))) return { x, y, nodeX: e.closest('.tl-shape')!.getBoundingClientRect().left };
    }
    return null;
  }, ROWS);
  const nodeX = (page: Page) => page.evaluate((sel) => document.querySelector(sel)!.closest('.tl-shape')!.getBoundingClientRect().left, ROWS);
  /** How far the log's node moved on screen when the pointer was dragged left from over its rows, with a tool of the dock. */
  const dragFromTheRows = async (page: Page, dock: 'move' | 'pick'): Promise<number> => {
    const from = await overTheRows(page);
    expect(from, 'a point over the log\'s rows').not.toBeNull();
    await page.click(`[data-dock="${dock}"]`);
    await drawn(page);
    await page.mouse.move(from!.x, from!.y);
    await page.mouse.down();
    await page.mouse.move(from!.x - DRAG, from!.y, { steps: 5 });
    await page.mouse.up();
    await drawn(page);
    return await nodeX(page) - from!.nodeX;
  };

  it('with Move, a drag that begins over the log\'s rows moves the board by the drag', async () => {
    const { page, problems } = await openMaster();
    const moved = await dragFromTheRows(page, 'move');
    expect(Math.abs(moved + DRAG), `a drag of ${DRAG} px to the left that began over the log's rows moved the log by ${moved} px`).toBeLessThan(3);
    expect(problems).toEqual([]);
  }, 120_000);

  it('with Pick, the log\'s rows keep the pointer: a drag over them does not move the board', async () => {
    const { page, problems } = await openMaster();
    expect(await dragFromTheRows(page, 'pick')).toBe(0);
    expect(problems).toEqual([]);
  }, 120_000);
});
