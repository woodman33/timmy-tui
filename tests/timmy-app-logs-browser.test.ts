/**
 * Round R24 (the operator's order of 2026-12-09, 15:15: "this has to have a logs page also … the small, vertical permanent
 * menu … a logs section with live logs"), in a real headless Chromium against the real companion: the Logs page and the
 * short menu. The page starts empty, a turn's steps arrive on it while it is open (nothing is reloaded), a line's record
 * is read on selection, the filters and Pause do what they say, and the five-item menu stays while a person moves among
 * its pages.
 *
 * Real: the companion, its routes, the app's bundle, the chat's turn and its seal, the event stream, the reader. FAKE,
 * labelled: the model, a scripted stand-in for Ollama (tests/fixtures/fake-ollama-chat.ts: no model behind it). The turns
 * are sent to the companion from this file (as another page of the same companion would), so the Logs page is only
 * watching.
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser, Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../scripts/canvas/build-app.mjs';
import { RUN_LOG_ROW } from '../src/companion/runlog.js';
import { startCompanionServer, type CompanionServer } from '../src/companion/server.js';
import { appRoot } from '../src/companion/timmy-app.js';
import { browserPath, launchBrowser } from './helpers/companion-page-kit.js';
import { startFakeOllama, textChunks, toolCallChunks, type FakeOllama } from './fixtures/fake-ollama-chat.js';

const MODEL = 'fake-qwen3:8b';
const shots = process.env.TIMMY_LOGS_SHOTS;

describe.skipIf(!browserPath)('the Logs page and the short menu (a FAKE model)', () => {
  const kept = { TIMMY_REPO: process.env.TIMMY_REPO, TIMMY_STORE: process.env.TIMMY_STORE };
  let box = ''; let root = ''; let browser: Browser; let companion: CompanionServer; let ollama: FakeOllama; let origin = ''; let token = ''; let page: Page;
  const problems: string[] = [];
  const outside: string[] = [];
  const auth = (): Record<string, string> => ({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' });
  const send = (message: string): Promise<string> => fetch(`${origin}/api/chat/turn`, { method: 'POST', headers: auth(), body: JSON.stringify({ message, project: { root } }) }).then((r) => r.text());
  const rows = (sel = ''): ReturnType<Page['locator']> => page.locator(`.tx-logs-table tbody tr${sel}`);
  const shot = async (name: string) => { if (shots) { mkdirSync(shots, { recursive: true }); await page.screenshot({ path: join(shots, `${name}.png`) }); } };

  beforeAll(async () => {
    if (!existsSync(join(appRoot(), 'dist', 'app.js'))) await buildApp();
    // as on a person's computer: no TIMMY_STORE, so a turn's receipt and its steps are in the project's own store
    delete process.env.TIMMY_STORE;
    browser = await launchBrowser();
    box = mkdtempSync(join(tmpdir(), 'r24-logs-browser-'));
    root = join(box, 'project');
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, 'README.md'), '# a project\n');
    ollama = await startFakeOllama({
      models: [{ name: MODEL, capabilities: ['completion', 'tools'] }],
      chat: [
        () => ({ chunks: toolCallChunks(MODEL, [{ name: 'list_project_files', arguments: {} }]) }),
        () => ({ chunks: textChunks(MODEL, ['FAKE answer: README.md is here.']) }),
        () => ({ chunks: toolCallChunks(MODEL, [{ name: 'write_project_file', arguments: { path: 'notes.md', content: 'hello\n' } }]) }),
        () => ({ chunks: textChunks(MODEL, ['FAKE answer: nothing was written.']) }),
      ],
    });
    const home = process.env.TIMMY_HOME!;
    writeFileSync(join(home, 'setup.json'), JSON.stringify({ version: 1, by: 'test', answers: { chat: 'local', ollama: ollama.host } }));
    writeFileSync(join(home, 'providers.json'), JSON.stringify({ ollama_host: ollama.url }));
    const env = { TIMMY_HOME: home, TIMMY_SETTINGS_DIR: process.env.TIMMY_SETTINGS_DIR, PATH: process.env.PATH };
    process.env.TIMMY_REPO = root;
    companion = await startCompanionServer(0, { chatEnv: env, workspace: { env } });
    origin = `http://127.0.0.1:${companion.port}`;
    token = /#t=([0-9a-f]{64})$/.exec(companion.url)![1];
    expect((await (await fetch(`${origin}/api/chat/choose`, { method: 'POST', headers: auth(), body: JSON.stringify({ source: 'ollama-local', model: MODEL }) })).json()).ok, 'the FAKE model was chosen').toBe(true);

    const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
    await context.route('**/*', (route) => { const u = new URL(route.request().url()); if (u.origin === origin) return route.continue(); outside.push(u.href); return route.abort(); });
    await context.addInitScript(() => { try { localStorage.setItem('timmy-app:local-models', 'granted'); } catch { /* no storage */ } document.addEventListener('securitypolicyviolation', (e) => console.error(`CSP ${e.effectiveDirective} ${e.blockedURI}`)); });
    page = await context.newPage();
    page.on('pageerror', (e) => problems.push(`pageerror ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') problems.push(`console ${m.text()}`); });
    await page.goto(`${origin}/app?page=logs#t=${token}`);
    await page.waitForSelector('.ta-page[data-page="logs"]', { timeout: 60_000 });
  }, 600_000);
  afterAll(async () => {
    await companion?.shutdown();
    await ollama?.close();
    await browser?.close();
    for (const [k, v] of Object.entries(kept)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    if (box) rmSync(box, { recursive: true, force: true });
  });

  it('opens empty, in words, with the way to start; the menu is the short one: Master, Logs, Providers, Options, Help, and All pages', async () => {
    await page.waitForSelector('.tx-logs-empty');
    expect(await page.locator('.tx-logs-empty').innerText()).toMatch(/Nothing has happened in this project yet\. Send a message on Master, or open a session there with \+\./);
    expect(await page.locator('.tx-logs-empty button').innerText()).toBe('Open Master');
    const band = (await page.locator('.ta-band').innerText()).replace(/\s+/g, ' ');
    expect(band).toMatch(/PROJECT project/);
    expect(band).toMatch(/RECEIPT CHAIN · no receipts yet/);
    expect(band).toMatch(/UPDATES live/);
    expect(await page.locator('.ta-rail.is-short .ta-rail-item').allInnerTexts().then((t) => t.map((x) => x.replace(/\s+/g, ' ').trim()))).toEqual(['◧ Master', '☲ Logs', '◉ Providers', '⚑ Options', '? Help', '⋯ All pages']);
    expect(await page.locator('.ta-rail-item[aria-current="page"]').innerText()).toContain('Logs');
    // each item says in its title which page it opens, when the page's own title is another word
    expect(await page.locator('.ta-rail-item[data-nav="models"]').getAttribute('title')).toBe('Providers: Models & accounts');
    await shot('1-empty');
  });

  it('a turn’s steps arrive while the page is open: started, asked, ran, the sealed receipt, ended; the chain is verified in that reading', async () => {
    expect(await send('what files are here?')).toContain('event: done');
    await page.waitForSelector('.tx-logs-table tbody tr[data-tag="chat.turn.end"]', { timeout: 20_000 });
    const lines = await rows().evaluateAll((trs) => trs.map((tr) => [tr.getAttribute('data-kind'), tr.getAttribute('data-tag'), (tr.children[3] as HTMLElement).innerText, (tr.children[4] as HTMLElement).innerText]));
    const chat = lines.filter((l) => l[0] === 'chat');
    expect(chat.map((l) => [l[1], l[3]])).toEqual([['chat.turn.start', '—'], ['chat.tool', 'asked'], ['chat.tool', 'ran'], ['chat.turn.end', 'answered']]);
    expect(chat[0][2]).toBe(`turn started · ${MODEL} · this computer`);
    const receipt = lines.find((l) => l[0] === 'receipt')!;
    expect(receipt[2]).toMatch(/^chat\.turn · companion · 1 step · fake-qwen3:8b$/);
    await page.waitForFunction(() => /chain verified: 1 receipt, in this reading/.test(document.querySelector('.tx-logs-chain')?.textContent || ''));
    expect(await page.locator('.tx-logs-chain .ta-verified').count()).toBe(1);
    expect((await page.locator('.ta-band').innerText()).replace(/\s+/g, ' ')).toMatch(/LINES 5/);
    await shot('2-a-turn');
  });

  it('a line’s record is read when it is selected; the keys move along the lines', async () => {
    const asked = rows('[data-tag="chat.tool"]').first();
    await asked.click();
    await page.waitForSelector('.tx-logs-raw');
    const record = JSON.parse(await page.locator('.tx-logs-raw').innerText());
    expect(record).toMatchObject({ v: 1, kind: 'chat.tool', payload: { name: 'list_project_files', status: 'asked', surface: 'companion' } });
    const facts = (await page.locator('.tx-logs-detail').innerText()).replace(/\s+/g, ' ');
    expect(facts).toMatch(/kind chat\.tool/);
    expect(facts).toMatch(/read from \.timmy\/receipts\/runs\.jsonl:\d+/);
    // the row endpoint is the same record
    const key = await asked.getAttribute('data-line');
    expect((await (await fetch(`${origin}${RUN_LOG_ROW}?key=${encodeURIComponent(key!)}`, { headers: auth() })).json()).raw).toContain('"kind":"chat.tool"');
    // Arrow Down moves to the next line, Enter selects it
    await asked.focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => /list_project_files ran/.test(document.querySelector('.tx-logs-detail-title')?.textContent || ''));
    expect(await rows('[aria-selected="true"]').count()).toBe(1);
  });

  it('Show and Find narrow the lines, and say so when nothing matches', async () => {
    await page.locator('.ta-tool[data-tool="Receipts"]').click();
    expect(await rows().evaluateAll((trs) => trs.map((tr) => tr.getAttribute('data-kind')))).toEqual(['receipt']);
    await page.locator('.ta-tool[data-tool="All"]').click();
    await page.locator('.tx-logs-find-input').fill('list_project');
    expect(await rows().count()).toBe(2);
    await page.locator('.tx-logs-find-input').fill('no such words');
    await page.waitForSelector('.ta-empty');
    expect(await page.locator('.ta-panel[data-panel="logs"] .ta-empty').innerText()).toBe('No line matches. Show All and clear Find to see all 5.');
    await page.locator('.tx-logs-find-input').fill('');
    expect(await rows().count()).toBe(5);
  });

  it('Pause stops the reading (a line that arrives is not shown); Go live shows it: the turn waits on a person, and is then denied', async () => {
    await page.locator('.ta-tool[data-tool="Pause"]').click();
    await page.waitForSelector('.tx-logs-paused');
    expect(await page.locator('.tx-logs-paused').innerText()).toBe('Paused: new lines are not read until you go live.');
    const turn = send('write a note');
    // the companion's own log has the NEEDS YOU; the paused page still shows five lines
    let ask = '';
    for (let i = 0; i < 100 && !ask; i++) {
      const l = await (await fetch(`${origin}/api/master/log`, { headers: auth() })).json();
      const needs = (l.events as Array<{ key: string; tag: string }>).find((e) => e.tag === 'chat.needs_you');
      if (needs) ask = JSON.parse((await (await fetch(`${origin}${RUN_LOG_ROW}?key=${encodeURIComponent(needs.key)}`, { headers: auth() })).json()).raw).payload.ask;
      else await new Promise((r) => setTimeout(r, 100));
    }
    expect(ask).toMatch(/^ask-/);
    await page.waitForTimeout(2200);
    expect(await rows().count()).toBe(5);
    await page.locator('.ta-tool[data-tool="Go live"]').click();
    await page.waitForSelector('.tx-logs-table tbody tr[data-tag="chat.needs_you"]', { timeout: 15_000 });
    const needs = rows('[data-tag="chat.needs_you"]');
    expect(await needs.getAttribute('data-tone')).toBe('attention');
    expect(await needs.locator('td').nth(3).innerText()).toBe('NEEDS YOU: write_project_file waits for a person');
    expect(await needs.locator('td').nth(4).innerText()).toBe('waits on you');
    await shot('3-needs-you');
    expect((await (await fetch(`${origin}/api/chat/answer`, { method: 'POST', headers: auth(), body: JSON.stringify({ id: ask, choice: 'deny' }) })).json()).ok).toBe(true);
    expect(await turn).toContain('event: done');
    await page.waitForFunction(() => document.querySelectorAll('.tx-logs-table tbody tr[data-tag="chat.turn.end"]').length === 2, null, { timeout: 20_000 });
    const tail = await rows().evaluateAll((trs) => trs.filter((tr) => tr.getAttribute('data-kind') === 'chat').slice(4).map((tr) => [tr.getAttribute('data-tag'), (tr.children[4] as HTMLElement).innerText, tr.getAttribute('data-tone')]));
    expect(tail).toEqual([
      ['chat.turn.start', '—', 'quiet'], ['chat.tool', 'asked', 'quiet'], ['chat.needs_you', 'waits on you', 'attention'], ['chat.answer', 'denied', 'attention'],
      ['chat.tool', 'refused', 'attention'], ['chat.turn.end', 'answered', 'quiet'],
    ]);
  });

  it('the short menu stays among its five pages; All pages shows every page; folding the rail there brings the short menu back; Help says how Master and Logs are used', async () => {
    await page.locator('.ta-rail-item[data-nav="models"]').click();
    await page.waitForSelector('.ta-page[data-page="models"]');
    expect(await page.locator('.ta-rail.is-short').count()).toBe(1);
    expect(await page.locator('.ta-rail-item[aria-current="page"]').innerText()).toContain('Providers');
    await page.locator('.ta-rail-item[data-nav="settings"]').click();
    await page.waitForSelector('.ta-page[data-page="settings"]');
    expect(await page.locator('.ta-rail.is-short .ta-rail-item[aria-current="page"]').innerText()).toContain('Options');
    await page.locator('.ta-rail-all').click();
    await page.waitForSelector('.ta-rail:not(.is-short) .ta-rail-item[data-nav="chat"]');
    expect(await page.locator('.ta-rail-item').count()).toBe(22);
    expect(await page.locator('.ta-rail-item[data-nav="logs"] .ta-rail-title').innerText()).toBe('Logs');
    // every page is shown from here on, also on the next of the five
    await page.locator('.ta-rail-item[data-nav="help"]').click();
    await page.waitForSelector('.ta-page[data-page="help"]');
    expect(await page.locator('.ta-rail.is-short').count()).toBe(0);
    // folding the rail on one of the five is asking for the short menu again
    await page.locator('.ta-rail-fold').click();
    await page.waitForSelector('.ta-rail.is-short');
    expect(await page.locator('.ta-rail.is-short .ta-rail-item').count()).toBe(6);
    // Help says how the two pages are used: the message line’s keys on Master, the keys in Logs, and where the log is kept
    const help = page.locator('.ta-page[data-page="help"]');
    expect(await help.locator('[data-panel="keys"] tbody tr', { hasText: 'Master · the message line' }).count()).toBe(4);
    expect(await help.locator('[data-panel="keys"] tbody tr button.ta-link', { hasText: /^Logs$/ }).count()).toBe(1);
    const kept = help.locator('[data-panel="kept"] li', { has: page.locator('p.tx-help-title', { hasText: /^The log$/ }) });
    expect(await kept.locator('p.ta-muted').innerText()).toContain('what a NEEDS YOU asked are not written there');
    expect(await help.locator('[data-panel="kept"] li p.tx-help-title', { hasText: /^Sessions$/ }).count()).toBe(1);
    // its link opens the page it names
    await kept.locator('button.ta-link').click();
    await page.waitForSelector('.tx-logs-table tbody tr');
    expect(await page.locator('.ta-rail-item[aria-current="page"]').innerText()).toContain('Logs');
    await shot('4-menu');
  });

  it('on a phone (390 × 844): a line is its time, what happened and its state, whole; a tapped line’s record comes into view; the drawer keeps every page', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await ctx.route('**/*', (route) => { const u = new URL(route.request().url()); if (u.origin === origin) return route.continue(); outside.push(u.href); return route.abort(); });
    await ctx.addInitScript(() => { try { localStorage.setItem('timmy-app:local-models', 'granted'); } catch { /* no storage */ } });
    const phone = await ctx.newPage();
    phone.on('pageerror', (e) => problems.push(`phone pageerror ${e.message}`));
    phone.on('console', (m) => { if (m.type() === 'error') problems.push(`phone console ${m.text()}`); });
    await phone.goto(`${origin}/app?page=logs#t=${token}`);
    await phone.waitForSelector('.tx-logs-table tbody tr', { timeout: 60_000 });
    const [wide, width] = await phone.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    expect(wide, 'the page does not scroll sideways').toBeLessThanOrEqual(width + 1);
    // a line there is two rows of text: its time and its state, then its words across the list's width
    const first = phone.locator('.tx-logs-table tbody tr').first();
    const cells = await first.locator('td').evaluateAll((tds) => tds.filter((td) => getComputedStyle(td).display !== 'none').map((td) => { const r = td.getBoundingClientRect(); return { c: td.className.split(' ')[0], x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), right: Math.round(r.right) }; }));
    expect(cells.map((c) => c.c)).toEqual(['tx-logs-time', 'tx-logs-what', 'tx-logs-state']);
    const [time0, what0, state0] = cells;
    expect(state0.y, 'the state is on the time’s row').toBe(time0.y);
    expect(what0.y, 'the words are under them').toBeGreaterThan(time0.y);
    expect(what0.w, 'the words have the list’s width').toBeGreaterThan(280);
    expect(Math.max(what0.right, state0.right), 'the whole line is on the screen').toBeLessThanOrEqual(width);
    for (const sel of ['.tx-logs-scroll', '.tx-logs-table']) {
      const [sw, cw] = await phone.locator(sel).evaluate((el) => [el.scrollWidth, el.clientWidth]);
      expect(sw, `${sel} does not scroll sideways`).toBeLessThanOrEqual(cw + 1);
    }
    // the time is whole (to the second), not cut
    const time = phone.locator('.tx-logs-table tbody tr').first().locator('.tx-logs-time');
    expect(await time.innerText()).toMatch(/^\d\d:\d\d:\d\d$/);
    expect(await time.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), 'the time fits its column').toBe(true);
    // a long line wraps instead of being cut: the denied write's line says all of it
    const denied = phone.locator('.tx-logs-table tbody tr[data-tag="chat.tool"]', { hasText: 'did not run' }).locator('.tx-logs-what');
    expect(await denied.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    // the record of a tapped line is under the lines there: it is brought into view
    await phone.locator('.tx-logs-table tbody tr[data-tag="chat.needs_you"]').tap();
    await phone.waitForSelector('.tx-logs-detail .tx-logs-raw');
    await phone.waitForFunction(() => { const r = document.querySelector('.tx-logs-detail')!.getBoundingClientRect(); return r.top >= 0 && r.top < window.innerHeight - 80; });
    expect(await phone.locator('.tx-logs-detail-title').innerText()).toContain('NEEDS YOU');
    // a phone has no short menu: its drawer keeps every page
    expect(await phone.locator('.ta-rail.is-short').count()).toBe(0);
    if (shots) { mkdirSync(shots, { recursive: true }); await phone.screenshot({ path: join(shots, '5-phone-record.png') }); await phone.screenshot({ path: join(shots, '5-phone-page.png'), fullPage: true }); }
    await phone.click('.ta-menu');
    await phone.waitForSelector('.ta-rail.is-open');
    expect(await phone.locator('.ta-rail-item').count()).toBe(22);
    if (shots) await phone.screenshot({ path: join(shots, '6-phone-drawer.png') });
    await phone.click('.ta-rail-item[data-nav="master"]');
    await phone.waitForSelector('.ta-page[data-page="master"]');
    await ctx.close();
  });

  it('the page asked only its own companion, and nothing it loaded failed', () => {
    expect(outside.join('\n')).toBe('');
    expect(problems.join('\n')).toBe('');
  });
});
