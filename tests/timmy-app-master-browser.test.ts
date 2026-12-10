/**
 * Round R23 (the operator's order of 2026-12-09, the dual master screen), in a real headless Chromium against the real
 * companion: the Master page. A person sees the agent's chat as a REPL beside a tldraw board of the run; `/` attaches a
 * skill of the project, `+ shell agents` opens a real session whose terminal is a node of the board, the person types
 * into it from the node, and a real agent turn then lists the sessions it may use, asks to type into that one (NEEDS YOU
 * on the page), and what it typed shows on the session's screen. The receipts are the session service's own.
 *
 * Real: the companion, its routes, the app's bundle, the chat's turn (src/agent's tool loop), the session service, tmux
 * (skipped, by name, on a machine with none), the receipts. FAKE, labelled: the model. It is a scripted stand-in for
 * Ollama (tests/fixtures/fake-ollama-chat.ts: no model behind it; its script asks for session_list and then for
 * session_send with the id that list returned). The session's program is /bin/sh: no harness runs here.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser, Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../scripts/canvas/build-app.mjs';
import { NOT_HERE } from '../src/companion/master.js';
import { startCompanionServer, type CompanionServer } from '../src/companion/server.js';
import { appRoot } from '../src/companion/timmy-app.js';
import { closeSession, listSessions } from '../src/session/service.js';
import { browserPath, launchBrowser } from './helpers/companion-page-kit.js';
import { startFakeOllama, textChunks, toolCallChunks, type FakeOllama } from './fixtures/fake-ollama-chat.js';

const hasTmux = spawnSync('tmux', ['-V'], { encoding: 'utf8' }).status === 0;
const MODEL = 'fake-qwen3:8b';
const shots = process.env.TIMMY_MASTER_SHOTS;

describe.skipIf(!browserPath || !hasTmux)('the Master page: the agent’s chat beside the run’s nodes (a FAKE model, real tmux)', () => {
  const kept = { TIMMY_REPO: process.env.TIMMY_REPO };
  let box = ''; let root = ''; let browser: Browser; let companion: CompanionServer; let ollama: FakeOllama; let origin = ''; let token = ''; let page: Page;
  const problems: string[] = [];
  const outside: string[] = [];

  beforeAll(async () => {
    if (!existsSync(join(appRoot(), 'dist', 'app.js'))) await buildApp();
    browser = await launchBrowser();
    box = mkdtempSync(join(tmpdir(), 'r23-master-browser-'));
    root = join(box, 'project');
    mkdirSync(join(root, 'skills', 'release-notes'), { recursive: true });
    writeFileSync(join(root, 'README.md'), '# a project\n');
    writeFileSync(join(root, 'skills', 'release-notes', 'SKILL.md'), '---\nname: Release notes\ndescription: Write release notes from the merged changes.\n---\n\n# Release notes\n\nList the merged changes, grouped by area.\n');
    ollama = await startFakeOllama({
      models: [{ name: MODEL, capabilities: ['completion', 'tools'] }],
      chat: [
        // the FAKE model's script: list the sessions it may use …
        () => ({ chunks: toolCallChunks(MODEL, [{ name: 'session_list', arguments: {} }]) }),
        // … then type into the one that list returned (its id read from the tool's own answer in this request) …
        (request) => {
          // (the tool's answer is a JSON string inside the request's JSON, so its quotes arrive escaped)
          const id = (/\bid\\?":\s*\\?"(s_[a-z0-9]{8,24})/.exec(JSON.stringify(request.messages ?? [])) ?? [])[1] ?? 's_none00000';
          return { chunks: toolCallChunks(MODEL, [{ name: 'session_send', arguments: { id, text: 'echo typed-by-the-FAKE-model-$((6*7))' } }]) };
        },
        // … then say so
        () => ({ chunks: textChunks(MODEL, ['FAKE answer: ', 'the session was typed into ', '(no model behind this).']), delayMs: 100 }),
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
    // the model the turn uses, chosen through the Chat's own route (the page's chooser is the Chat's test)
    const chosen = await fetch(`${origin}/api/chat/choose`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ source: 'ollama-local', model: MODEL }) });
    expect((await chosen.json()).ok, 'the FAKE model was chosen').toBe(true);

    const context = await browser.newContext({ viewport: { width: 1680, height: 1000 } });
    await context.route('**/*', (route) => { const u = new URL(route.request().url()); if (u.origin === origin) return route.continue(); outside.push(u.href); return route.abort(); });
    await context.addInitScript(() => { try { localStorage.setItem('timmy-app:local-models', 'granted'); } catch { /* no storage */ } document.addEventListener('securitypolicyviolation', (e) => console.error(`CSP ${e.effectiveDirective} ${e.blockedURI}`)); });
    page = await context.newPage();
    page.on('pageerror', (e) => problems.push(`pageerror ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') problems.push(`console ${m.text()}`); });
    await page.goto(`${origin}/app?page=master#t=${token}`);
    await page.waitForSelector('.ta-page[data-page="master"] .tx-master-split', { timeout: 60_000 });
  }, 600_000);
  afterAll(async () => {
    // every session this file opened is ended with its own tmux server
    try { for (const s of (listSessions(root, { by: 'person' }).json.sessions as Array<{ id: string }> | undefined) ?? []) closeSession(s.id, root, { by: 'person' }); } catch { /* none */ }
    await companion?.shutdown();
    await ollama?.close();
    await browser?.close();
    for (const [k, v] of Object.entries(kept)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    if (box) rmSync(box, { recursive: true, force: true });
  });
  const shot = async (name: string) => { if (shots) { mkdirSync(shots, { recursive: true }); await page.screenshot({ path: join(shots, `${name}.png`) }); } };
  const input = () => page.locator('.tx-master-input');
  const session = '.tx-master-board .tx-master-session';

  it('opens as two panes: the REPL on the left, the board on the right with the agent’s node and the log; the facts in the band', async () => {
    await page.waitForSelector('.tx-master-board .tx-master-agent', { timeout: 60_000 });
    await page.waitForSelector('.tx-master-board .tx-master-log');
    expect(await page.locator('.ta-rail-item[data-nav="master"]').count()).toBe(1);
    const repl = (await page.locator('.tx-master-repl').boundingBox())!;
    const board = (await page.locator('.tx-master-board').boundingBox())!;
    expect(repl.x + repl.width).toBeLessThanOrEqual(board.x);
    expect(Math.min(repl.width, board.width)).toBeGreaterThan(320);
    await page.waitForFunction(() => /tmux/.test(document.querySelector('.ta-band')?.textContent || ''));
    const band = (await page.locator('.ta-band').innerText()).replace(/\s+/g, ' ');
    expect(band).toMatch(/PROJECT project/);
    expect(band).toMatch(new RegExp(`MODEL ${MODEL}`));
    expect(band).toMatch(/SESSIONS 0 open/);
    expect(band).toMatch(/ENGINE tmux/);
    // tldraw's own notice is never hidden: the SDK's licence state is said in words on the page
    await page.waitForFunction(() => /tldraw: /.test(document.querySelector('.tx-master-kept')?.textContent || ''));
    await shot('1-open');
  });

  it('/ lists the project’s skills; choosing one attaches it to the next message and puts its tag on the board', async () => {
    await input().fill('/');
    await page.waitForSelector('.tx-master-palette[data-mode="/"] [data-option="skill:release-notes"]');
    expect(await page.locator('.tx-master-palette [data-option="page:new"]').count()).toBe(1);
    await input().fill('/rel');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.tx-master-chips.is-next .tx-master-chip.is-skill');
    expect(await page.locator('.tx-master-chips.is-next').innerText()).toContain('/release-notes');
    await page.waitForSelector('.tx-master-board .tx-master-tag[data-tag="skill"][data-id="release-notes"]');
    expect(await input().inputValue()).toBe('');
  });

  it('+ shell agents opens a real session: its terminal is a node, the agent’s arrow reaches it, and typing in the node shows on its screen', async () => {
    await input().fill('+');
    await page.waitForSelector('.tx-master-palette[data-mode="+"] [data-option="h:rig"]');
    await input().fill('+ shell agents sends=3');
    await page.keyboard.press('Enter');
    await page.waitForSelector(`${session}[data-state="open"]`, { timeout: 30_000 });
    expect(await page.locator(session).count()).toBe(1);
    await page.waitForFunction(() => /opened s_[a-z0-9]+ · tmux · sh/.test(document.querySelector('.tx-master-lines')?.textContent || ''));
    const facts = (await page.locator(`${session} .tx-master-facts`).innerText()).replace(/\s+/g, ' ');
    expect(facts).toMatch(/engine tmux/);
    expect(facts).toMatch(/agents may use it · 0 of 3 sends used/);
    await page.locator(`${session} .tx-master-type-input`).fill('echo typed-in-the-node-$((2+3))');
    await page.keyboard.press('Enter');
    await page.waitForFunction((sel) => /typed-in-the-node-5/.test(document.querySelector(`${sel} .tx-master-term`)?.textContent || ''), session, { timeout: 30_000 });
    await page.waitForFunction(() => /1 open · 1 the agent may use/.test((document.querySelector('.ta-band')?.textContent || '').replace(/\s+/g, ' ')), null, { timeout: 15_000 });
    // the log node shows the service's own receipts of what the person did: the open and the send, sealed
    await page.waitForFunction(() => /send/.test(document.querySelector('.tx-master-log .tx-master-log-rows')?.textContent || ''), null, { timeout: 15_000 });
    const log = (await page.locator('.tx-master-log .tx-master-log-rows').innerText()).replace(/\s+/g, ' ');
    expect(log).toMatch(/done open · s_[a-z0-9…]+ · by a person/);
    expect(log).toMatch(/done send · s_[a-z0-9…]+ · by a person/);
    // the board holds the page's own arrow from the agent to the session it may use
    await page.waitForFunction(() => /board saved · revision \d+/.test(document.querySelector('.tx-master-kept')?.textContent || ''), null, { timeout: 15_000 });
    const desk = await (await fetch(`${origin}/api/app/desk?board=master-run`, { headers: { Authorization: `Bearer ${token}` } })).json();
    const records = Object.values(desk.snapshot.store) as Array<{ typeName: string; type?: string; meta?: { edge?: string; kind?: string } }>;
    expect(records.filter((r) => r.typeName === 'shape' && r.type === 'timmy-session')).toHaveLength(1);
    expect(records.filter((r) => r.typeName === 'shape' && r.type === 'arrow' && r.meta?.edge === 'timmy-master').map((r) => r.meta!.kind).sort()).toEqual(['attached', 'may-use']);
    await shot('2-session');
  });

  it('a real agent turn drives the session: session_list, then session_send asks the person; allowed once, what it typed is on the screen', async () => {
    const before = ollama.chats().length;
    await input().fill('Type a line into the shell session.');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.tx-master-repl .ta-needs[aria-label="NEEDS YOU"]', { timeout: 60_000 });
    const needs = await page.locator('.tx-master-repl .ta-needs').innerText();
    expect(needs).toContain('session_send');
    expect(needs).toMatch(/s_[a-z0-9]+: echo typed-by-the-FAKE-model/);
    expect(needs).toMatch(/types into a program running on this machine/);
    // nothing was typed while the person had not answered
    expect(await page.locator(`${session} .tx-master-term`).innerText()).not.toContain('typed-by-the-FAKE-model');
    await shot('3-needs-you');
    await page.locator('.tx-master-repl .ta-needs button[aria-label="Allow once"]').click();
    await page.waitForFunction((sel) => /typed-by-the-FAKE-model-42/.test(document.querySelector(`${sel} .tx-master-term`)?.textContent || ''), session, { timeout: 30_000 });
    await page.waitForFunction(() => /FAKE answer: the session was typed into/.test(document.querySelector('.tx-master-lines')?.textContent || ''), null, { timeout: 30_000 });
    // the agent's node listed the turn's tool calls as the loop ran them
    await page.waitForFunction(() => /1 of 3 sends used/.test(document.querySelector('.tx-master-session .tx-master-facts')?.textContent || ''), null, { timeout: 15_000 });
    // the message the model was sent carried the skill's text between its marks; the page shows it folded to a chip
    const asked = ollama.chats().slice(before);
    expect(asked.length).toBe(3);
    const sent = JSON.stringify(asked[0].messages);
    expect(sent).toContain('⟦attached skill release-notes sha256:');
    expect(sent).toContain('List the merged changes, grouped by area.');
    expect(sent).toContain('Type a line into the shell session.');
    expect(asked[0].tools.map((t: { function: { name: string } }) => t.function.name)).toEqual(expect.arrayContaining(['session_list', 'session_read', 'session_send', 'session_wait']));
    await page.waitForFunction(() => [...document.querySelectorAll('.tx-master-line.is-you')].some((l) => /Type a line into the shell session\./.test(l.textContent || '') && l.querySelector('.tx-master-chip.is-skill')), null, { timeout: 15_000 });
    expect(await page.locator('.tx-master-line.is-you .tx-master-you-text').last().innerText()).toBe('Type a line into the shell session.');
    // the log node shows the service's receipt of it: a send by an agent (each test of this file has a receipt store of its own)
    await page.waitForFunction(() => /by an agent/.test(document.querySelector('.tx-master-log')?.textContent || ''), null, { timeout: 15_000 });
    expect((await page.locator('.tx-master-log .tx-master-log-rows').innerText()).replace(/\s+/g, ' ')).toMatch(/done send · s_[a-z0-9…]+ · by an agent/);
    const agent = (await page.locator('.tx-master-agent .tx-master-agent-tools').innerText()).replace(/\s+/g, ' ');
    expect(agent).toMatch(/ran session_list/);
    expect(agent).toMatch(/ran session_send/);
    await shot('4-agent-drove-it');
  });

  it('the same act from somewhere else is refused and starts nothing; closing from the node ends the session', async () => {
    const r = await fetch(`${origin}/api/master/sessions`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.9' }, body: JSON.stringify({ program: ['/bin/sh'] }) });
    expect([r.status, (await r.json()).error]).toEqual([403, NOT_HERE]);
    const none = await fetch(`${origin}/api/master/state`);
    expect(none.status).toBe(401);
    expect((listSessions(root, { by: 'person' }).json.sessions as unknown[]).length).toBe(1);
    await page.locator(`${session} .tx-master-btn.is-close`).click();
    await page.waitForSelector(`${session}[data-state="closed"]`, { timeout: 30_000 });
    await page.waitForFunction(() => /0 open/.test((document.querySelector('.ta-band')?.textContent || '').replace(/\s+/g, ' ')), null, { timeout: 15_000 });
    expect(await page.locator(`${session} .tx-master-type-input`).count()).toBe(0);
    await shot('5-closed');
  });

  it('the page asked only its own companion, and nothing it loaded failed', () => {
    expect(outside.join('\n')).toBe('');
    expect(problems.join('\n')).toBe('');
  });
});
