/**
 * A phone-wide window: no page of the app is wider than the window. A real headless Chromium against the real companion.
 *
 * Found on 2026-12-17, while another change was checked at 390 px. With a long project name and a long page title, the top
 * bar's words and its theme switch do not fit side by side. The main column was a grid with one automatic track, and an
 * automatic track is at least as wide as the min-content of its widest row: the top bar. So every row of the column (the
 * top bar, the page, the dock) was that wide (with a 16-letter project name: 416 px on Control Room, 438 on Settings &
 * options, in a 390 px window), and the right edge of all of it was cut off: the theme switch, each panel's border, the
 * end of each line of text. Nothing scrolled, because the app clips what
 * leaves it; "the document does not scroll sideways" held and said nothing. Files, with its short title, fitted.
 *
 * What is pinned here, at 390 px and at 320 px, in a project with a long name, on the pages with the longest titles:
 *  - the top bar, its theme switch, the page and the page's head end inside the window, measured against the window's
 *    width as a number (never against a width the page reports, which a too-wide page can stretch);
 *  - the page does not scroll sideways inside its own wrap;
 *  - the top bar gives way in its words, never in its tools: at 390 px the project's name is cut, with an ellipsis, and
 *    the page's title is whole; at 320 px the name and its stroke step aside and the title has the bar's room, where the
 *    longest title is whole; at 280 px (a folded phone's outer screen) the longest title ends in an ellipsis of its own,
 *    inside the bar.
 *
 * Every measure is taken after the page's fonts are in: the fallback font is narrower, and a bar that fits in it says
 * nothing of the bar a person sees.
 *
 * Real: the companion, its routes, the app's bundle. Nothing is faked.
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser, BrowserContext, Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../scripts/canvas/build-app.mjs';
import { appRoot } from '../src/companion/timmy-app.js';
import { startCompanionServer, type CompanionServer } from '../src/companion/server.js';
import { browserPath, launchBrowser } from './helpers/companion-page-kit.js';

/** A project folder's name as long as a person's is: 19 letters, more than the top bar has room for on a phone. */
const PROJECT = 'a-long-project-name';
/** The pages with the longest titles, and two with short ones. */
const PAGES: ReadonlyArray<[id: string, title: string]> = [
  ['settings', 'Settings & options'],
  ['openhands', 'OpenHands sandbox'],
  ['models', 'Models & accounts'],
  ['model-studio', '3D Model Studio'],
  ['control', 'Control Room'],
  ['files', 'Files'],
];

