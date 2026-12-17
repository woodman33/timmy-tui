/**
 * An app's page, and the rail, when the app's folder is not on this computer: in a real headless Chromium against the real
 * companion.
 *
 * Found on 2026-12-17 in a fresh clone (which names no app folder): Image Analysis, Video Breakdown and 3D Model Studio
 * each opened on "<app> cannot start here". A summary band said it a second time ("not available
 * here") beside the project's name, which the rail and the top bar already showed. A third sentence said it in a builder's
 * words ("TIMMY_CARD_LAB_DIR names no folder. The review package sets it to the copy it carries."). Under it stood the
 * integration register's record (owner, revision, date, next step) as the page's content, and the head's one button was
 * "back". The rail gave no sign before the click: four apps, four dead ends.
 *
 * What is pinned here:
 *  - the page says once that the app is not installed, in plain words, then the one step that connects it (the line to
 *    start Timmy with, which a button copies); no summary band, no lone "back" button;
 *  - the register's record is kept, folded under "Build record", and opens by a click or by the keyboard;
 *  - the rail marks an app that cannot open here before the click: in words in the button's name ("… (not installed)") and
 *    in its title (which the pop-up layer shows on hover and on keyboard focus), and for the eye a hollow ring and a muted
 *    title, never colour alone. The words themselves do not fit beside the longest titles (measured: 53 px are free at the
 *    rail's 232 px, 21 at its 200 px; "not installed" at 11 px is 62 px wide). Folded to its icons, the ring stays;
 *  - an app whose folder is there but not built says that, with the step, and is marked too;
 *  - an app that is installed keeps its Open button and its summary band, and has no mark in the rail;
 *  - on a phone the line to copy stays inside its panel and scrolls inside its own box.
 *
 * Real: the companion, its routes, the app's bundle. FAKE, labelled: the one app that is installed
 * (tests/fixtures/fake-miniapp, standing where Video Breakdown's folder would be), and a folder with an entry file and no
 * built page, standing where Stream Studio's would be. Both are listed here and never opened.
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Browser, BrowserContext, Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../scripts/canvas/build-app.mjs';
import { appRoot } from '../src/companion/timmy-app.js';
import { startCompanionServer, type CompanionServer } from '../src/companion/server.js';
import { browserPath, launchBrowser } from './helpers/companion-page-kit.js';

const FAKE_APP = fileURLToPath(new URL('./fixtures/fake-miniapp', import.meta.url));
/** The apps of the rail that this companion was given no folder for, with the variable each one's folder is named in. */
const MISSING: ReadonlyArray<[id: string, title: string, variable: string]> = [
  ['card-lab', 'Image Analysis', 'TIMMY_CARD_LAB_DIR'],
  ['model-studio', '3D Model Studio', 'TIMMY_MODEL_STUDIO_DIR'],
];

