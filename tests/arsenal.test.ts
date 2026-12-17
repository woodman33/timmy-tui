/**
 * Round R20 (the arsenal order, 2026-12-01): the arsenal and runtime registries of the integration catalog
 * (src/capabilities/arsenal.ts) and the two derived readings (src/capabilities/purpose.ts). Every reading here is a FAKE
 * seam (a PATH that finds what the test says, an environment the test writes, receipts the test invents): nothing is run,
 * nothing is contacted, and no real key or path is involved. What is checked: a named tool is callable only when a module
 * in this tree starts it AND what it needs is here; a listed name is never callable, whatever is installed; no path and no
 * key value leaves in any word; every adapter file named exists in this tree; every entry lands in one group with one
 * status; and the purpose overrides name ids the registries really give.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ARSENAL, arsenalEntries, CADQUERY_SETUP, CLOUDFLARE_MCP_URL, runtimeEntries, RUNTIMES_COVERED, type ArsenalContext } from '../src/capabilities/arsenal.js';
import { adapterModuleExists, buildCatalog, CATALOG_STATES, shippedVersion } from '../src/capabilities/catalog.js';
import { inventory } from '../src/capabilities/inventory.js';
import { PURPOSE_IDS, PURPOSE_OVERRIDE_IDS, purposeOf, STATUS_IDS, statusOf } from '../src/capabilities/purpose.js';
import { AGENTS } from '../src/code-agents/index.js';
import { PYTHON_SETUP } from '../src/recipes/index.js';
import { createDefaultRuntimeRegistry } from '../src/runtime/index.js';

const SECRET_DIR = '/made-up/place/of-nobody';
const SECRET_KEY = 'fake-key-NEVER-IN-A-WORD';
/** A context that finds nothing: no program, no file, no package, no key, no receipt. */
const bare = (over: Partial<ArsenalContext> = {}): ArsenalContext => ({
  env: {}, home: SECRET_DIR, which: () => null, exists: () => false, packaged: () => false, version: () => null, chain: () => [], ...over,
});
/** A context that finds everything: every program on a made-up PATH, every file, every package, every variable set. */
const full = (over: Partial<ArsenalContext> = {}): ArsenalContext => bare({
  which: (p) => `${SECRET_DIR}/bin/${p}`, exists: () => true, packaged: () => true, version: () => '9.9.9',
  env: Object.fromEntries(['COMPOSIO_API_KEY', 'TRIGGER_SECRET_KEY', 'DAYTONA_API_KEY', 'LOOPS_API_KEY', 'TLDRAW_LICENSE_KEY', 'TASKFORGE_API_URL', 'CLERK_SECRET_KEY'].map((k) => [k, SECRET_KEY])
    .concat([['TIMMY_CADQUERY_PYTHON', `${SECRET_DIR}/py`], ['AGENTPASS_REPO_PATH', `${SECRET_DIR}/agentpass`], ['STUDIO_BUILD123D_PYTHON', `${SECRET_DIR}/b123d`], ['TIMMY_AGENT_CLAUDE_BIN', `${SECRET_DIR}/claude`], ['TIMMY_MCPC', `${SECRET_DIR}/mcpc --quiet`]])),
  ...over,
});
const by = (c: ArsenalContext) => new Map(arsenalEntries(c).map((e) => [e.id, e]));

