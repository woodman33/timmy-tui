/**
 * Round R25 (the operator's order of 2026-12-10, after the first real run of the Master page on macOS): the leaner Master
 * page, in a real headless Chromium against the real companion. The criteria are docs/master-lean-and-providers-spec.md's,
 * one case each: the summary is one line, nothing sits under the two panes, the board is larger and opens closer, the
 * tldraw licence state stays on the page in the SDK's own word, the records and the receipts are reached from the summary,
 * and no control in the app is one that does nothing.
 *
 * Real: the companion, its routes, the app's bundle, tldraw, tmux (skipped, by name, on a machine with none). FAKE,
 * labelled: the model. It is a scripted stand-in for Ollama (tests/fixtures/fake-ollama-chat.ts: no model behind it) that
 * is only chosen here, never asked: no turn runs in this file.
 */
import { spawnSync } from 'node:child_process';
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

const hasTmux = spawnSync('tmux', ['-V'], { encoding: 'utf8' }).status === 0;
const MODEL = 'fake-qwen3:8b';
const shots = process.env.TIMMY_MASTER_SHOTS;
const WINDOW = { width: 1440, height: 900 };

describe.skipIf(!browserPath || !hasTmux)('the leaner Master page: the board is the main thing (a FAKE model that is never asked, real tmux)', () => {
  const kept = { TIMMY_REPO: process.env.TIMMY_REPO };
  let box = ''; let root = ''; let browser: Browser; let companion: CompanionServer; let ollama: FakeOllama; let origin = ''; let token = '';
  let context: BrowserContext; let page: Page;
  const problems: string[] = [];
  const outside: string[] = [];
  const board = '.tx-master-board';
  const master = '.ta-page[data-page="master"]';

  /** A window on the app: its own storage (so a stored split is the case's own), only this companion answered. */
  const open = async (size: { width: number; height: number }, stored: Record<string, string> = {}, at = 'master'): Promise<{ context: BrowserContext; page: Page }> => {
    const c = await browser.newContext({ viewport: size });
    await c.route('**/*', (route) => { const u = new URL(route.request().url()); if (u.origin === origin) return route.continue(); outside.push(u.href); return route.abort(); });
    await c.addInitScript((keep) => {
      try { localStorage.setItem('timmy-app:local-models', 'granted'); for (const [k, v] of Object.entries(keep)) localStorage.setItem(k, v); } catch { /* no storage */ }
      document.addEventListener('securitypolicyviolation', (e) => console.error(`CSP ${e.effectiveDirective} ${e.blockedURI}`));
    }, stored);
    const p = await c.newPage();
    p.on('pageerror', (e) => problems.push(`pageerror ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error') problems.push(`console ${m.text()}`); });
    await p.goto(`${origin}/app?page=${at}#t=${token}`);
    return { context: c, page: p };
  };
  const rect = async (p: Page, sel: string) => (await p.locator(sel).first().boundingBox())!;
  const shot = async (name: string, p: Page = page) => { if (shots) { mkdirSync(shots, { recursive: true }); await p.screenshot({ path: join(shots, `${name}.png`) }); } };

  beforeAll(async () => {
    if (!existsSync(join(appRoot(), 'dist', 'app.js'))) await buildApp();
    browser = await launchBrowser();
    box = mkdtempSync(join(tmpdir(), 'r25-master-lean-'));
    root = join(box, 'project');
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, 'README.md'), '# a project\n');
    ollama = await startFakeOllama({ models: [{ name: MODEL, capabilities: ['completion', 'tools'] }], chat: [] });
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
    ({ context, page } = await open(WINDOW));
    await page.waitForSelector(`${master} .tx-master-split`, { timeout: 60_000 });
    await page.waitForSelector(`${board} .tx-master-agent`, { timeout: 60_000 });
    await page.waitForSelector(`${board} .tx-master-log`);
    await page.waitForFunction(() => /tmux/.test(document.querySelector('.ta-band')?.textContent || ''), null, { timeout: 30_000 });
    await page.waitForFunction(() => /tldraw: /.test(document.querySelector('.tx-master-kept')?.textContent || ''), null, { timeout: 30_000 });
  }, 600_000);
  afterAll(async () => {
    await companion?.shutdown();
    await ollama?.close();
    await browser?.close();
    for (const [k, v] of Object.entries(kept)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    if (box) rmSync(box, { recursive: true, force: true });
  });

  it('1. the summary is one line, and still says the project, the model, the agent, the sessions and the engine, none cut', async () => {
    await shot('lean-1-open');
    const band = await rect(page, `${master} .ta-band`);
    expect(band.height, 'the summary’s height').toBeLessThanOrEqual(40);
    expect(await page.locator(`${master} .ta-band`).getAttribute('aria-label')).toBe('Summary');
    const words = (await page.locator(`${master} .ta-band`).innerText()).replace(/\s+/g, ' ');
    for (const fact of ['PROJECT project', `MODEL ${MODEL}`, 'AGENT', 'SESSIONS 0 open', 'ENGINE tmux']) expect(words).toContain(fact);
    const cut = await page.evaluate((sel) => [...document.querySelectorAll(`${sel} .ta-band .ta-cell`)].filter((cell) => {
      const v = cell.querySelector('.ta-cell-v') as HTMLElement;
      return cell.getBoundingClientRect().width === 0 || v.scrollWidth > v.clientWidth + 1;
    }).map((cell) => cell.querySelector('.ta-cell-k')!.textContent), master);
    expect(cut, 'the facts that are hidden or cut').toEqual([]);
  });

  it('2. nothing sits under the two panes: no tools row, no footer, and no records bar while it is closed', async () => {
    expect(await page.locator(`${master} .ta-toolsrow`).count()).toBe(0);
    expect(await page.locator('.ta-footer').count()).toBe(0);
    expect(await page.locator('.ta-dock-bar').count()).toBe(0);
    const split = await rect(page, `${master} .tx-master-split`);
    expect(WINDOW.height - (split.y + split.height), 'the room left under the panes').toBeLessThanOrEqual(16);
  });

  it('3. the board is at least 860 px wide and 740 px tall', async () => {
    const b = await rect(page, board);
    expect(b.width, 'the board’s width').toBeGreaterThanOrEqual(860);
    expect(b.height, 'the board’s height').toBeGreaterThanOrEqual(740);
  });

  it('4. the chat takes 32 % by default, and a split a person dragged is kept', async () => {
    const share = async (p: Page): Promise<number> => { const s = await rect(p, `${master} .tx-master-split`); const r = await rect(p, `${master} .tx-master-repl`); return (r.width / s.width) * 100; };
    expect(Math.abs((await share(page)) - 32), 'the default share of the chat, away from 32 %').toBeLessThan(1.5);
    const theirs = await open(WINDOW, { 'timmy-app:master-split': '45' });
    try {
      await theirs.page.waitForSelector(`${master} .tx-master-split`, { timeout: 60_000 });
      expect(Math.abs((await share(theirs.page)) - 45), 'a stored split of 45 %, away from 45 %').toBeLessThan(1.5);
    } finally { await theirs.context.close(); }
  });

  it('5. a new board opens at 85 % or closer, both first nodes whole and clear of the board’s dock', async () => {
    // (the dock's zoom readout is read as text: on a board this wide the dock may show its glyphs alone, without the readout)
    const zoom = Number(((await page.locator(`${board} .tx-dock [data-dock="zoom"]`).textContent()) || '').replace('%', ''));
    expect(zoom, 'the zoom a new board opens at').toBeGreaterThanOrEqual(85);
    expect(zoom).toBeLessThanOrEqual(100);
    const b = await rect(page, board);
    const dock = await rect(page, `${board} .tx-dock`);
    for (const node of ['.tx-master-agent', '.tx-master-log']) {
      const r = await rect(page, `${board} ${node}`);
      expect(r.x, `${node} left`).toBeGreaterThanOrEqual(b.x);
      expect(r.x + r.width, `${node} right`).toBeLessThanOrEqual(b.x + b.width);
      expect(r.y, `${node} top`).toBeGreaterThanOrEqual(b.y);
      expect(r.y + r.height, `${node} bottom, above the dock`).toBeLessThanOrEqual(dock.y);
    }
  });

  it('6. the tldraw licence state is on the page in the SDK’s own word, not cut; pressing it says the whole sentence and whether Timmy had a key, never the key', async () => {
    const chip = page.locator(`${master} .tx-master-licence`);
    expect(await chip.innerText()).toMatch(/^tldraw: (licensed|licensed-with-watermark|unlicensed|unlicensed-production|expired|pending|unknown)$/);
    const whole = await chip.evaluate((el) => { const r = el.getBoundingClientRect(); const band = el.closest('.ta-band')!.getBoundingClientRect(); return el.scrollWidth <= el.clientWidth + 1 && r.left >= band.left && r.right <= band.right && r.width > 0; });
    expect(whole, 'the licence word is whole, inside the summary').toBe(true);
    expect(await chip.getAttribute('aria-expanded')).toBe('false');
    await chip.click();
    expect(await chip.getAttribute('aria-expanded')).toBe('true');
    const said = await page.locator('#tx-master-licence-words > span').innerText();
    if (!process.env.TLDRAW_LICENSE_KEY) expect(said).toMatch(/no tldraw key was given to Timmy \(TLDRAW_LICENSE_KEY is not set where it was started\) · tldraw: unlicensed/);
    else expect(said).not.toContain(process.env.TLDRAW_LICENSE_KEY);
    expect(await chip.getAttribute('title')).toBe(said);
    expect(await page.locator('#tx-master-licence-words button').innerText()).toBe('Close');
    await shot('lean-6-licence');
    await page.keyboard.press('Escape');
    expect(await page.locator('#tx-master-licence-words').count()).toBe(0);
    expect(await chip.evaluate((el) => el === document.activeElement), 'focus is back on the licence word').toBe(true);
    // nothing of tldraw's own is hidden by the page: its container is drawn, and no rule of the page hides a tl-watermark
    expect(await page.evaluate((sel) => getComputedStyle(document.querySelector(`${sel} .tl-container`)!).display !== 'none', board)).toBe(true);
  });

  it('7. Records opens the request log from the summary, says how many requests were not ok, and gives focus back', async () => {
    const records = page.locator(`${master} [data-master="records"]`);
    expect(await records.innerText()).toMatch(/^Records$/);
    // a request of this page that the companion refuses (there is no such route): the summary says so in words
    await page.evaluate(() => (window as unknown as { TimmyShell: { fetch: (p: string) => Promise<unknown> } }).TimmyShell.fetch('/api/no-such-route-r25'));
    await page.waitForFunction((sel) => /1 request not ok/.test(document.querySelector(`${sel} [data-master="records"]`)?.textContent || ''), master);
    await records.click();
    await page.waitForSelector('.ta-dock.is-open .ta-dock-bar');
    expect(await page.evaluate(() => document.activeElement?.classList.contains('ta-dock-bar')), 'focus is on the log’s bar').toBe(true);
    expect(await page.locator('.ta-dock-lines li.is-bad').count()).toBeGreaterThanOrEqual(1);
    expect(await page.locator('.ta-dock-lines').innerText()).not.toContain(token);
    await shot('lean-7-records');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !document.querySelector('.ta-dock-bar'));
    expect(await records.evaluate((el) => el === document.activeElement), 'focus is back on Records').toBe(true);
  });

  it('10. at 1100 px wide the summary is still one line and the licence word is still whole', async () => {
    const narrow = await open({ width: 1100, height: 800 });
    try {
      await narrow.page.waitForSelector(`${board} .tx-master-agent`, { timeout: 60_000 });
      await narrow.page.waitForFunction(() => /tldraw: /.test(document.querySelector('.tx-master-kept')?.textContent || ''), null, { timeout: 30_000 });
      expect((await rect(narrow.page, `${master} .ta-band`)).height).toBeLessThanOrEqual(40);
      const state = await narrow.page.locator(`${master} .tx-master-licence`).evaluate((el) => { const r = el.getBoundingClientRect(); const band = el.closest('.ta-band')!.getBoundingClientRect(); return { whole: el.scrollWidth <= el.clientWidth + 1 && r.left >= band.left && r.right <= band.right && r.width > 0, sideways: document.documentElement.scrollWidth > window.innerWidth }; });
      expect(state).toEqual({ whole: true, sideways: false });
      const words = (await narrow.page.locator(`${master} .ta-band`).innerText()).replace(/\s+/g, ' ');
      for (const fact of [`MODEL ${MODEL}`, 'AGENT']) expect(words).toContain(fact);
      await shot('lean-10-narrow', narrow.page);
    } finally { await narrow.context.close(); }
  });

  it('11. every control of the summary is reached with Tab and shows focus', async () => {
    const reached: string[] = [];
    // (the ring is drawn for a focus that came from the keyboard: the word is left and reached again with Tab)
    await page.locator(`${master} .tx-master-licence`).focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    for (let i = 0; i < 3; i++) {
      reached.push(await page.evaluate(() => { const el = document.activeElement as HTMLElement; const cs = getComputedStyle(el); return `${el.getAttribute('data-master') || el.getAttribute('data-tool') || el.className.split(' ')[0]}:${cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 1 ? 'ring' : 'no ring'}`; }));
      await page.keyboard.press('Tab');
    }
    expect(reached).toEqual(['licence:ring', 'records:ring', 'Receipts:ring']);
  });

  it('12. Timmy’s dock never covers tldraw’s own notice, at any of five window sizes', async () => {
    /** 'clear', 'no notice drawn' (a licensed SDK, or a board under 700 px where the SDK draws none), or what covers it. */
    const notice = (p: Page) => p.evaluate((sel) => {
      const n = document.querySelector(`${sel} [data-testid="tl-watermark-unlicensed"] button`) || document.querySelector(`${sel} .tl-watermark_SEE-LICENSE`);
      const a = n ? n.getBoundingClientRect() : null;
      if (!a || a.width === 0 || a.height === 0) return 'no notice drawn';
      const b = document.querySelector(sel)!.getBoundingClientRect();
      if (a.left < b.left || a.right > b.right || a.top < b.top || a.bottom > b.bottom) return 'the notice is outside the board';
      for (const part of ['.tx-dock', '.tx-dock-hint']) {
        const el = document.querySelector(`${sel} ${part}`);
        if (!el) continue;
        const d = el.getBoundingClientRect();
        if (!(a.right <= d.left || a.left >= d.right || a.bottom <= d.top || a.top >= d.bottom)) return `covered by ${part} (${Math.round(a.left)}–${Math.round(a.right)} against ${Math.round(d.left)}–${Math.round(d.right)})`;
      }
      return 'clear';
    }, board);
    const allowed = ['clear', 'no notice drawn'];
    expect(allowed, '1440 × 900').toContain(await notice(page));
    if (!process.env.TLDRAW_LICENSE_KEY) expect(await notice(page), 'no key in this test, so the SDK draws its notice at 1440 × 900').toBe('clear');
    for (const [size, stored] of [[{ width: 1100, height: 800 }, {}], [{ width: 1280, height: 800 }, {}], [{ width: 1680, height: 1000 }, {}], [{ width: 1900, height: 1100 }, { 'timmy-app:master-split': '24' }]] as Array<[{ width: number; height: number }, Record<string, string>]>) {
      const w = await open(size, stored);
      try {
        await w.page.waitForSelector(`${board} .tx-master-agent`, { timeout: 60_000 });
        await w.page.waitForSelector(`${board} .tx-dock`);
        await w.page.waitForFunction(() => /tldraw: /.test(document.querySelector('.tx-master-kept')?.textContent || ''), null, { timeout: 30_000 });
        expect(allowed, `${size.width} × ${size.height}`).toContain(await notice(w.page));
        // the dock is whole inside the board, and every tool of it is there
        const fits = await w.page.evaluate((sel) => { const b = document.querySelector(sel)!.getBoundingClientRect(); const d = document.querySelector(`${sel} .tx-dock`)!; const r = d.getBoundingClientRect(); return r.left >= b.left && r.right <= b.right && d.scrollWidth <= d.clientWidth + 1; }, board);
        expect(fits, `${size.width} × ${size.height}: the dock is whole, with nothing scrolled out of it`).toBe(true);
        if (size.width === 1280) await shot('lean-12-1280', w.page);
      } finally { await w.context.close(); }
    }
  });

  it('8. Receipts still opens the receipts', async () => {
    await page.locator(`${master} .ta-tool[data-tool="Receipts"]`).click();
    await page.waitForSelector('.ta-page[data-page="runs"]');
  });

  it('9. no tool in the app says “not in this build”, and the footer offers Export and Import only where they work', async () => {
    // (each page in a window of its own: leaving a page in the middle of one of its requests is this test's doing, not the page's)
    for (const id of ['chat', 'files', 'runs']) {
      const w = await open(WINDOW, {}, id);
      try {
        await w.page.waitForSelector(`.ta-page[data-page="${id}"] .ta-toolsrow`, { timeout: 60_000 });
        expect(await w.page.locator('.ta-tool:has-text("not in this build")').count(), `${id}: tools that say “not in this build”`).toBe(0);
        expect(await w.page.locator('.ta-footer').innerText()).toContain('Canvas licence:');
        expect(await w.page.locator('.ta-footer-btn').count(), `${id}: Export and Import, which need the open Canvas`).toBe(0);
      } finally { await w.context.close(); }
    }
  });

  it('the page asked nothing of another origin and logged no error', () => {
    expect(outside).toEqual([]);
    // (the one refused request of case 7 is the page's own, asked on purpose: the browser logs its 404)
    expect(problems.filter((p) => !/no-such-route-r25|404/.test(p))).toEqual([]);
  });
});
