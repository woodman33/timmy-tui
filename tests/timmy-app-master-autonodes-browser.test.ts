/**
 * Round R24, slice 2 (the operator's order of 2026-12-09, 15:15: "autonodes that pop up as you chat with the agent and it
 * brings up more harnesses … the nodes will have a visual log pane"), in a real headless Chromium against the real
 * companion: the Master board adds nodes by itself, and every node lists its own lines of the project's log.
 *
 *   1. a turn that calls a tool: the tool's node appears with a solid arrow from the agent (the call is in the log), and the
 *      agent's node lists the turn's steps;
 *   2. the agent asks for a harness session (session_propose): the plan's node appears, NOTHING has started; the person
 *      presses Open on the node (the native Rive ActionButton): the session starts in the plan's place, the agent is told
 *      its id, types into it after a NEEDS YOU, and the arrow to it becomes solid;
 *   3. the agent asks again and the person presses Dismiss: nothing starts, the agent is told, the refusal is sealed.
 *
 * Real: the companion, its routes, the app's bundle, the chat's turn (src/agent's tool loop), the session service, tmux
 * (skipped, by name, on a machine with none), the receipts, the project's log. FAKE, labelled: the model (a scripted
 * stand-in for Ollama, tests/fixtures/fake-ollama-chat.ts: no model behind it), and the harness: `rig` here is a shell
 * script of this test on the PATH that prints a line and becomes /bin/sh. No real harness and no real model runs.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser, Page } from 'playwright';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../scripts/canvas/build-app.mjs';
import { startCompanionServer, type CompanionServer } from '../src/companion/server.js';
import { appRoot } from '../src/companion/timmy-app.js';
import { closeSession, listSessions, pendingPlans } from '../src/session/service.js';
import { readChain } from '../src/utils/receipts.js';
import { browserPath, launchBrowser } from './helpers/companion-page-kit.js';
import { startFakeOllama, textChunks, toolCallChunks, type FakeOllama } from './fixtures/fake-ollama-chat.js';

const hasTmux = spawnSync('tmux', ['-V'], { encoding: 'utf8' }).status === 0;
const MODEL = 'fake-qwen3:8b';
const shots = process.env.TIMMY_MASTER_SHOTS;

describe.skipIf(!browserPath || !hasTmux)('the Master board: nodes the run adds, each with its own log (a FAKE model, a FAKE harness program, real tmux)', () => {
  const kept = { TIMMY_REPO: process.env.TIMMY_REPO, PATH: process.env.PATH, TIMMY_STORE: process.env.TIMMY_STORE };
  let box = ''; let root = ''; let browser: Browser; let companion: CompanionServer; let ollama: FakeOllama; let origin = ''; let token = ''; let page: Page;
  const problems: string[] = [];
  const outside: string[] = [];
  /** the session id the FAKE model reads out of session_propose's answer in the request it is sent */
  const idIn = (request: Record<string, any>): string => (/\bid\\?":\s*\\?"(s_[a-z0-9]{8,24})/.exec(JSON.stringify(request.messages ?? [])) ?? [])[1] ?? 's_none00000';

  beforeAll(async () => {
    if (!existsSync(join(appRoot(), 'dist', 'app.js'))) await buildApp();
    browser = await launchBrowser();
    box = mkdtempSync(join(tmpdir(), 'r24-autonodes-'));
    root = join(box, 'project');
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, 'README.md'), '# a project\n');
    // the FAKE harness: a program named rig on the PATH (the harness table's own name for it), which is a shell
    const bin = join(box, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'rig'), '#!/bin/sh\necho "FAKE rig: a shell script of the test, standing in for the harness"\nexec /bin/sh\n');
    chmodSync(join(bin, 'rig'), 0o755);
    process.env.PATH = `${bin}:${process.env.PATH}`;
    ollama = await startFakeOllama({
      models: [{ name: MODEL, capabilities: ['completion', 'tools'] }],
      chat: [
        // turn 1: a tool that needs nobody, then an answer
        () => ({ chunks: toolCallChunks(MODEL, [{ name: 'get_current_time', arguments: {} }]) }),
        () => ({ chunks: textChunks(MODEL, ['FAKE answer: ', 'the clock was read.']) }),
        // turn 2: ask for a harness session; once the person opened it, type into it; then say so
        () => ({ chunks: toolCallChunks(MODEL, [{ name: 'session_propose', arguments: { harness: 'rig', minutes: 5, sends: 3, why: 'FAKE reason: to refactor the parser' } }]) }),
        (request) => ({ chunks: toolCallChunks(MODEL, [{ name: 'session_send', arguments: { id: idIn(request), text: 'echo typed-into-the-FAKE-rig-$((40+2))' } }]) }),
        () => ({ chunks: textChunks(MODEL, ['FAKE answer: ', 'rig was opened by you and given a line.']) }),
        // turn 3: ask for another; the person dismisses it
        () => ({ chunks: toolCallChunks(MODEL, [{ name: 'session_propose', arguments: { harness: 'rig', minutes: 7, sends: 1 } }]) }),
        () => ({ chunks: textChunks(MODEL, ['FAKE answer: ', 'understood, nothing was opened.']) }),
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
    await page.waitForSelector('.tx-master-board .tx-master-agent', { timeout: 60_000 });
  }, 600_000);
  afterAll(async () => {
    try { for (const s of (listSessions(root, { by: 'person' }).json.sessions as Array<{ id: string }> | undefined) ?? []) closeSession(s.id, root, { by: 'person' }); } catch { /* none */ }
    await companion?.shutdown();
    await ollama?.close();
    await browser?.close();
    for (const [k, v] of Object.entries(kept)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    if (box) rmSync(box, { recursive: true, force: true });
  });
  // As on a person's computer: no TIMMY_STORE, so the session service seals into the project's own store, where the chat's
  // receipts and events already go and where the page's log is read. (The suite's setup gives every test a store of its own
  // through TIMMY_STORE; this file's tests are one journey in one project, so each of them takes that override off.)
  beforeEach(() => { delete process.env.TIMMY_STORE; });
  const shot = async (name: string) => { if (shots) { mkdirSync(shots, { recursive: true }); await page.screenshot({ path: join(shots, `${name}.png`) }); } };
  const input = () => page.locator('.tx-master-input');
  const say = async (words: string) => { await input().fill(words); await page.keyboard.press('Enter'); };
  const answered = (words: RegExp) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector('.tx-master-lines')?.textContent || ''), words.source, { timeout: 60_000 });
  /** The page's own arrows in the board the project SAVED (kind and dash), read until they are what is expected. */
  const savedArrows = async (expected: string[]): Promise<string[]> => {
    const end = Date.now() + 25_000;
    let last: string[] = [];
    for (;;) {
      const desk = await (await fetch(`${origin}/api/app/desk?board=master-run`, { headers: { Authorization: `Bearer ${token}` } })).json();
      const store = desk && desk.snapshot && desk.snapshot.store ? desk.snapshot.store : {};
      last = (Object.values(store) as Array<{ typeName: string; type?: string; meta?: { edge?: string; kind?: string }; props?: { dash?: string } }>)
        .filter((r) => r.typeName === 'shape' && r.type === 'arrow' && r.meta?.edge === 'timmy-master').map((r) => `${r.meta!.kind}:${r.props!.dash}`).sort();
      if (JSON.stringify(last) === JSON.stringify(expected) || Date.now() > end) return last;
      await new Promise((ok) => setTimeout(ok, 300));
    }
  };
  const agentLog = '.tx-master-agent .tx-master-pane-rows';
  const plan = '.tx-master-board .tx-master-plan';
  const session = '.tx-master-board .tx-master-session';

  it('before any turn: the agent’s node has a log pane that says nothing is listed yet; no tool node, no plan node', async () => {
    await page.waitForFunction((sel) => /No step of the agent is in the project’s log yet/.test(document.querySelector(sel)?.textContent || ''), agentLog, { timeout: 20_000 });
    expect(await page.locator('.tx-master-agent .tx-master-pane').getAttribute('data-lines')).toBe('0');
    expect(await page.locator('.tx-master-board .tx-master-tool').count()).toBe(0);
    expect(await page.locator(plan).count()).toBe(0);
  });

  it('a turn that calls a tool: the tool’s node appears by itself with its call, the agent’s log lists the turn’s steps, and the arrow is solid', async () => {
    await say('What time is it?');
    await answered(/FAKE answer: the clock was read\./);
    const tool = '.tx-master-board .tx-master-tool[data-tool="get_current_time"]';
    await page.waitForSelector(`${tool}[data-last="ran"]`, { timeout: 20_000 });
    expect(await page.locator('.tx-master-board .tx-master-tool').count()).toBe(1);
    const words = (await page.locator(tool).innerText()).replace(/\s+/g, ' ');
    expect(words).toMatch(/^TOOL get_current_time ran called 1 time by the agent LOG 1 line/);
    expect(await page.locator(`${tool} .tx-master-pane-rows li`).count()).toBe(1);
    expect((await page.locator(`${tool} .tx-master-pane-rows li`).innerText()).replace(/\s+/g, ' ')).toMatch(/^\d\d:\d\d:\d\d ran [\w-]{6,10}$/);
    // the agent's own log: the turn's start, the call as one line with how it ended, the turn's end with its receipt
    await page.waitForFunction((sel) => /turn answered · \d+ steps?/.test(document.querySelector(sel)?.textContent || ''), agentLog, { timeout: 20_000 });
    const lines = (await page.locator(`${agentLog} li`).allInnerTexts()).map((l) => l.replace(/\s+/g, ' ').replace(/^\d\d:\d\d:\d\d /, ''));
    expect(lines[0]).toBe(`turn started · ${MODEL} · this computer`);
    expect(lines[1]).toBe('ran get_current_time');
    expect(lines[2]).toMatch(new RegExp(`^turn answered · \\d+ steps? · ${MODEL} · receipt [0-9a-f]{12}$`));
    expect(lines).toHaveLength(3);
    expect(await savedArrows(['called:solid'])).toEqual(['called:solid']);
    await shot('6-tool-node');
  });

  it('the agent asks for a harness: its plan is a node and NOTHING has started; Open on the node starts it as the person’s act, and the agent goes on', async () => {
    const before = ollama.chats().length;
    await say('Bring up rig for the parser.');
    await page.waitForSelector(`${plan}[data-state="waiting"]`, { timeout: 30_000 });
    // nothing has started: no session in the project, no terminal, the plan waits
    expect((listSessions(root, { by: 'person' }).json.sessions as unknown[])).toHaveLength(0);
    expect(pendingPlans(root)).toHaveLength(1);
    expect(await page.locator(session).count()).toBe(0);
    const node = (await page.locator(plan).innerText()).replace(/\s+/g, ' ');
    expect(node).toMatch(/^ASKED rig waits for you The agent asks for this session\. Nothing has started: it starts only when you open it\./);
    expect(node).toContain('program rig (rig)');
    expect(node).toContain('agents may use it for 5 minutes, up to 3 sends');
    expect(node).toContain('the agent’s own words FAKE reason: to refactor the parser');
    // the conversation says so too, in the page's own words
    await page.waitForFunction(() => /The agent asks for a session: rig · 5 minutes, up to 3 sends\. Nothing has started\./.test(document.querySelector('.tx-master-lines')?.textContent || ''), null, { timeout: 15_000 });
    await shot('7-plan-node');
    // the person's own press, on the native Rive button
    await page.locator(`${plan} button[aria-label="Open rig"]`).click();
    await page.waitForSelector(`${session}[data-state="open"]`, { timeout: 30_000 });
    await page.waitForFunction((sel) => !document.querySelector(sel), plan, { timeout: 15_000 });
    await page.waitForFunction((sel) => /FAKE rig: a shell script of the test/.test(document.querySelector(`${sel} .tx-master-term`)?.textContent || ''), session, { timeout: 30_000 });
    await page.waitForFunction(() => /an agent asked for this plan \([0-9a-f]{32}\); you opened it/.test(document.querySelector('.tx-master-lines')?.textContent || ''), null, { timeout: 15_000 });
    // the agent was told the session's id and now asks to type into it: a NEEDS YOU, as for any session
    await page.waitForSelector('.tx-master-repl .ta-needs[aria-label="NEEDS YOU"]', { timeout: 60_000 });
    expect(await page.locator('.tx-master-repl .ta-needs').innerText()).toMatch(/s_[a-z0-9]+: echo typed-into-the-FAKE-rig/);
    expect(await page.locator(`${session} .tx-master-term`).innerText()).not.toContain('typed-into-the-FAKE-rig-42');
    await page.locator('.tx-master-repl .ta-needs button[aria-label="Allow once"]').click();
    await page.waitForFunction((sel) => /typed-into-the-FAKE-rig-42/.test(document.querySelector(`${sel} .tx-master-term`)?.textContent || ''), session, { timeout: 30_000 });
    await answered(/FAKE answer: rig was opened by you and given a line\./);
    // the FAKE model was sent the tool's answer: opened, with the id of the session the person opened
    const sent = JSON.stringify(ollama.chats().slice(before)[1].messages);
    expect(sent).toMatch(/The operator opened it: session s_[a-z0-9]+/);
    expect(ollama.chats()[before].tools.map((t: { function: { name: string } }) => t.function.name)).toContain('session_propose');

    // the record: opened by a person, for the plan the agent asked for; the receipt says an agent asked
    const rows = listSessions(root, { by: 'person' }).json.sessions as Array<{ id: string; opened_by: string; harness: string; agents: boolean }>;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ opened_by: 'person', harness: 'rig', agents: true });
    expect(pendingPlans(root)).toHaveLength(0);
    const opens = readChain('runs', root).filter((r) => r.kind === 'session' && (r.sources?.[0] as { event?: string })?.event === 'open');
    expect(opens).toHaveLength(1);
    expect(opens[0]!.sources![0]).toMatchObject({ by: 'person', asked_by: 'agent', session: rows[0].id });

    // the session's own log, folded under its terminal, says its last line; opened, it lists the open and the agent's send
    const pane = `${session} .tx-master-pane`;
    await page.waitForFunction((sel) => /typed into by an agent/.test(document.querySelector(sel)?.textContent || ''), pane, { timeout: 20_000 });
    await page.locator(`${pane} .tx-master-pane-fold`).click();
    const receipts = (await page.locator(`${pane} .tx-master-pane-rows li`).allInnerTexts()).map((l) => l.replace(/\s+/g, ' ').replace(/^\d\d:\d\d:\d\d /, '').replace(/ [0-9a-f]{12}$/, ''));
    expect(receipts).toEqual(['opened by a person', 'typed into by an agent']);
    // the agent's log lists the ask as a call that ran, the NEEDS YOU and its answer; the session tools make no tool node
    const lines = (await page.locator(`${agentLog} li`).allInnerTexts()).map((l) => l.replace(/\s+/g, ' ').replace(/^\d\d:\d\d:\d\d /, '')).slice(3);
    expect(lines.slice(0, 5)).toEqual([`turn started · ${MODEL} · this computer`, 'ran session_propose', 'ran session_send', 'NEEDS YOU: session_send waits for a person', 'session_send: allowed once']);
    expect(await page.locator('.tx-master-board .tx-master-tool').count()).toBe(1);
    // the arrow to the session is solid now: the chain holds the agent's own send into it; the plan's arrow went with the plan
    expect(await savedArrows(['called:solid', 'may-use:solid'])).toEqual(['called:solid', 'may-use:solid']);
    await shot('8-opened-from-the-plan');
  });

  it('the agent asks again and the person dismisses it: nothing starts, the agent is told, and the refusal is sealed', async () => {
    const before = ollama.chats().length;
    await say('Bring up another one.');
    await page.waitForSelector(`${plan}[data-state="waiting"]`, { timeout: 30_000 });
    expect((await page.locator(plan).innerText()).replace(/\s+/g, ' ')).toContain('agents may use it for 7 minutes, up to 1 sends');
    await page.locator(`${plan} .tx-master-btn.is-close`).click();
    await page.waitForFunction((sel) => !document.querySelector(sel), plan, { timeout: 15_000 });
    await answered(/FAKE answer: understood, nothing was opened\./);
    expect(JSON.stringify(ollama.chats().slice(before)[1].messages)).toMatch(/The operator dismissed the plan: nothing was started/);
    expect((listSessions(root, { by: 'person' }).json.sessions as unknown[])).toHaveLength(1);
    expect(pendingPlans(root)).toHaveLength(0);
    const denied = readChain('runs', root).filter((r) => r.kind === 'session' && r.status === 'denied');
    expect(denied).toHaveLength(1);
    expect(denied[0]!.sources![0]).toMatchObject({ event: 'open', by: 'person', asked_by: 'agent', session: null });
    await page.waitForFunction(() => /dismissed plan [0-9a-f]{32} · rig · nothing was started/.test(document.querySelector('.tx-master-lines')?.textContent || ''), null, { timeout: 15_000 });
    // the agent's own log says the ask ran (a person's no is an answer to it, not a failed call)
    await page.waitForFunction((sel) => /turn answered[^]*turn answered[^]*turn answered/.test((document.querySelector(sel) as HTMLElement | null)?.innerText || ''), agentLog, { timeout: 20_000 });
    const last = (await page.locator(`${agentLog} li`).allInnerTexts()).map((l) => l.replace(/\s+/g, ' ').replace(/^\d\d:\d\d:\d\d /, '')).slice(-3);
    expect(last.slice(0, 2)).toEqual([`turn started · ${MODEL} · this computer`, 'ran session_propose']);
    // the board's log node lists it with the session's receipts
    await page.waitForFunction(() => /refused open · by a person/.test(((document.querySelector('.tx-master-log .tx-master-log-rows') as HTMLElement | null)?.innerText || '').replace(/\s+/g, ' ')), null, { timeout: 15_000 });
    await shot('9-dismissed');
  });

  it('the page asked only its own companion, and nothing it loaded failed', () => {
    expect(outside.join('\n')).toBe('');
    expect(problems.join('\n')).toBe('');
  });
});