describe('the arsenal registry', () => {
  it('names each tool once, with the catalog’s six facts and its own source', () => {
    const entries = arsenalEntries(bare());
    expect(entries.length).toBe(ARSENAL.length);
    expect(new Set(entries.map((e) => e.id)).size).toBe(entries.length);
    for (const e of entries) {
      expect(e.id).toMatch(/^arsenal:[a-z0-9-]+$/);
      expect(Object.keys(e.states)).toEqual([...CATALOG_STATES]);
      expect(e.states.researched.ok).toBe(true);
      expect(e.sources[0]).toEqual({ registry: 'arsenal', id: e.id.slice('arsenal:'.length), file: 'src/capabilities/arsenal.ts' });
      expect(e.what && e.what.length).toBeGreaterThan(20);
      expect(PURPOSE_IDS).toContain(e.purpose);
      // UI copy: no em-dash in a line a person reads
      expect(`${e.name} ${e.what} ${e.setup ?? ''}`).not.toContain('—');
    }
  });

  it('every adapter it names is a file in this tree, and every routed tool has an operation', () => {
    const root = resolve('.');
    const routed = ARSENAL.filter((t) => t.adapter);
    expect(routed.length).toBeGreaterThan(20);
    for (const t of routed) {
      expect(adapterModuleExists(root, t.adapter!), `${t.id}: ${t.adapter}`).toBe(true);
      expect((t.operations ?? []).length, t.id).toBeGreaterThan(0);
    }
    // a tool with operations but no adapter would be offered with nothing behind it
    for (const t of ARSENAL.filter((x) => !x.adapter)) expect(t.operations ?? [], t.id).toEqual([]);
  });

  it('a listed name is never callable, whatever is installed', () => {
    const all = by(full());
    const listed = ARSENAL.filter((t) => !t.adapter).map((t) => `arsenal:${t.id}`);
    expect(listed).toEqual(expect.arrayContaining(['arsenal:whop', 'arsenal:gumroad', 'arsenal:loops', 'arsenal:stripe-cli', 'arsenal:timmy-pro', 'arsenal:wrangler', 'arsenal:cloudflared', 'arsenal:bindpuppet']));
    for (const id of listed) {
      const e = all.get(id)!;
      expect(e.metadataOnly, id).toBe(true);
      expect(e.states.callable.ok, id).toBe(false);
      expect(e.operations, id).toEqual([]);
      expect(e.adapter, id).toBeNull();
      expect(['installed', 'listed'], id).toContain(statusOf(e));
    }
    // found on the PATH and still not connected: installed is not callable
    expect(statusOf(all.get('arsenal:stripe-cli')!)).toBe('installed');
    expect(statusOf(by(bare()).get('arsenal:stripe-cli')!)).toBe('listed');
  });

  it('a routed program is callable only when it is found', () => {
    for (const id of ['tmux', 'zellij', 'carbonyl', 'mcpsnoop', 'mcp-probe', 'apisnip', 'oha', 'agent-browser', 'tailscale']) {
      const no = by(bare()).get(`arsenal:${id}`)!;
      expect(no.states.installed.ok, id).toBe(false);
      expect(no.states.callable.ok, id).toBe(false);
      expect(no.setup, id).toBeTruthy();
      expect(statusOf(no), id).toBe('setup');
      const yes = by(bare({ which: (p) => `/bin/${p}` })).get(`arsenal:${id}`)!;
      expect(yes.states.callable.ok, id).toBe(true);
      expect(yes.setup, id).toBeNull();
      expect(statusOf(yes), id).toBe('callable');
    }
    // mcp-probe is found by either name; cargo's mcp-cli alone is enough (scripts/timmy-mcp.ts)
    expect(by(bare({ which: (p) => (p === 'mcp-cli' ? '/bin/mcp-cli' : null) })).get('arsenal:mcp-probe')!.states.callable.ok).toBe(true);
  });

  it('a hosted service is callable only when its key is set, and the key is never shown', () => {
    for (const [id, key] of [['composio', 'COMPOSIO_API_KEY'], ['trigger', 'TRIGGER_SECRET_KEY'], ['daytona', 'DAYTONA_API_KEY']] as const) {
      const no = by(bare()).get(`arsenal:${id}`)!;
      expect(no.states.configured.ok, id).toBe(false);
      expect(no.states.configured.words, id).toContain(key);
      expect(no.states.callable.ok, id).toBe(false);
      const yes = by(bare({ env: { [key]: SECRET_KEY } })).get(`arsenal:${id}`)!;
      expect(yes.states.configured.ok, id).toBe(true);
      expect(yes.states.callable.ok, id).toBe(true);
    }
    expect(JSON.stringify(arsenalEntries(full()))).not.toContain(SECRET_KEY);
  });

  it('no path leaves in any word', () => {
    const text = JSON.stringify([...arsenalEntries(full()), ...runtimeEntries(full())]);
    expect(text).not.toContain(SECRET_DIR);
    expect(text).not.toContain('/bin/');
  });

  it('/agent’s code agents: found the way /agent finds them, on your account or a local model', () => {
    const none = by(bare());
    for (const name of ['claude', 'codex', 'qwen'] as const) {
      const e = none.get(`arsenal:${name}`)!;
      expect(e.name).toBe(AGENTS[name].title);
      expect(e.kind).toBe('harness');
      expect(e.states.installed.ok).toBe(false);
      expect(e.states.callable.ok).toBe(false);
      expect(e.adapter).toMatch(/^src\/code-agents\/index\.ts/);
    }
    // only the program's own name is found: /agent does not run qwen-code
    expect(by(bare({ which: (p) => (p === 'qwen-code' ? '/bin/qwen-code' : null) })).get('arsenal:qwen')!.states.installed.ok).toBe(false);
    const found = by(bare({ which: (p) => (p === 'claude' || p === 'qwen' ? `/bin/${p}` : null) }));
    expect(found.get('arsenal:claude')!.states.callable.ok).toBe(true);
    expect(found.get('arsenal:claude')!.operations[0].how).toMatch(/--paid/);
    expect(found.get('arsenal:codex')!.states.callable.ok).toBe(false);
    // Qwen Code is the Control Room's second harness, and the runtime registry names it too: one entry, both sources
    expect(found.get('arsenal:qwen')!.operations[0].where).toContain('control-room');
    expect(found.get('arsenal:qwen')!.sources.map((s) => s.registry)).toEqual(['arsenal', 'runtimes']);
    // an override is named by its variable, never by its path
    const over = by(bare({ env: { TIMMY_AGENT_CODEX_BIN: `${SECRET_DIR}/codex` } })).get('arsenal:codex')!;
    expect(over.states.installed.ok).toBe(true);
    expect(over.states.installed.words).toContain('TIMMY_AGENT_CODEX_BIN');
    expect(over.states.installed.words).not.toContain(SECRET_DIR);
  });

  it('mcpc: launched by npx at its pin, and verified only by a sealed call in this project', () => {
    const no = by(bare()).get('arsenal:mcpc')!;
    expect(no.states.callable.ok).toBe(false);
    const yes = by(bare({ which: (p) => (p === 'npx' ? '/bin/npx' : null) })).get('arsenal:mcpc')!;
    expect(yes.states.installed.words).toMatch(/@apify\/mcpc@0\.6\.0/);
    expect(yes.states.callable.ok).toBe(true);
    // connect, tools, call and grep go to mcpc; pin, allow and hold are the tool pin's own verbs (src/mcp/tool-pin-verbs.ts)
    expect(yes.operations.map((o) => o.id)).toEqual(['connect', 'tools', 'call', 'grep', 'pin', 'allow', 'hold']);
    expect(yes.states.verified.ok).toBeNull();
    // a receipt the tool pin sealed (a refusal, a pin, a release) is not a call that went through mcpc: it is never counted as one
    const sealed = by(bare({ chain: () => [{ via: 'mcpc@0.6.0', status: 'failed', hash: 'sha256_aaaa' }, { via: 'mcpc@0.6.0', status: 'ok', hash: 'sha256_1234567890' }, { via: 'something else', status: 'ok' }, { via: 'timmy-mcp-pin@1', status: 'ok', hash: 'sha256_9999999999' }] })).get('arsenal:mcpc')!;
    expect(sealed.states.verified.ok).toBe(true);
    expect(sealed.states.verified.words).toMatch(/1 ok call sealed through mcpc.*12345678/);
    expect(by(bare({ chain: () => [{ via: 'mcpc@0.6.0', status: 'failed' }] })).get('arsenal:mcpc')!.states.verified.ok).toBe(false);
    // another launcher is named by its variable, never by its command
    const other = by(bare({ env: { TIMMY_MCPC: `${SECRET_DIR}/mcpc --quiet` }, exists: (p) => p === `${SECRET_DIR}/mcpc` })).get('arsenal:mcpc')!;
    expect(other.states.installed.ok).toBe(true);
    expect(other.states.installed.words).toMatch(/TIMMY_MCPC/);
    expect(other.states.installed.words).not.toContain(SECRET_DIR);
    // a chain that cannot be read is "not read", never "none"
    expect(by(bare({ chain: () => { throw new Error('no store'); } })).get('arsenal:mcpc')!.states.verified.ok).toBeNull();
  });

  it('the Cloudflare connector: reached as an mcpc session, never claimed callable from this page', () => {
    const e = by(bare({ which: (p) => (p === 'npx' ? '/bin/npx' : null) })).get('arsenal:cloudflare-mcp')!;
    expect(e.operations[0].how).toBe(`timmy mcp connect ${CLOUDFLARE_MCP_URL} @cloudflare`);
    expect(e.states.installed.ok).toBeNull();
    expect(e.states.callable.ok).toBeNull();
    expect(e.states.callable.words).toMatch(/timmy mcp sessions/);
    expect(statusOf(e)).toBe('setup');
    expect(by(bare()).get('arsenal:cloudflare-mcp')!.states.callable.ok).toBe(false);
  });

  it('Timmy Pro: not in this build at this revision, and listed even when its files land', () => {
    const now = buildCatalog({ inventory: null, apps: null, treg: null, env: {}, native: () => ({ found: null }), vision: () => [], which: () => null }).entries.find((e) => e.id === 'arsenal:timmy-pro')!;
    expect(now.states.installed.ok).toBe(false);
    expect(now.states.installed.words).toMatch(/not in this build: scripts\/pro\/stripe-setup\.mjs/);
    expect(now.status).toBe('listed');
    expect(now.purpose).toBe('commerce');
    const landed = by(bare({ packaged: () => true })).get('arsenal:timmy-pro')!;
    expect(landed.states.installed.ok).toBe(true);
    expect(landed.states.callable.ok).toBe(false);
    expect(statusOf(landed)).toBe('installed');
  });

  it('bundled packages are read from this Timmy’s own node_modules, scoped names included', () => {
    const c = buildCatalog({ inventory: null, apps: null, treg: null, env: {}, native: () => ({ found: null }), vision: () => [], which: () => null });
    const e = (id: string) => c.entries.find((x) => x.id === id)!;
    expect(e('arsenal:tldraw').states.installed.words).toMatch(/^tldraw \d+\.\d+\.\d+ ships with this Timmy$/);
    expect(e('arsenal:cmcp').states.installed.ok).toBe(true);
    expect(e('arsenal:rive').states.installed.ok).toBe(true);
    // no license key in the scope: the canvas still runs, and the page says the key is not set (never a value)
    expect(e('arsenal:tldraw').states.configured.ok).toBeNull();
    expect(e('arsenal:tldraw').status).toBe('callable');
  });

  it('a shipped package is found where npm put it: under this package, or beside it when it is hoisted', () => {
    const files: Record<string, string> = {
      '/pkg/checkout/node_modules/tldraw/package.json': '{"version":"5.5.2"}',
      '/pkg/checkout/node_modules/@rive-app/canvas/package.json': '{"version":"2.37.8"}',
      '/proj/node_modules/tldraw/package.json': '{"version":"5.5.2"}',
      '/proj/node_modules/broken/package.json': 'not json',
    };
    const read = (f: string): string | undefined => files[f];
    expect(shippedVersion('/pkg/checkout', 'tldraw', read)).toBe('5.5.2');
    expect(shippedVersion('/pkg/checkout', '@rive-app/canvas', read)).toBe('2.37.8');
    // a project install: this package is /proj/node_modules/timmy-tui, and its dependencies are its siblings
    expect(shippedVersion('/proj/node_modules/timmy-tui', 'tldraw', read)).toBe('5.5.2');
    expect(shippedVersion('/proj/node_modules/timmy-tui', 'broken', read)).toBeNull();
    expect(shippedVersion('/pkg/checkout', 'not-there', read)).toBeNull();
    // only a package name is read: nothing that could leave node_modules
    for (const bad of ['../outside', 'a/b/c', '/etc/passwd', '@scope', '']) expect(shippedVersion('/pkg/checkout', bad, () => '{"version":"1.0.0"}'), bad).toBeNull();
    expect(shippedVersion(undefined, 'tldraw', read)).toBeNull();
  });

  it('the CadQuery recipe’s setup line is the recipe module’s own', () => {
    expect(CADQUERY_SETUP).toBe(PYTHON_SETUP);
    const e = by(bare({ env: { TIMMY_CADQUERY_PYTHON: `${SECRET_DIR}/py` }, exists: () => true })).get('arsenal:cadquery-recipe')!;
    expect(e.states.callable.ok).toBe(true);
    expect(by(bare({ env: { TIMMY_CADQUERY_PYTHON: `${SECRET_DIR}/py` } })).get('arsenal:cadquery-recipe')!.states.installed.words).toMatch(/nothing is at the path it names/);
  });
});

