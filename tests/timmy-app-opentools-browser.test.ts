/**
 * The open tools order (2026-12-01): the open tools on the Integrations page, in a real browser against the real companion.
 * The PATH is a FAKE folder holding two empty executables named `duckdb` and `whisper-cli`, so "installed" is read from a
 * lookup the test controls and nothing is ever run. What is checked: the registry is offered by name with its count; every
 * tool is a row; the two found say installed and the rest say not; none is callable or offers an operation; a row's details
 * give its licence, control, boundary and source; and the details stay inside the row at a desktop and a phone width (the
 * facts list was two columns there, the second of no width on a phone, until this order's fix in pages/tools.css).
 * TIMMY_G_SHOTS=<folder> keeps a capture of each width.
 */
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser, Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../scripts/canvas/build-app.mjs';
import { OPEN_TOOLS } from '../src/opentools/registry.js';
import { appRoot } from '../src/companion/timmy-app.js';
import { startCompanionServer, type CompanionServer } from '../src/companion/server.js';
import { browserPath, launchBrowser } from './helpers/companion-page-kit.js';

const shots = process.env.TIMMY_G_SHOTS;
const FOUND = ['duckdb', 'whisper-cli'];

describe.skipIf(!browserPath)('Tools & integrations: the open tools (a FAKE PATH; nothing run)', () => {
  const kept = { TIMMY_REPO: process.env.TIMMY_REPO };
  let box = ''; let browser: Browser; let companion: CompanionServer; let origin = ''; let token = '';
  const problems: string[] = [];

  beforeAll(async () => {
    if (!existsSync(join(appRoot(), 'dist', 'app.js'))) await buildApp();
    browser = await launchBrowser();
    box = mkdtempSync(join(tmpdir(), 'opentools-browser-'));
    const root = join(box, 'project');
    const bin = join(box, 'fake-bin');
    mkdirSync(root, { recursive: true });
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(root, 'a.txt'), 'one\n');
    // FAKE programs: empty files with the executable bit. A lookup finds them; running one would do nothing.
    for (const name of FOUND) { writeFileSync(join(bin, name), ''); chmodSync(join(bin, name), 0o755); }
    const env = { ...process.env, TIMMY_HOME: process.env.TIMMY_HOME!, TIMMY_SETTINGS_DIR: process.env.TIMMY_SETTINGS_DIR, PATH: bin };
    delete env.TIMMY_STORE;
    process.env.TIMMY_REPO = root;
    companion = await startCompanionServer(0, { chatEnv: env, workspace: { env } });
    origin = `http://127.0.0.1:${companion.port}`;
    token = /#t=([0-9a-f]{64})$/.exec(companion.url)![1];
  }, 600_000);
  afterAll(async () => {
    await companion?.shutdown();
    await browser?.close();
    for (const [k, v] of Object.entries(kept)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    if (box) rmSync(box, { recursive: true, force: true });
  });

  const open = async (width: number, height: number): Promise<Page> => {
    const context = await browser.newContext({ viewport: { width, height }, ...(width < 500 ? { isMobile: true, hasTouch: true } : {}) });
    const page = await context.newPage();
    page.on('pageerror', (e) => problems.push(`pageerror ${e.message}`));
    await page.goto(`${origin}/app?page=tools#t=${token}`);
    await page.waitForSelector('[data-catalog-entry="opentools:duckdb"]', { timeout: 90_000 });
    await page.selectOption('[data-catalog-registry]', 'opentools');
    await expect.poll(async () => page.locator('[data-catalog-entry]').count()).toBe(OPEN_TOOLS.length);
    return page;
  };
  const row = (page: Page, id: string) => page.locator(`[data-catalog-entry="opentools:${id}"]`);
  const fact = (page: Page, id: string, state: string) => row(page, id).locator(`.tx-cat-marks [data-state="${state}"]`).getAttribute('data-ok');

  it('lists every open tool: found is installed, none is callable, and a row says its licence, control, boundary and source', async () => {
    const page = await open(1440, 900);
    expect(await page.locator('[data-catalog-registry] option[value="opentools"]').innerText()).toBe(`Open tools (${OPEN_TOOLS.length})`);
    expect(await page.locator('[data-catalog-entry]').evaluateAll((els) => els.map((e) => e.getAttribute('data-catalog-entry')))).toEqual(OPEN_TOOLS.map((t) => `opentools:${t.id}`));
    for (const t of OPEN_TOOLS) {
      const found = t.programs.some((p) => FOUND.includes(p));
      expect(await fact(page, t.id, 'researched'), t.id).toBe('yes');
      expect(await fact(page, t.id, 'installed'), t.id).toBe(found ? 'yes' : 'no');
      expect(await fact(page, t.id, 'callable'), t.id).toBe('no');
      expect(await fact(page, t.id, 'verified'), t.id).toBe('not read here');
      expect(await row(page, t.id).getAttribute('data-callable'), t.id).toBe('no');
      expect(await row(page, t.id).getAttribute('data-metadata'), t.id).toBe('yes');
    }
    expect(await page.locator('[data-catalog-entry] .tx-cat-pick').count()).toBe(0); // nothing to use: no operation is offered
    expect(await row(page, 'duckdb').locator('[data-setup]').innerText()).toMatch(/^found, not run: no Timmy operation starts it yet/);
    expect(await row(page, 'f3d').locator('[data-setup]').innerText()).toMatch(/^brew install f3d \(then: no Timmy operation starts it yet/);
    await row(page, 'duckdb').locator('summary').click();
    const said = await row(page, 'duckdb').locator('[data-fact="researched"]').innerText();
    expect(said).toMatch(/Licence: MIT \(its Homebrew formula, 2026-12-01\)/);
    expect(said).toMatch(/Control: its CLI/);
    expect(said).toMatch(/Boundary: reads local files/);
    expect(said).toMatch(/Source: https:\/\/github\.com\/duckdb\/duckdb/);
    expect(await row(page, 'duckdb').locator('[data-fact="installed"]').innerText()).toMatch(/`duckdb` is on this computer’s PATH \(found, not run: its version is not read\)/);
    expect(await row(page, 'duckdb').innerText()).toMatch(/Adapter: none \(metadata only\)[\s\S]*No operation is offered for it here\./);
    expect(await page.content()).not.toContain(join(box, 'fake-bin')); // a program's name, never its path
    // "Installed, not callable" is exactly the found ones; "Callable now" is none of them
    await page.selectOption('[data-catalog-show]', 'installed-not-callable');
    await expect.poll(async () => page.locator('[data-catalog-entry]').evaluateAll((els) => els.map((e) => e.getAttribute('data-catalog-entry')))).toEqual(['opentools:duckdb', 'opentools:whisper-cpp']);
    await page.selectOption('[data-catalog-show]', 'callable');
    await expect.poll(async () => page.locator('[data-catalog-entry]').count()).toBe(0);
    expect(problems).toEqual([]);
    await page.context().close();
  });

  for (const [width, height, name] of [[1440, 900, 'desktop'], [390, 844, 'phone']] as const) {
    it(`a row’s details stay inside the row (${name}, ${width} × ${height})`, async () => {
      const page = await open(width, height);
      await row(page, 'duckdb').locator('summary').click();
      const box = await row(page, 'duckdb').evaluate((li) => {
        const w = (e: Element) => e.getBoundingClientRect().width;
        const dl = li.querySelector('dl')!;
        const facts = [...li.querySelectorAll('.ta-fact')];
        return { row: w(li), list: w(dl), narrowest: Math.min(...facts.map(w)), widest: Math.max(...facts.map(w)), tallest: Math.max(...facts.map((f) => f.getBoundingClientRect().height)), facts: facts.length };
      });
      expect(box.facts).toBe(6);
      expect(box.list).toBeLessThanOrEqual(box.row);
      expect(box.widest).toBeLessThanOrEqual(box.row);
      expect(box.narrowest).toBeGreaterThan(box.row / 2); // one column: no fact squeezed into a sliver
      expect(box.tallest).toBeLessThan(height); // no fact wrapped a letter to a line
      if (shots) {
        await page.locator('.tx-cat').evaluate((n) => n.scrollIntoView({ block: 'start' }));
        await page.waitForTimeout(250);
        await page.screenshot({ path: join(shots, `opentools-${name}.png`) });
      }
      expect(problems).toEqual([]);
      await page.context().close();
    });
  }
});
