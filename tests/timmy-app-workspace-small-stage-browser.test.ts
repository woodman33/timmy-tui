/**
 * The Workspace's board when its stage has no room (hidden, collapsed, or not laid out yet), in a real headless Chromium
 * against the real companion.
 *
 * Found on 2026-12-10 in GitHub's runs of the full suite (twice in five runs): a page error, "At camera.x: Expected a
 * number, got NaN". The desk is held in view by tldraw's camera constraints: a fit zoom, with 24 px of padding (12 on a
 * phone). With a stage no taller or wider than twice the padding there is nothing to fit into: tldraw's fit zoom is 0, its
 * camera arithmetic divides by it, and its store refuses the NaN camera with an uncaught error. When that happens as the
 * board mounts, the board never gets its tools (the first of the two runs showed exactly that). Which event made the stage
 * that small on the runner is not known; a stage of 48 px shows it every time, so that is what these cases do.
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

const WINDOW = { width: 1440, height: 900 };
/** A rule that leaves the Workspace's stage this tall, whatever the page's own layout says. */
const squeeze = (height: string) => `.ta-page[data-page="canvas"] .ta-stage { flex: none !important; min-height: 0 !important; height: ${height} !important; }`;

describe.skipIf(!browserPath)('the Workspace\'s board on a stage with no room: no error, and the same board when the room is back (a FAKE model that is never asked)', () => {
  const kept = { TIMMY_REPO: process.env.TIMMY_REPO };
  let box = ''; let browser: Browser; let companion: CompanionServer; let ollama: FakeOllama; let origin = ''; let token = '';
  const opened: BrowserContext[] = [];

  /** A window on the app, with the page errors it raises. */
  const open = async (at: string): Promise<{ page: Page; problems: string[] }> => {
    const context = await browser.newContext({ viewport: WINDOW });
    opened.push(context);
    const page = await context.newPage();
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(`pageerror ${e.message}`));
    await page.goto(`${origin}/app?page=${at}#t=${token}`);
    return { page, problems };
  };
  const style = (page: Page, css: string | null) => page.evaluate((text) => {
    const old = document.getElementById('test-squeeze');
    if (old) old.remove();
    if (text === null) return;
    const s = document.createElement('style'); s.id = 'test-squeeze'; s.textContent = text; document.head.appendChild(s);
  }, css);
  /** tldraw reads its container's size when the browser reports a resize: two frames and a moment cover it. */
  const settle = (page: Page) => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 250)))));
  const ready = (page: Page) => page.waitForSelector('[data-tool="Import"]:not([disabled])', { timeout: 60_000 });
  /** Where the desk's edge is drawn, to the pixel: it moves and scales with the camera, so it says where the camera is. */
  const desk = async (page: Page) => { const b = (await page.locator('.ta-stage .ta-desk').first().boundingBox())!; return [b.x, b.y, b.width, b.height].map((n) => Math.round(n)); };
  const stage = async (page: Page) => (await page.locator('.ta-stage').first().boundingBox())!;

  beforeAll(async () => {
    if (!existsSync(join(appRoot(), 'dist', 'app.js'))) await buildApp();
    browser = await launchBrowser();
    box = mkdtempSync(join(tmpdir(), 'workspace-small-stage-'));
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

  it('the stage loses its room after the board is up, and gets it back: no page error, and the desk is where it was', async () => {
    const { page, problems } = await open('canvas');
    await ready(page);
    await settle(page);
    const before = await desk(page);
    const roomy = await stage(page);
    expect(roomy.height).toBeGreaterThan(300);
    // 48 px is twice the desk's padding: the tallest stage with nothing left to fit into. Then less, then none at all.
    for (const height of ['48px', '20px', '0px']) {
      await style(page, squeeze(height));
      await settle(page);
      expect((await stage(page)).height, `the stage is ${height} tall`).toBeLessThanOrEqual(50);
      expect(problems, `with a stage ${height} tall`).toEqual([]);
    }
    // hidden outright, as a page that is not the one in view
    await style(page, '.ta-page[data-page="canvas"] .ta-stage { display: none !important; }');
    await settle(page);
    expect(problems, 'with the stage hidden').toEqual([]);
    await style(page, null);
    await settle(page);
    expect((await stage(page)).height).toBe(roomy.height);
    expect(problems, 'with the room back').toEqual([]);
    expect(await desk(page), 'the desk is drawn where it was before the stage lost its room').toEqual(before);
    expect(await page.locator('[data-tool="Import"]:not([disabled])').count()).toBe(1);
  }, 180_000);

  it('the stage has no room as the board mounts: no page error; with room, the board has its tools and the desk is fitted as on a board that always had room', async () => {
    // what a board that always had room looks like
    const control = await open('canvas');
    await ready(control.page);
    await settle(control.page);
    const fitted = await desk(control.page);
    expect(control.problems).toEqual([]);

    // the same project's board, mounted on a stage 30 px tall: open another page first, squeeze, then go to the Workspace
    const { page, problems } = await open('chat');
    await page.waitForSelector('.ta-page[data-page="chat"]', { timeout: 60_000 });
    await style(page, squeeze('30px'));
    if (await page.locator('.ta-rail-more:not([open]) .ta-rail-item[data-nav="canvas"]').count()) await page.click('.ta-rail-more > summary');
    await page.click('.ta-rail-item[data-nav="canvas"]');
    await page.waitForSelector('.ta-page[data-page="canvas"] .ta-stage .tl-container', { timeout: 60_000 });
    await settle(page);
    expect((await stage(page)).height).toBeLessThanOrEqual(32);
    expect(problems, 'mounted on a stage with no room').toEqual([]);
    await style(page, null);
    await settle(page);
    await ready(page);
    await settle(page);
    expect(problems, 'with room').toEqual([]);
    expect(await desk(page), 'the desk is fitted as on a board that always had room').toEqual(fitted);
  }, 180_000);
});