describe('the runtime profiles', () => {
  it('lists the profiles no other entry stands for; none is callable', () => {
    const ids = createDefaultRuntimeRegistry().list().map((d) => d.id);
    for (const covered of Object.keys(RUNTIMES_COVERED)) expect(ids, covered).toContain(covered);
    const entries = runtimeEntries(full());
    expect(entries.map((e) => e.id).sort()).toEqual(ids.filter((id) => !RUNTIMES_COVERED[id]).map((id) => `runtimes:${id}`).sort());
    expect(entries.length).toBeGreaterThan(5);
    for (const e of entries) {
      expect(e.metadataOnly).toBe(true);
      expect(e.states.callable.ok).toBe(false);
      expect(e.operations).toEqual([]);
      expect(e.sources).toEqual([{ registry: 'runtimes', id: e.id.slice('runtimes:'.length), file: 'src/runtime/profiles.ts' }]);
    }
    // a spawn profile is found on the PATH; a remote one has nothing to find
    const kimi = entries.find((e) => e.id === 'runtimes:kimi-code')!;
    expect(kimi.states.installed.ok).toBe(true);
    expect(statusOf(kimi)).toBe('installed');
    expect(runtimeEntries(bare()).find((e) => e.id === 'runtimes:kimi-code')!.states.installed.ok).toBe(false);
    expect(entries.find((e) => e.id === 'runtimes:devin')!.states.installed.ok).toBeNull();
  });
});

