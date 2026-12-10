/**
 * The privacy scan's tree mode (lanes/privacy/scan.mjs; `timmy privacy scan --tree <dir>`): a scan that read no file
 * must never say ok, and the command scans the folder the person names from where they stand.
 *
 * Found on 2026-12-10 while proving the public source tree from a fresh clone: from a build, `timmy privacy scan
 * --tree .` started the scanner inside the build's own folder, so "." was dist/, which git ignores. No file was
 * listed, the scan answered ok, and a key-shaped line planted in the tree was not found.
 *
 * Every key here is made at run time from random bytes: it is the shape of a key and nothing else.
 */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SCAN = join(ROOT, 'lanes', 'privacy', 'scan.mjs');
const made: string[] = [];
afterAll(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });

/** A line shaped like a provider key in an env file; random, so it is no one's key. */
const keyLine = () => `OPENROUTER_API_KEY=${['sk', 'or', 'v1'].join('-')}-${randomBytes(32).toString('hex')}\n`;

function folder(files: Record<string, string>, { git = true } = {}): string {
  const d = mkdtempSync(join(tmpdir(), 'timmy-privacy-tree-'));
  made.push(d);
  if (git) spawnSync('git', ['init', '-q'], { cwd: d });
  for (const [p, text] of Object.entries(files)) { mkdirSync(dirname(join(d, p)), { recursive: true }); writeFileSync(join(d, p), text); }
  return d;
}
const scan = (...args: string[]) => spawnSync('node', [SCAN, 'scan', ...args, '--fail-on', 'medium', '--quiet'], { encoding: 'utf8' });
const answer = (out: string) => JSON.parse(out.trim().split('\n').pop() || '{}');

describe('the privacy scan of a tree: a tree that was not read is never called clean', () => {
  it('a folder git lists no file of (not a work tree): the scan stops with exit 2 and says nothing was scanned, never ok', () => {
    const d = folder({ 'notes.txt': keyLine() }, { git: false });
    const r = scan('--tree', d);
    expect(r.status, r.stdout + r.stderr).toBe(2);
    expect(r.stderr).toMatch(/nothing was scanned/);
    expect(r.stdout).not.toMatch(/"ok":\s*true/);
  });
  it('a work tree with a key-shaped line: blocked (exit 1), the rule named, and the count of files read is said', () => {
    const d = folder({ 'notes.txt': keyLine(), 'readme.md': 'hello\n' });
    const r = scan('--tree', d);
    expect(r.status, r.stdout + r.stderr).toBe(1);
    const a = answer(r.stdout);
    expect(a.ok).toBe(false);
    expect(Object.keys(a.by_pattern).some((id) => id.startsWith('secret.'))).toBe(true);
    expect(a.scanned).toBe(2);
  });
  it('a clean work tree: ok, with the count of files read', () => {
    const d = folder({ 'readme.md': 'hello\n', 'src/a.txt': 'nothing to see\n' });
    const r = scan('--tree', d);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    const a = answer(r.stdout);
    expect(a.ok).toBe(true);
    expect(a.scanned).toBe(2);
  });
});

describe('timmy privacy scan --tree . : the folder the person stands in, not the folder Timmy was installed in', () => {
  it('run from another folder, "." is that folder: its key-shaped line is found', () => {
    const d = folder({ 'notes.txt': keyLine() });
    const r = spawnSync(join(ROOT, 'node_modules', '.bin', 'tsx'), [join(ROOT, 'src', 'cli.ts'), 'privacy', 'scan', '--tree', '.', '--fail-on', 'medium', '--quiet'], { cwd: d, encoding: 'utf8' });
    expect(r.status, r.stdout + r.stderr).toBe(1);
    const a = answer(r.stdout);
    expect(a.scanned).toBe(1);
    expect(Object.keys(a.by_pattern).some((id) => id.startsWith('secret.'))).toBe(true);
  }, 120_000);
});