describe.skipIf(!browserPath)('a phone-wide window: no page of the app is wider than the window', () => {
  const kept = { TIMMY_REPO: process.env.TIMMY_REPO };
  let box = ''; let browser: Browser; let companion: CompanionServer; let origin = ''; let token = '';
  const opened: BrowserContext[] = [];

  beforeAll(async () => {
    if (!existsSync(join(appRoot(), 'dist', 'app.js'))) await buildApp();
    browser = await launchBrowser();
    box = mkdtempSync(join(tmpdir(), 'phone-width-'));
    const root = join(box, PROJECT);
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, 'README.md'), '# a project\n');
    process.env.TIMMY_REPO = root;
    const env = { TIMMY_HOME: process.env.TIMMY_HOME!, TIMMY_SETTINGS_DIR: process.env.TIMMY_SETTINGS_DIR };
    companion = await startCompanionServer(0, { chatEnv: env, workspace: { env } });
    origin = `http://127.0.0.1:${companion.port}`;
    token = /#t=([0-9a-f]{64})$/.exec(companion.url)![1];
  }, 600_000);
  afterAll(async () => {
    for (const c of opened) await c.close().catch(() => undefined);
    await companion?.shutdown();
    await browser?.close();
    for (const [k, v] of Object.entries(kept)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    if (box) rmSync(box, { recursive: true, force: true });
  });

  /** The page `id`, drawn, in a phone's window `width` px wide. */
  const open = async (id: string, width: number): Promise<Page> => {
    const ctx = await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true });
    opened.push(ctx);
    const page = await ctx.newPage();
    await page.goto(`${origin}/app?page=${id}#t=${token}`);
    await page.waitForSelector(`.ta-page[data-page="${id}"]`, { timeout: 60_000 });
    await page.waitForSelector('.ta-crumb-page');
    // the interface's own font, loaded and laid out (two frames after the font set settles)
    await page.evaluate(async () => { await document.fonts.ready; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); });
    return page;
  };

  /** Where the column's rows end, in px from the window's left edge; and how the top bar's words gave way. */
  const measure = (page: Page) => page.evaluate(() => {
    const q = (s: string) => document.querySelector(s) as HTMLElement | null;
    const right = (s: string) => { const el = q(s); return el ? Math.round(el.getBoundingClientRect().right * 10) / 10 : null; };
    const wrap = q('.ta-pagewrap')!, root = q('.ta-crumb-root')!, title = q('.ta-crumb-page')!, tools = q('.ta-topbar-tools')!;
    return {
      topbar: right('.ta-topbar'), tools: right('.ta-topbar-tools'), theme: right('.ta-theme'), wrap: right('.ta-pagewrap'), page: right('.ta-page'), head: right('.ta-head'),
      scrollsSideways: wrap.scrollWidth > wrap.clientWidth + 1,
      font: getComputedStyle(title).fontFamily.split(',')[0].trim().replace(/["']/g, ''), fontIn: document.fonts.check(`13px ${getComputedStyle(title).fontFamily}`),
      project: root.textContent, projectCut: root.scrollWidth > root.clientWidth, projectShown: Math.round(root.getBoundingClientRect().width),
      strokeShown: Math.round((q('.ta-crumb-sep') as HTMLElement).getBoundingClientRect().width) > 0,
      title: title.textContent, titleCut: title.scrollWidth > title.clientWidth,
      wordsClearOfTools: title.getBoundingClientRect().right <= tools.getBoundingClientRect().left + 0.5,
    };
  });

  for (const width of [390, 320]) {
    it(`at ${width} px every row of the column ends inside the window, on the pages with the longest titles`, async () => {
      for (const [id, title] of PAGES) {
        const page = await open(id, width);
        const m = await measure(page);
        const at = `${id} at ${width} px`;
        expect(m.title, at).toBe(title);
        expect(m.project, at).toBe(PROJECT);
        expect(m.fontIn, `${at}: measured in the interface's own font (${m.font})`).toBe(true);
        for (const row of ['topbar', 'tools', 'theme', 'wrap', 'page', 'head'] as const) {
          if (m[row] !== null) expect(m[row], `${at}: the ${row} ends inside the window`).toBeLessThanOrEqual(width + 0.5);
        }
        expect(m.scrollsSideways, `${at}: the page does not scroll sideways`).toBe(false);
        expect(m.wordsClearOfTools, `${at}: the bar's words end before its tools`).toBe(true);
        await page.context().close();
      }
    }, 240_000);
  }

  it('at 390 px the project’s name gives way, with an ellipsis, and every page’s title is whole', async () => {
    for (const [id, title] of PAGES) {
      const page = await open(id, 390);
      const m = await measure(page);
      expect(m.projectCut, `${id}: the project's name is cut`).toBe(true);
      expect(m.projectShown, `${id}: some of the name is left to read`).toBeGreaterThanOrEqual(20);
      expect(m.strokeShown, id).toBe(true);
      expect(m.titleCut, `${id}: "${title}" is whole`).toBe(false);
      expect(await page.locator('.ta-crumb-root').evaluate((el) => getComputedStyle(el).textOverflow), id).toBe('ellipsis');
      await page.context().close();
    }
  }, 240_000);

  it('at 320 px the name and its stroke step aside and the longest title is whole; at 280 px it ends in an ellipsis, inside the bar', async () => {
    for (const [id, title] of [PAGES[0], PAGES[5]]) {
      const page = await open(id, 320);
      expect(await measure(page), `${id} at 320 px`).toMatchObject({ projectShown: 0, strokeShown: false, title, titleCut: false, wordsClearOfTools: true });
    }
    const folded = await open('settings', 280);
    const m = await measure(folded);
    expect(m).toMatchObject({ projectShown: 0, strokeShown: false, title: 'Settings & options', titleCut: true, wordsClearOfTools: true });
    expect(await folded.locator('.ta-crumb-page').evaluate((el) => getComputedStyle(el).textOverflow)).toBe('ellipsis');
    for (const row of ['topbar', 'tools', 'theme'] as const) expect(m[row], `at 280 px the ${row} ends inside the window`).toBeLessThanOrEqual(280.5);
  }, 120_000);
});