describe('purpose and status', () => {
  // the real registries, read in a home and a project of the test's own (nothing of the account's is read)
  const dir = mkdtempSync(join(tmpdir(), 'arsenal-purpose-'));
  const env = { PATH: '', HOME: dir, TIMMY_HOME: dir, TIMMY_SETTINGS_DIR: dir };
  const inv = inventory({ cwd: dir, env, home: dir });
  const catalog = buildCatalog({ inventory: inv, cwd: dir, env, apps: null, treg: null, which: () => null });
  rmSync(dir, { recursive: true, force: true });

  it('every entry lands in one group with one status, and the counts add up', () => {
    expect(catalog.entries.length).toBeGreaterThan(100);
    for (const e of catalog.entries) {
      expect(PURPOSE_IDS, e.id).toContain(e.purpose);
      expect(STATUS_IDS, e.id).toContain(e.status);
      expect(e.purpose).toBe(purposeOf(e));
      expect(e.status).toBe(statusOf(e));
      // callable is the catalog's own fact, never a status the facts do not give
      expect(e.status === 'callable', e.id).toBe(e.states.callable.ok === true);
    }
    expect(catalog.purposes.map((p) => p.id)).toEqual([...PURPOSE_IDS]);
    expect(catalog.purposes.reduce((n, p) => n + p.entries, 0)).toBe(catalog.entries.length);
    expect(catalog.statuses.map((s) => s.id)).toEqual([...STATUS_IDS]);
    expect(catalog.statuses.reduce((n, s) => n + s.entries, 0)).toBe(catalog.entries.length);
    for (const p of catalog.purposes) expect(p.callable).toBe(catalog.entries.filter((e) => e.purpose === p.id && e.status === 'callable').length);
    expect(catalog.registries.find((r) => r.registry === 'arsenal')!.entries).toBe(ARSENAL.length);
    expect(catalog.registries.find((r) => r.registry === 'arsenal')!.error).toBeUndefined();
    expect(catalog.registries.find((r) => r.registry === 'runtimes')!.error).toBeUndefined();
  });

  it('the overrides name ids the registries really give, and sort them as written', () => {
    const ids = new Set(catalog.entries.map((e) => e.id));
    for (const id of PURPOSE_OVERRIDE_IDS) expect(ids.has(id), id).toBe(true);
    const of = (id: string) => catalog.entries.find((e) => e.id === id)!.purpose;
    expect(of('inventory:model:openrouter')).toBe('models');
    expect(of('provider:openai')).toBe('models');
    expect(of('provider:fal')).toBe('media');
    expect(of('provider:modal')).toBe('cloud');
    expect(of('inventory:lane:opencode')).toBe('agents');
    expect(of('inventory:lane:godot')).toBe('make3d');
    expect(of('inventory:lane:hyperframes')).toBe('media');
    expect(of('native:blender')).toBe('make3d');
    expect(of('native:aerender')).toBe('media');
    expect(of('inventory:vox:look')).toBe('vision');
    expect(of('spatial:brush')).toBe('vision');
    expect(of('workflows:upmd')).toBe('run');
    expect(of('inventory:mcp:route:mcporter')).toBe('mcp');
    expect(of('runtimes:cline')).toBe('agents');
  });

  it('a status is read from the facts', () => {
    const e = (callable: boolean | null, installed: boolean | null, configured: boolean | null, adapter: string | null, more: { metadataOnly?: boolean; setup?: string | null } = {}) =>
      statusOf({ adapter, setup: more.setup ?? null, ...(more.metadataOnly ? { metadataOnly: true } : {}), states: { callable: { ok: callable }, installed: { ok: installed }, configured: { ok: configured } } });
    expect(e(true, true, true, 'a.ts')).toBe('callable');
    expect(e(false, false, true, 'a.ts', { setup: 'install it' })).toBe('setup');
    expect(e(false, true, false, 'a.ts', { setup: 'set a key' })).toBe('setup');
    expect(e(null, null, null, 'a.ts', { setup: 'connect it' })).toBe('setup');
    // everything it needs is here and no step is named: the wiring is what is missing
    expect(e(false, true, true, 'a.ts')).toBe('installed');
    expect(e(false, true, true, null, { metadataOnly: true })).toBe('installed');
    expect(e(false, false, true, null, { metadataOnly: true })).toBe('listed');
    expect(e(false, null, null, null)).toBe('listed');
  });
});
