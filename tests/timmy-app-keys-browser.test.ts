/**
 * Round R26 (the operator's order of 2026-12-17, 02:26: "why … does openrouter our main harness not even work or let me enter
 * an api? or ollama cloud or hugging face or orca router or anonrouter etc"), in a real headless Chromium against the real
 * companion: keys are entered on the Providers page (Models & accounts) and kept in the Timmy home.
 *
 *   1. what was wrong, reproduced: a saved OpenRouter key that OpenRouter refuses; the card now offers both ways on its own
 *      words promise ("Sign in again, or paste a new key"): the sign-in button and an open paste field;
 *   2. a key pasted into the field replaces the refused one: saved, checked, and the pasted text is nowhere on the page;
 *   3. Ollama Cloud takes a pasted key the same way;
 *   4. the other keys Timmy can use: Hugging Face, OrcaRouter, AnonRouter, Venice, Cloudflare, Roboflow, the tldraw licence;
 *      one is saved, shown by fingerprint, forgotten;
 *   5. the harness routes find what was saved (until R26 they read the environment only), the app's config hands the
 *      page the saved licence, and a session opened on a route is started with that route's key only;
 *   6. on the real server, the key routes need the launch token.
 *
 * Real: the companion, its routes, the app's bundle, providers.json in a Timmy home of this test.
 * FAKE, labelled: OpenRouter's key endpoint and ollama.com's model list are servers of this test on 127.0.0.1 (every request
 * this process sends to openrouter.ai or ollama.com goes to them; one for any other host fails the test). Every key is a FAKE
 * made here. No model is called and no session is opened.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser, BrowserContext, Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../scripts/canvas/build-app.mjs';
import { startCompanionServer, type CompanionServer } from '../src/companion/server.js';
import { appRoot } from '../src/companion/timmy-app.js';
import { browserPath, launchBrowser } from './helpers/companion-page-kit.js';
import { FakeSessionEngine } from './helpers/fake-session-engine.js';

const shots = process.env.TIMMY_MASTER_SHOTS;
const fake = (what: string): string => `FAKE-${what}-${randomBytes(10).toString('hex')}`;
const listen = (s: Server): Promise<string> => new Promise((r) => s.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${(s.address() as AddressInfo).port}`)));
const close = (s: Server): Promise<void> => new Promise((r) => { s.close(() => r()); s.closeAllConnections(); });

/** FAKE OpenRouter (its key endpoint) and FAKE ollama.com (its model list): each takes the keys in `good`, refuses the rest. */
function fakeProvider(path: string, body: string) {
  const good = new Set<string>();
  const seen: string[] = [];
  const server = createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    const k = (req.headers.authorization ?? '').replace(/^Bearer /, '');
    if (req.method === 'GET' && req.url === path) {
      if (good.has(k)) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(body); return; }
      res.writeHead(401, { 'Content-Type': 'application/json' }); res.end('{"error":{"message":"FAKE: no such key"}}');
      return;
    }
    res.writeHead(404); res.end();
  });
  return { server, good, seen };
}

