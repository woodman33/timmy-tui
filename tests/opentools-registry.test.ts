/**
 * The open tools order (2026-12-01): the open-tools registry (src/opentools/registry.ts) and its catalog entries. What is
 * checked: every tool is complete (a licence, a source, a control surface, a boundary, an install step); a program is
 * looked up, never run; found is installed and nothing more; no tool is callable, offers an operation or names a receipt;
 * no path leaves in the words; no tool another registry already owns is named twice; and the document's table is the
 * registry's.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildCatalog } from '../src/capabilities/catalog.js';
import { NOT_ROUTED, OPEN_TOOL_AREAS, OPEN_TOOLS, openTool, openToolStates } from '../src/opentools/registry.js';
import { NATIVE_APPS } from '../src/native/index.js';
import { SPATIAL_TOOLS } from '../src/spatial/tools.js';

const at = (found: string[]) => (program: string): string | null => (found.includes(program) ? `/fake/bin/${program}` : null);
const catalog = (found: string[]) => buildCatalog({
  inventory: null, inventoryError: 'not read in this test', apps: null, treg: null, env: {},
  native: () => ({ found: null }), vision: () => [], spatial: () => [], which: at(found), now: 0,
});
const open = (found: string[]) => catalog(found).entries.filter((e) => e.id.startsWith('opentools:'));

describe('the open tools registry', () => {
  it('names each tool once, completely', () => {
    const ids = OPEN_TOOLS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    const programs = OPEN_TOOLS.flatMap((t) => t.programs);
    expect(new Set(programs).size).toBe(programs.length);
    for (const t of OPEN_TOOLS) {
      expect(t.id, t.id).toMatch(/^[a-z0-9][a-z0-9-]*$/);
      expect(OPEN_TOOL_AREAS, t.id).toContain(t.area);
      expect(t.programs.length, t.id).toBeGreaterThan(0);
      for (const p of t.programs) expect(p, t.id).toMatch(/^[A-Za-z0-9._-]+$/); // a program name, never a path
      expect(t.license.trim(), t.id).not.toBe('');
      expect(t.source, t.id).toMatch(/^https:\/\/(github|gitlab)\.com\/[\w.-]+\/[\w.-]+$/);
      for (const words of [t.what, t.control, t.boundary, t.install]) expect(words.trim().length, t.id).toBeGreaterThan(8);
      expect(openTool(t.id)).toBe(t);
    }
    expect(openTool('no-such-tool')).toBeUndefined();
  });

  it('does not name a tool another registry already owns', () => {
    const owned = new Set([...Object.keys(NATIVE_APPS), ...Object.keys(SPATIAL_TOOLS), 'ffmpeg', 'ffprobe', 'rerun', 'viser', 'fiftyone', 'upmd', 'ollama', 'python3']);
    for (const t of OPEN_TOOLS) {
      expect(owned.has(t.id), t.id).toBe(false);
      for (const p of t.programs) expect(owned.has(p), `${t.id}: ${p}`).toBe(false);
    }
  });

  it('looks a program up and runs nothing: found is installed, and nothing more', () => {
    const asked: string[] = [];
    const states = openToolStates((p) => { asked.push(p); return p === 'duckdb' || p === 'whisper-cpp' ? `/fake/bin/${p}` : null; });
    expect(states.map((s) => s.id)).toEqual(OPEN_TOOLS.map((t) => t.id));
    expect(new Set(asked)).toEqual(new Set(OPEN_TOOLS.flatMap((t) => t.programs))); // every name looked up, none run
    const duck = states.find((s) => s.id === 'duckdb')!;
    expect(duck.program).toBe('duckdb');
    expect(duck.installed).toEqual({ ok: true, words: '`duckdb` is on this computer’s PATH (found, not run: its version is not read)' });
    expect(duck.configured.ok).toBe(true);
    expect(duck.next).toMatch(/^found, not run: /);
    // a second program name is tried when the first is not there, and the one found is the one named
    const whisper = states.find((s) => s.id === 'whisper-cpp')!;
    expect(whisper.program).toBe('whisper-cpp');
    expect(whisper.configured.ok).toBeNull(); // it needs a model file, which is not read
    const f3d = states.find((s) => s.id === 'f3d')!;
    expect(f3d.program).toBeNull();
    expect(f3d.installed).toEqual({ ok: false, words: '`f3d` is not on this computer’s PATH' });
    expect(f3d.next).toBe(`brew install f3d (then: ${NOT_ROUTED})`);
    for (const s of states) {
      expect(s.callable).toEqual({ ok: false, words: NOT_ROUTED });
      expect(`${s.installed.words} ${s.configured.words} ${s.next}`, s.id).not.toMatch(/\/fake\/bin/); // a name, never a path
    }
  });
});

describe('the open tools document', () => {
  it('lists every tool with the registry’s own program, licence and install step', () => {
    const doc = readFileSync(new URL('../docs/integration/OPEN-TOOLS.md', import.meta.url), 'utf8');
    for (const t of OPEN_TOOLS) {
      const row = `| ${t.name} | ${t.area} | ${t.programs.map((p) => `\`${p}\``).join(' or ')} | ${t.license} | \`${t.install}\` |`;
      expect(doc.includes(row), `${t.id}: its row in docs/integration/OPEN-TOOLS.md`).toBe(true);
    }
    expect(doc).toMatch(new RegExp(`names ${OPEN_TOOLS.length} open-source command-line tools`));
  });
});

describe('the open tools in the integration catalog', () => {
  it('lists every tool as metadata only: no operation, no adapter, never callable, no receipt', () => {
    const c = catalog(['duckdb']);
    expect(c.registries.find((r) => r.registry === 'opentools')).toEqual({ registry: 'opentools', file: 'src/opentools/registry.ts', entries: OPEN_TOOLS.length });
    const entries = open(['duckdb']);
    expect(entries.map((e) => e.id)).toEqual(OPEN_TOOLS.map((t) => `opentools:${t.id}`));
    for (const e of entries) {
      expect(e.kind).toBe('tool');
      expect(e.sources).toEqual([{ registry: 'opentools', id: e.id.slice('opentools:'.length), file: 'src/opentools/registry.ts' }]);
      expect(e.operations).toEqual([]);
      expect(e.adapter).toBeNull();
      expect(e.metadataOnly).toBe(true);
      expect(e.states.researched.ok).toBe(true);
      expect(e.states.callable.ok).toBe(false);
      expect(e.states.discovered.ok).toBeNull();
      expect(e.states.verified.ok).toBeNull();
      expect(JSON.stringify(e), e.id).not.toMatch(/\/fake\/bin/);
    }
  });

  it('keeps installed apart from callable, and says the install step for what is missing', () => {
    const duck = open(['duckdb']).find((e) => e.id === 'opentools:duckdb')!;
    expect(duck.states.installed.ok).toBe(true);
    expect(duck.states.callable.ok).toBe(false);
    expect(duck.setup).toMatch(/^found, not run: /);
    expect(duck.states.researched.words).toMatch(/Licence: MIT \(its Homebrew formula, 2026-12-01\)\. Control: .+ Boundary: .+ Source: https:\/\/github\.com\/duckdb\/duckdb$/);
    const none = open([]);
    expect(none.every((e) => e.states.installed.ok === false)).toBe(true);
    expect(none.find((e) => e.id === 'opentools:gltf-transform')!.setup).toBe(`npm install --global @gltf-transform/cli (then: ${NOT_ROUTED})`);
    // a server says that it listens; a signer says what it publishes
    expect(none.find((e) => e.id === 'opentools:mediamtx')!.states.researched.words).toMatch(/listens on network ports/);
    expect(none.find((e) => e.id === 'opentools:cosign')!.states.researched.words).toMatch(/public Rekor log/);
  });
});