describe.skipIf(!browserPath)('an app whose folder is not on this computer: its page and the rail (a FAKE app stands where the one installed app would be)', () => {
  const kept = { TIMMY_REPO: process.env.TIMMY_REPO };
  let box = ''; let browser: Browser; let companion: CompanionServer; let origin = ''; let token = '';
  const opened: BrowserContext[] = [];

  beforeAll(async () => {
    if (!existsSync(join(appRoot(), 'dist', 'app.js'))) await buildApp();
    browser = await launchBrowser();
    box = mkdtempSync(join(tmpdir(), 'app-not-installed-'));
    const root = join(box, 'a-fresh-clone');
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, 'README.md'), '# a project\n');
    process.env.TIMMY_REPO = root;
    // one app's folder is named (the FAKE one) and one names a folder that is not built; the others are not named, as in a fresh clone
    const unbuilt = join(box, 'unbuilt-app');
    mkdirSync(unbuilt, { recursive: true });
    writeFileSync(join(unbuilt, 'server.mjs'), '// an entry file, and no built page\n');
    const env = { TIMMY_HOME: process.env.TIMMY_HOME!, TIMMY_SETTINGS_DIR: process.env.TIMMY_SETTINGS_DIR, TIMMY_FILM_ROOM_DIR: FAKE_APP, TIMMY_STREAM_STUDIO_DIR: unbuilt };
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

  /** The app's page `id`, drawn, in a window of `size`. */
  const open = async (id: string, size = { width: 1288, height: 700 }, o: Parameters<Browser['newContext']>[0] = {}): Promise<Page> => {
    const ctx = await browser.newContext({ viewport: size, permissions: ['clipboard-read', 'clipboard-write'], ...o });
    opened.push(ctx);
    const page = await ctx.newPage();
    await page.goto(`${origin}/app?page=${id}#t=${token}`);
    await page.waitForSelector(`.ta-page[data-page="${id}"] .ta-panel`, { timeout: 60_000 });
    return page;
  };
  const railItem = (page: Page, id: string) => page.locator(`.ta-rail-item[data-nav="${id}"]`);

  it('the page says once that the app is not installed, then the one step that connects it; the build record is folded', async () => {
    for (const [id, title, variable] of MISSING) {
      const page = await open(id);
      const p = page.locator(`.ta-page[data-page="${id}"]`);
      expect(await p.locator('.ta-panel-title').innerText(), id).toBe(`${title} is not installed here`);
      // said once: no summary band that repeats it, none of the builder's sentences
      expect(await p.locator('.ta-band').count(), `${id}: no summary band`).toBe(0);
      const words = await p.innerText();
      expect(words, id).not.toMatch(/cannot start here|not available here|review package|names no folder/);
      expect((words.match(/not installed/g) ?? []).length, `${id}: "not installed" is said once on the page`).toBe(1);
      expect(await p.locator('.ta-miniapp-why').innerText(), id).toBe('It is a separate app, and this Timmy has not been given its folder.');
      // the rail is the way to another page: no lone "back" button stands where an action would
      expect(await p.locator('.ta-head-actions button').evaluateAll((all) => all.map((b) => (b.textContent ?? '').trim()).filter((t) => t.startsWith('←'))), id).toEqual([]);
      // the one step, for a person who has the app's folder: the line to start Timmy with, and a button that copies it
      const line = `${variable}="/path/to/the/app" timmy app`;
      const connect = p.locator(`[data-connect="${id}"]`);
      expect(await connect.locator('code').innerText(), id).toBe(line);
      const copy = connect.locator('[data-act="copy-connect"]');
      expect(await copy.innerText(), id).toBe('Copy');
      const wide = (await copy.boundingBox())!.width;
      await copy.click();
      // the copy is confirmed on the button itself, and in words for a screen reader through a status that takes no room
      await expect.poll(() => copy.innerText(), { message: `${id}: the button says the line was copied` }).toBe('Copied');
      expect(await connect.locator('[role="status"]').textContent(), id).toBe('Copied.');
      expect(await connect.locator('[role="status"]').evaluate((el) => { const b = el.getBoundingClientRect(); return b.width <= 1 && b.height <= 1; }), `${id}: the status takes no room`).toBe(true);
      expect((await copy.boundingBox())!.width, `${id}: the button keeps its width`).toBe(wide);
      expect(await page.evaluate(() => navigator.clipboard.readText()), id).toBe(line);
      await expect.poll(() => copy.innerText(), { timeout: 8_000, message: `${id}: the button goes back to Copy` }).toBe('Copy');
      // the register's record is kept, folded: a click or the keyboard opens it
      const record = p.locator('details.ta-miniapp-record');
      expect(await record.evaluate((d) => (d as HTMLDetailsElement).open), id).toBe(false);
      expect(await record.locator('summary').innerText(), id).toBe('Build record');
      expect(await record.locator('.ta-facts').isVisible(), id).toBe(false);
      await record.locator('summary').focus();
      await page.keyboard.press('Enter');
      expect(await record.locator('.ta-facts').isVisible(), `${id}: Enter on the summary opens the record`).toBe(true);
      expect(await record.locator('.ta-facts').innerText(), id).toMatch(/owner[\s\S]*source[\s\S]*recorded\s+2026-10-27[\s\S]*next step/);
    }
  }, 180_000);

  it('the rail marks an app that cannot open here before the click: in its name and title, with a ring and a muted title; an installed app has no mark', async () => {
    /** The mark of the rail's button `id`: where its ring is against the button and its title, and the title's colour. */
    const markOf = (page: Page, id: string) => railItem(page, id).evaluate((el) => {
      const t = el.querySelector('.ta-rail-title') as HTMLElement, ring = el.querySelector('.ta-rail-off') as HTMLElement | null;
      const b = el.getBoundingClientRect(), nb = t.getBoundingClientRect(), rb = ring ? ring.getBoundingClientRect() : null;
      return {
        ring: rb ? { w: Math.round(rb.width), h: Math.round(rb.height), inside: rb.left >= b.left && rb.right <= b.right && rb.top >= b.top && rb.bottom <= b.bottom, clearOfTitle: rb.left >= nb.right || rb.bottom <= nb.top || rb.right <= nb.left } : null,
        titleCut: t.scrollWidth > t.clientWidth + 1, colour: getComputedStyle(t).color,
      };
    });
    // both of the rail's widths: 232 px, and 200 px on a window up to 1,024 px wide
    for (const size of [{ width: 1288, height: 700 }, { width: 1000, height: 700 }]) {
      const page = await open('film-room', size);
      await expect.poll(() => railItem(page, 'card-lab').getAttribute('data-app-state'), { timeout: 30_000, message: 'the rail learns of the apps when the page starts' }).toBe('not-installed');
      const plain = (await markOf(page, 'control')).colour; // a page that is no app, and not the page shown
      for (const [id, title] of MISSING) {
        const item = railItem(page, id);
        expect(await item.getAttribute('data-app-state'), id).toBe('not-installed');
        expect(await item.getAttribute('title'), id).toBe(`${title}: not installed here`);
        // in words, as the button's name (the glyph and the ring are not read aloud)
        expect(await page.getByRole('button', { name: `${title} (not installed)`, exact: true }).count(), `${id}: the button's name at ${size.width} px`).toBe(1);
        expect(await item.locator('.ta-rail-title').innerText(), `${id}: the title's own element holds the title alone`).toBe(title);
        const mark = await markOf(page, id);
        expect(mark.ring, `${id} at ${size.width} px`).toEqual({ w: 8, h: 8, inside: true, clearOfTitle: true });
        expect(mark.titleCut, `${id}: its title is whole at ${size.width} px`).toBe(false);
        expect(mark.colour, `${id}: a muted title, beside the ring (never colour alone)`).not.toBe(plain);
      }
      // a folder that is there and not built: marked, with its own words
      expect(await railItem(page, 'stream-studio').getAttribute('data-app-state')).toBe('not-built');
      expect(await railItem(page, 'stream-studio').getAttribute('title')).toBe('Stream Studio: cannot start yet');
      expect(await page.getByRole('button', { name: 'Stream Studio (cannot start yet)', exact: true }).count()).toBe(1);
      // the installed one (FAKE): no mark, its plain title
      expect(await railItem(page, 'film-room').getAttribute('data-app-state')).toBeNull();
      expect((await markOf(page, 'film-room')).ring).toBeNull();
      expect(await railItem(page, 'film-room').getAttribute('title')).toBe('Video Breakdown');
      // a page that is no app is never marked
      expect(await railItem(page, 'control').getAttribute('data-app-state')).toBeNull();
      expect((await markOf(page, 'control')).ring).toBeNull();
    }
    // folded to its icons: the ring stays, inside the button; its name and its title still say it
    const page = await open('film-room');
    await expect.poll(() => railItem(page, 'card-lab').getAttribute('data-app-state'), { timeout: 30_000 }).toBe('not-installed');
    await page.click('.ta-rail-fold');
    await page.waitForSelector('.ta-app.is-slim');
    expect((await markOf(page, 'card-lab')).ring).toMatchObject({ w: 8, h: 8, inside: true });
    expect(await railItem(page, 'card-lab').getAttribute('title')).toBe('Image Analysis: not installed here');
    expect(await page.getByRole('button', { name: 'Image Analysis (not installed)', exact: true }).count()).toBe(1);
    expect(await page.getByRole('button', { name: 'Video Breakdown', exact: true }).count(), 'the installed app keeps its plain name, folded').toBe(1);
  }, 180_000);

  it('a folder that is there and not built: the page says that and the step, with no line to copy', async () => {
    const page = await open('stream-studio');
    const p = page.locator('.ta-page[data-page="stream-studio"]');
    expect(await p.locator('.ta-panel-title').innerText()).toBe('Stream Studio cannot start yet');
    expect(await p.locator('.ta-result').innerText()).toBe('Stream Studio is installed but not built: run npm run build in its folder.');
    expect(await p.locator('.ta-band').count()).toBe(0);
    expect(await p.locator('[data-connect]').count()).toBe(0);
    expect(await p.locator('details.ta-miniapp-record').evaluate((d) => (d as HTMLDetailsElement).open)).toBe(false);
  }, 120_000);

  it('an app that is installed keeps its Open button and its summary band (the FAKE app, listed and not opened)', async () => {
    const page = await open('film-room');
    const p = page.locator('.ta-page[data-page="film-room"]');
    expect(await p.locator('.ta-head-actions .ta-btn-primary').innerText()).toBe('Open Video Breakdown');
    expect(await p.locator('.ta-band [data-cell="status"] .ta-cell-v').innerText()).toBe('ready to open');
    expect(await p.locator('.ta-panel-title').innerText()).toBe('Video Breakdown runs here as its owner built it');
    expect(await p.locator('[data-connect]').count()).toBe(0);
    // its record is folded too: the page's work is the Open button
    expect(await p.locator('details.ta-miniapp-record').evaluate((d) => (d as HTMLDetailsElement).open)).toBe(false);
  }, 120_000);

  it('a phone: the line to copy stays inside its panel and scrolls inside its own box; its button is under it, a finger high', async () => {
    const page = await open('model-studio', { width: 390, height: 844 }, { isMobile: true, hasTouch: true });
    const fit = await page.evaluate(() => {
      const q = (s: string) => document.querySelector(s) as HTMLElement;
      const panel = q('.ta-page[data-page="model-studio"] .ta-panel').getBoundingClientRect();
      const pre = q('[data-connect="model-studio"] pre'), button = q('[data-connect="model-studio"] [data-act="copy-connect"]');
      const pb = pre.getBoundingClientRect(), bb = button.getBoundingClientRect();
      return {
        lineInPanel: pb.left >= panel.left && pb.right <= panel.right,
        // the line is longer than a phone is wide: it is whole, and scrolled inside its own box
        lineScrollsInside: pre.scrollWidth > pre.clientWidth && getComputedStyle(pre).overflowX === 'auto',
        buttonInPanel: bb.left >= panel.left && bb.right <= panel.right,
        buttonUnderLine: bb.top >= pb.bottom,
        buttonHigh: Math.round(bb.height) >= 44,
      };
    });
    expect(fit).toEqual({ lineInPanel: true, lineScrollsInside: true, buttonInPanel: true, buttonUnderLine: true, buttonHigh: true });
  }, 120_000);
});