describe.skipIf(!browserPath)('keys are entered on the Providers page and kept in the Timmy home (FAKE OpenRouter and ollama.com on 127.0.0.1; FAKE keys)', () => {
  const kept = { TIMMY_REPO: process.env.TIMMY_REPO };
  let box = ''; let root = ''; let home = ''; let browser: Browser; let companion: CompanionServer; let origin = ''; let token = '';
  let context: BrowserContext; let page: Page;
  const openrouter = fakeProvider('/api/v1/key', '{"data":{"label":"FAKE key"}}');
  const ollamaCom = fakeProvider('/api/tags', '{"models":[{"name":"fake-cloud-model-a"},{"name":"fake-cloud-model-b"}]}');
  const realFetch = globalThis.fetch;
  const left: string[] = [];
  /** records what a session's program would be started with; no program is started (tests/helpers/fake-session-engine.ts) */
  const engine = new FakeSessionEngine();
  const problems: string[] = [];
  const outside: string[] = [];
  const DEAD = fake('or-revoked');
  const models = '.ta-page[data-page="models"]';
  const card = (id: string) => `${models} .ta-provider[data-provider="${id}"]`;
  const row = (id: string) => `${models} .ta-keyrow[data-key="${id}"]`;
  const providers = (): Record<string, unknown> => JSON.parse(readFileSync(join(home, 'providers.json'), 'utf8')) as Record<string, unknown>;
  const api = (path: string, init: RequestInit = {}) => realFetch(`${origin}${path}`, { ...init, headers: { ...(init.headers as Record<string, string> | undefined ?? {}), Authorization: `Bearer ${token}` } });
  const shot = async (name: string) => { if (shots) { mkdirSync(shots, { recursive: true }); await page.screenshot({ path: join(shots, `${name}.png`), fullPage: true }); } };
  /** Everything a person or a script of the page could read: the document, and what the browser keeps for the page. */
  const pageHolds = (text: string) => page.evaluate((t) => {
    const fields = [...document.querySelectorAll('input, textarea')].map((e) => (e as HTMLInputElement).value).join('\n');
    const stored = [localStorage, sessionStorage].map((s) => { try { return JSON.stringify({ ...s }); } catch { return ''; } }).join('\n');
    return document.documentElement.outerHTML.includes(t) || fields.includes(t) || stored.includes(t) || location.href.includes(t);
  }, text);
  /** A card's name and state word. (Once a provider's Rive face is drawn and fed, the face draws the word and the heading's
   *  chip is hidden so it is not said twice: the word is read from the chip's own attribute, which is there either way.) */
  const stateOf = (sel: string) => page.locator(`${sel} .ta-provider-name`).evaluate((h) => `${(h.firstChild?.textContent || '').trim()} ${h.querySelector('.ta-state')?.getAttribute('data-state-word') || ''}`.trim());
  const paste = async (form: string, value: string) => {
    const input = page.locator(`${form} .ta-keyform-input`);
    await input.fill(value);
    await page.locator(`${form} button[type="submit"]`).click();
  };

  beforeAll(async () => {
    if (!existsSync(join(appRoot(), 'dist', 'app.js'))) await buildApp();
    const routes: Record<string, string> = { 'https://openrouter.ai': await listen(openrouter.server), 'https://ollama.com': await listen(ollamaCom.server) };
    // every request this process sends for a provider goes to its FAKE; one for any other host is recorded and fails the test
    vi.stubGlobal('fetch', (async (input: string | URL | Request, init?: RequestInit) => {
      const u = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url);
      const to = routes[u.origin];
      if (to) return realFetch(`${to}${u.pathname}${u.search}`, init);
      if (u.hostname === '127.0.0.1' || u.hostname === 'localhost') return realFetch(input, init);
      left.push(u.origin);
      throw new Error(`a request left this computer: ${u.origin}`);
    }) as typeof fetch);
    browser = await launchBrowser();
    box = mkdtempSync(join(tmpdir(), 'r26-keys-'));
    root = join(box, 'project');
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, 'README.md'), '# a project\n');
    home = process.env.TIMMY_HOME!;
    mkdirSync(home, { recursive: true, mode: 0o700 });
    // what was on the operator's Mac: a saved OpenRouter key that OpenRouter no longer takes (a FAKE here)
    writeFileSync(join(home, 'providers.json'), JSON.stringify({ ollama_host: 'http://127.0.0.1:9', openrouter_api_key: DEAD }), { mode: 0o600 });
    const env = { TIMMY_HOME: home, TIMMY_SETTINGS_DIR: process.env.TIMMY_SETTINGS_DIR, PATH: process.env.PATH };
    process.env.TIMMY_REPO = root;
    companion = await startCompanionServer(0, { chatEnv: env, workspace: { env }, master: { sessionOpts: { engine } } });
    origin = `http://127.0.0.1:${companion.port}`;
    token = /#t=([0-9a-f]{64})$/.exec(companion.url)![1];
    context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    await context.route('**/*', (route) => { const u = new URL(route.request().url()); if (u.origin === origin) return route.continue(); outside.push(u.href); return route.abort(); });
    await context.addInitScript(() => { document.addEventListener('securitypolicyviolation', (e) => console.error(`CSP ${e.effectiveDirective} ${e.blockedURI}`)); });
    page = await context.newPage();
    page.on('pageerror', (e) => problems.push(`pageerror ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') problems.push(`console ${m.text()}`); });
    await page.goto(`${origin}/app?page=models#t=${token}`);
    await page.waitForSelector(card('openrouter'), { timeout: 60_000 });
    await page.waitForSelector(row('huggingface'), { timeout: 30_000 });
  }, 600_000);
  afterAll(async () => {
    await companion?.shutdown();
    await browser?.close();
    vi.unstubAllGlobals();
    await Promise.all([close(openrouter.server), close(ollamaCom.server)]);
    for (const [k, v] of Object.entries(kept)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    if (box) rmSync(box, { recursive: true, force: true });
  });

  it('1. a saved key OpenRouter refuses: the card offers the sign-in and an open field to paste a new key (it offered neither)', async () => {
    expect(await stateOf(card('openrouter'))).toBe('OpenRouter saved, not checked');
    await page.locator(`${card('openrouter')} button`, { hasText: /^Check$/ }).click();
    await page.waitForFunction((sel) => document.querySelector(`${sel} .ta-provider-name .ta-state`)?.getAttribute('data-state-word') === 'refused', card('openrouter'), { timeout: 15_000 });
    expect(await stateOf(card('openrouter'))).toBe('OpenRouter refused');
    expect(await page.locator(`${card('openrouter')} .ta-provider-line`).innerText()).toMatch(/OpenRouter did not take the key \(key [0-9a-f]{12}\) from providers\.json in the Timmy home \(0600\): it is invalid or was revoked\./);
    // both ways on are there now
    await expect.poll(() => page.locator(`${card('openrouter')} button`, { hasText: 'Sign in with OpenRouter' }).count()).toBe(1);
    expect(await page.locator(`${card('openrouter')} details[data-keyfor="openrouter"]`).getAttribute('open')).not.toBeNull();
    const field = page.locator(`${card('openrouter')} .ta-keyform-input`);
    expect(await field.isVisible()).toBe(true);
    expect(await field.getAttribute('type'), 'a key is never shown as it is typed').toBe('password');
    expect(await field.getAttribute('autocomplete')).toBe('off');
    expect(await page.locator(`${card('openrouter')} .ta-keyform button[type="submit"]`).isDisabled(), 'nothing to save yet').toBe(true);
    await shot('keys-1-refused');
  });

  it('2. a key pasted into the field replaces the refused one: saved in the Timmy home, checked, and the pasted text is nowhere on the page', async () => {
    const key = fake('or-pasted');
    openrouter.good.add(key);
    await paste(`${card('openrouter')} .ta-keyform`, key);
    await page.waitForFunction((sel) => document.querySelector(`${sel} .ta-provider-name .ta-state`)?.getAttribute('data-state-word') === 'checked', card('openrouter'), { timeout: 20_000 });
    expect(await stateOf(card('openrouter'))).toBe('OpenRouter checked');
    // the card says how it went, in one place: its state word and its line (the form adds no second line)
    expect(await page.locator(`${card('openrouter')} .ta-provider-line`).innerText()).toMatch(/^Checked just now: OpenRouter took the key \(key [0-9a-f]{12}\) from providers\.json in the Timmy home \(0600\)/);
    expect(await page.locator(`${card('openrouter')} .ta-keyform .ta-result`).count()).toBe(0);
    expect(await page.locator(`${card('openrouter')} details[data-keyfor="openrouter"]`).getAttribute('open'), 'the field folds away once the key is taken').toBeNull();
    // kept where the chat reads it, readable by the person only; the refused one is gone
    expect(providers().openrouter_api_key).toBe(key);
    expect(statSync(join(home, 'providers.json')).mode & 0o777).toBe(0o600);
    expect(providers().ollama_host, 'what the file held beside it is kept').toBe('http://127.0.0.1:9');
    // the field is empty again, and the key is in nothing the page holds or the records dock lists
    expect(await page.locator(`${card('openrouter')} .ta-keyform-input`).inputValue()).toBe('');
    expect(await pageHolds(key)).toBe(false);
    expect(await pageHolds(DEAD)).toBe(false);
    // a checked key: the sign-in is not pushed any more; the field is one press away, and the key can be forgotten
    expect(await page.locator(`${card('openrouter')} button`, { hasText: 'Sign in with OpenRouter' }).count()).toBe(0);
    expect(await page.locator(`${card('openrouter')} details[data-keyfor="openrouter"] summary`).innerText()).toBe('Paste a new key');
    expect(await page.locator(`${card('openrouter')} button`, { hasText: 'Forget the saved key' }).count()).toBe(1);
    expect(openrouter.seen.every((s) => s === 'GET /api/v1/key'), 'only the key endpoint was asked: no model was called').toBe(true);
    await shot('keys-2-pasted');
  });

  it('3. a bad paste is refused in words that do not repeat it; Ollama Cloud takes a pasted key the same way', async () => {
    await paste(`${card('ollama-cloud')} .ta-keyform`, 'too short');
    await page.waitForSelector(`${card('ollama-cloud')} .ta-keyform .ta-result`);
    expect(await page.locator(`${card('ollama-cloud')} .ta-keyform .ta-result`).innerText()).toMatch(/that is not one Ollama Cloud key|20 to 512 characters/);
    expect(providers()).not.toHaveProperty('ollama_cloud_api_key');
    const key = fake('ollama-cloud');
    ollamaCom.good.add(key);
    await paste(`${card('ollama-cloud')} .ta-keyform`, key);
    await page.waitForFunction((sel) => document.querySelector(`${sel} .ta-provider-name .ta-state`)?.getAttribute('data-state-word') === 'checked', card('ollama-cloud'), { timeout: 20_000 });
    expect(await stateOf(card('ollama-cloud'))).toBe('Ollama cloud checked');
    expect(providers().ollama_cloud_api_key).toBe(key);
    expect(await pageHolds(key)).toBe(false);
  });

  it('4. the other keys Timmy can use: each by name, one saved and shown by its fingerprint, then forgotten', async () => {
    const names = await page.locator(`${models} .ta-keyrow .ta-keyrow-name`).evaluateAll((els) => els.map((e) => (e.textContent || '').replace(/\s+/g, ' ').trim()));
    expect(names).toEqual(['Hugging Face not set', 'OrcaRouter not set', 'AnonRouter not set', 'Venice not set', 'Cloudflare API token not set', 'Cloudflare account id not set', 'Roboflow not set', 'tldraw licence not set']);
    const hf = fake('hf-token');
    await paste(`${row('huggingface')} .ta-keyform`, hf);
    await page.waitForFunction((sel) => /saved/.test(document.querySelector(`${sel} .ta-keyrow-name`)?.textContent || ''), row('huggingface'), { timeout: 15_000 });
    expect((await page.locator(`${row('huggingface')} .ta-keyrow-facts`).innerText()).replace(/\s+/g, ' ')).toMatch(/^HF_TOKEN · key [0-9a-f]{12} · Saved in the Timmy home \(providers\.json, 0600\)\.$/);
    expect(providers().hf_token).toBe(hf);
    expect(await pageHolds(hf)).toBe(false);
    // an id is not a secret: typed in a plain field, shown as it is
    expect(await page.locator(`${row('cloudflare-account')} .ta-keyform-input`).getAttribute('type')).toBe('text');
    await paste(`${row('cloudflare-account')} .ta-keyform`, 'acctfake123');
    await page.waitForFunction((sel) => /acctfake123/.test(document.querySelector(`${sel} .ta-keyrow-facts`)?.textContent || ''), row('cloudflare-account'), { timeout: 15_000 });
    await shot('keys-4-other-keys');
    // forgotten: gone from the file, the row says not set
    await page.locator(`${row('huggingface')} button`, { hasText: /^Forget$/ }).click();
    await page.waitForFunction((sel) => /not set/.test(document.querySelector(`${sel} .ta-keyrow-name`)?.textContent || ''), row('huggingface'), { timeout: 15_000 });
    expect(providers()).not.toHaveProperty('hf_token');
    // one line about the key, the latest: the form's "Saved, not checked" is taken down when the row says "Forgotten"
    await expect.poll(() => page.locator(`${row('huggingface')} .ta-result`).allInnerTexts()).toEqual(['Forgotten: providers.json in the Timmy home no longer holds the Hugging Face token.']);
  });

  it('5. the harness routes find what was saved, the app’s config hands the page the saved licence, and a session gets its route’s key only', async () => {
    const anon = fake('anonrouter');
    const licence = `tldraw-FAKE-${randomBytes(40).toString('hex')}`;
    await paste(`${row('anonrouter')} .ta-keyform`, anon);
    await page.waitForFunction((sel) => /saved/.test(document.querySelector(`${sel} .ta-keyrow-name`)?.textContent || ''), row('anonrouter'), { timeout: 15_000 });
    await paste(`${row('tldraw')} .ta-keyform`, licence);
    await page.waitForFunction((sel) => /saved/.test(document.querySelector(`${sel} .ta-keyrow-name`)?.textContent || ''), row('tldraw'), { timeout: 15_000 });
    const state = await api('/api/master/state');
    expect(state.status).toBe(200);
    const text = await state.text();
    const endpoints = (JSON.parse(text) as { endpoints: Array<Record<string, unknown>> }).endpoints;
    const of = (id: string) => endpoints.find((e) => e.id === id)!;
    // (until R26 a route read the environment only: with the key only in the Timmy home, OpenRouter read "NOT set" here)
    expect(of('openrouter')).toMatchObject({ key_env: 'OPENROUTER_API_KEY', key_set: true });
    expect(of('anonrouter')).toMatchObject({ base_url: 'https://api.anonrouter.ai/v1', key_env: 'ANONROUTER_API_KEY', key_set: true });
    expect(of('cloudflare')).toMatchObject({ key_set: false, url_env_set: true });
    expect(of('huggingface')).toMatchObject({ key_set: false });
    expect(of('venice')).toMatchObject({ key_set: false });
    for (const secret of [anon, String(providers().openrouter_api_key), String(providers().ollama_cloud_api_key)]) expect(text.includes(secret), 'no key is in what the Master page reads').toBe(false);
    // the licence is the one thing the page is handed (tldraw checks it in the page)
    const config = await (await api('/api/app/config')).json() as { licenseKey: string | null };
    expect(config.licenseKey).toBe(licence);
    // a session opened on a route is started with that route's key and nothing else that was saved: not the other providers'
    // keys, not the licence, and not this route's key under its own name (a recording engine: no program is started)
    const opened = await api('/api/master/sessions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ program: ['x'], route: 'anonrouter:some-model' }) });
    expect(opened.ok, await opened.clone().text()).toBe(true);
    const given = engine.opened.at(-1)!.env;
    expect(given).toMatchObject({ OPENAI_API_KEY: anon, OPENAI_BASE_URL: 'https://api.anonrouter.ai/v1', OPENAI_MODEL: 'some-model', TIMMY_SESSION_ENDPOINT: 'anonrouter' });
    for (const name of ['ANONROUTER_API_KEY', 'OPENROUTER_API_KEY', 'OLLAMA_API_KEY', 'TLDRAW_LICENSE_KEY', 'CLOUDFLARE_ACCOUNT_ID']) expect(given[name], name).toBeUndefined();
    for (const secret of [licence, String(providers().openrouter_api_key), String(providers().ollama_cloud_api_key)]) expect(JSON.stringify(given).includes(secret)).toBe(false);
  });

  it('6. on the real server the key routes need the launch token, and a request from another site is refused', async () => {
    for (const [method, path] of [['GET', '/api/keys'], ['POST', '/api/keys/huggingface'], ['DELETE', '/api/keys/anonrouter'], ['POST', '/api/connections/openrouter/key'], ['POST', '/api/connections/ollama-cloud/key'], ['DELETE', '/api/connections/openrouter'], ['GET', '/api/connections']] as const) {
      const r = await realFetch(`${origin}${path}`, { method, ...(method === 'POST' ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: fake('must-not-be-saved'), value: fake('must-not-be-saved') }) } : {}) });
      expect(r.status, `${method} ${path} without the token`).toBe(401);
    }
    const foreign = await realFetch(`${origin}/api/keys/huggingface`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example', Authorization: `Bearer ${token}` }, body: JSON.stringify({ value: fake('from-another-site') }) });
    expect(foreign.status).toBe(403);
    // nothing of those requests was saved or removed
    expect(providers()).not.toHaveProperty('hf_token');
    expect(providers()).toHaveProperty('anonrouter_api_key');
    expect(String(providers().openrouter_api_key)).toMatch(/^FAKE-or-pasted-/);
  });

  it('the page asked only its own companion, the companion asked only the FAKE providers, and nothing failed but the refused paste', () => {
    expect(outside.join('\n')).toBe('');
    expect(left.join('\n')).toBe('');
    // (the one line is the browser's own note of the refused paste of step 3: a 400 is how the companion says "not a key")
    expect(problems).toEqual(['console Failed to load resource: the server responded with a status of 400 (Bad Request)']);
    expect(ollamaCom.seen.every((s) => s === 'GET /api/tags')).toBe(true);
  });
});
