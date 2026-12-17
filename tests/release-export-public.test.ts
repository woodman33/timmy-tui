/**
 * Round R25 (the operator's order of 2026-12-10: a public repository that is bare code): the rules of the tool that makes
 * the public source tree out of this one (scripts/release/export-public.mjs). The tree it makes is a subset of the tracked
 * files, chosen by lists the build already keeps (the package's `files`, the build's runtime assets, the compiler's
 * `include`) and by the imports those files make; marked private regions are cut out of the files it copies; and a last
 * scan refuses a tree that still holds a word it must not.
 *
 * Pure rules here: nothing of this repository is copied or read. One rule asks git itself (which files a tree's own
 * ignore file would keep out of a commit), in a folder the test makes. The export itself is exercised by running it.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  forbidScan, gateFindings, globToRegExp, ignoredFiles, importSpecifiers, isBinary, publicPackage, publicPatterns, resolveImport, selectFiles, stripPrivate,
} from '../scripts/release/export-public.mjs';

describe('the export’s globs', () => {
  it('** crosses folders, * stays inside one, and a bare folder name takes everything under it', () => {
    expect(globToRegExp('src/**').test('src/a/b.ts')).toBe(true);
    expect(globToRegExp('src/**').test('srcx/a.ts')).toBe(false);
    expect(globToRegExp('scripts/*.mjs').test('scripts/a.mjs')).toBe(true);
    expect(globToRegExp('scripts/*.mjs').test('scripts/canvas/a.mjs')).toBe(false);
    expect(globToRegExp('**/dist/**').test('companion/timmy-app/dist/app.js')).toBe(true);
    expect(globToRegExp('assets/themes').test('assets/themes/dark.json')).toBe(true);
    expect(globToRegExp('assets/themes').test('assets/themes-old/dark.json')).toBe(false);
    expect(globToRegExp('LICENSE').test('LICENSE')).toBe(true);
    expect(globToRegExp('src/venue/**').test('src/venue/HANDOFF.md')).toBe(true);
  });
});

describe('a private region is cut out of a copied file', () => {
  it('cuts the lines from a begin mark to its end mark, marks included, in each comment style', () => {
    const ts = ['const a = 1;', '// @private-begin commerce', 'const price = 5;', '// @private-end', 'const b = 2;'].join('\n');
    expect(stripPrivate(ts, 'x.ts')).toEqual({ text: 'const a = 1;\nconst b = 2;', regions: 1, lines: 3 });
    const jsx = ['<Box>', '  {/* @private-begin commerce */}', '  <Text>Pro</Text>', '  {/* @private-end */}', '</Box>'].join('\n');
    expect(stripPrivate(jsx, 'x.tsx').text).toBe('<Box>\n</Box>');
    const py = ['a = 1', '# @private-begin', 'b = 2', '# @private-end', 'c = 3'].join('\n');
    expect(stripPrivate(py, 'x.py').text).toBe('a = 1\nc = 3');
  });
  it('cuts a single line that ends with the line mark', () => {
    expect(stripPrivate('a\nb // @private-line\nc', 'x.ts')).toEqual({ text: 'a\nc', regions: 1, lines: 1 });
  });
  it('leaves a file with no mark exactly as it is', () => {
    const text = 'one\r\ntwo\n\nthree';
    expect(stripPrivate(text, 'x.ts')).toEqual({ text, regions: 0, lines: 0 });
  });
  it('refuses a begin with no end, an end with no begin, and a begin inside a begin, naming the file and the line', () => {
    expect(() => stripPrivate('a\n// @private-begin\nb', 'src/x.ts')).toThrow(/src\/x\.ts:2: @private-begin has no @private-end/);
    expect(() => stripPrivate('a\n// @private-end\nb', 'src/x.ts')).toThrow(/src\/x\.ts:2: @private-end without a @private-begin/);
    expect(() => stripPrivate('// @private-begin\n// @private-begin\n// @private-end', 'src/x.ts')).toThrow(/src\/x\.ts:2: @private-begin inside a private region/);
  });
});

describe('the imports a file makes', () => {
  it('finds static, re-exported, dynamic and required relative imports, and new URL(…, import.meta.url)', () => {
    const src = `import a from './a.js';\nimport { b } from "../b/index.js";\nexport * from './c.js';\nconst d = await import('./d.mjs');\nconst e = require('./e.cjs');\nconst f = new URL('./f.json', import.meta.url);\nimport g from 'react';`;
    expect(importSpecifiers(src)).toEqual(['./a.js', '../b/index.js', './c.js', './d.mjs', './e.cjs', './f.json']);
  });
  it('resolves a .js specifier to the .ts or .tsx source that is tracked, and a folder to its index', () => {
    const has = (p: string) => ['src/a.ts', 'src/b.tsx', 'src/c/index.ts', 'src/d.mjs', 'src/e.json'].includes(p);
    expect(resolveImport('src/x.ts', './a.js', has)).toBe('src/a.ts');
    expect(resolveImport('src/x.ts', './b.js', has)).toBe('src/b.tsx');
    expect(resolveImport('src/x.ts', './c', has)).toBe('src/c/index.ts');
    expect(resolveImport('src/deep/x.ts', '../d.mjs', has)).toBe('src/d.mjs');
    expect(resolveImport('src/x.ts', './e.json', has)).toBe('src/e.json');
    expect(resolveImport('src/x.ts', './gone.js', has)).toBeNull();
    // a specifier that climbs out of the repository resolves to nothing
    expect(resolveImport('a.ts', '../../etc/passwd', has)).toBeNull();
  });
});

describe('which files the public tree takes', () => {
  const tracked = [
    'package.json', 'LICENSE', 'README.md', 'docs/PLAN.md', 'src/cli.ts', 'src/a.ts', 'src/venue/HANDOFF.md', 'src/worker.ts',
    'lanes/x/used.mjs', 'lanes/x/unused.mjs', 'assets/themes/dark.json', 'assets/logo.svg', 'companion/app/dist/app.js', 'companion/app/src/app.jsx',
    'workers/look/look.py', 'tests/a.test.ts',
  ];
  const sources: Record<string, string> = { 'src/cli.ts': `import './a.js';`, 'src/a.ts': `import '../lanes/x/used.mjs';`, 'lanes/x/used.mjs': '', 'src/worker.ts': '' };
  const manifest = {
    include: ['package.json', 'LICENSE', 'src/**', 'companion/app/**'],
    exclude: ['**/dist/**', 'src/venue/**', 'src/worker.ts'],
  };
  const chosen = selectFiles({ tracked, manifest, packageFiles: ['dist', 'assets/themes', 'README.md'], runtimeAssets: ['workers/look/look.py'], compilerInclude: ['src/**/*'], read: (p: string) => sources[p] ?? '' });

  it('takes the lists’ files, the includes, and what those files import; never an excluded file, a build output or an untracked one', () => {
    expect([...chosen.files].sort()).toEqual(['LICENSE', 'README.md', 'assets/themes/dark.json', 'companion/app/src/app.jsx', 'lanes/x/used.mjs', 'package.json', 'src/a.ts', 'src/cli.ts', 'workers/look/look.py']);
  });
  it('says why each file is in: the list or the file that brought it', () => {
    expect(chosen.why['lanes/x/used.mjs']).toBe('imported by src/a.ts');
    expect(chosen.why['assets/themes/dark.json']).toBe('package files: assets/themes');
    expect(chosen.why['workers/look/look.py']).toBe('runtime asset');
    expect(chosen.why['src/cli.ts']).toBe('include: src/**');
  });
  it('takes the type declarations that stand beside a script it takes (x.mjs brings x.d.mts): the compiler reads them', () => {
    const typed = selectFiles({ tracked: ['lanes/p/scan.mjs', 'lanes/p/scan.d.mts', 'lanes/p/other.d.mts', 'lib/a.js', 'lib/a.d.ts'], manifest: { include: ['lib/a.js'], exclude: [] }, packageFiles: [], runtimeAssets: ['lanes/p/scan.mjs'], compilerInclude: [], read: () => '' });
    expect([...typed.files].sort()).toEqual(['lanes/p/scan.d.mts', 'lanes/p/scan.mjs', 'lib/a.d.ts', 'lib/a.js']);
    expect(typed.why['lanes/p/scan.d.mts']).toBe('types of lanes/p/scan.mjs');
  });
  it('names a runtime asset the build needs that an exclusion took away', () => {
    const cut = selectFiles({ tracked, manifest: { include: [], exclude: ['workers/**'] }, packageFiles: [], runtimeAssets: ['workers/look/look.py'], compilerInclude: [], read: () => '' });
    expect(cut.problems).toEqual(['the build’s runtime asset workers/look/look.py is excluded: the public tree would not build']);
  });
});

describe('the privacy patterns the public tree ships', () => {
  const full = {
    v: 1,
    patterns: [{ id: 'secret.openai_key', severity: 'critical', re: 'sk-' }, { id: 'brand.somewhere', severity: 'review', re: 'Somewhere' }, { id: 'net.other_hosts', severity: 'medium', re: 'box-1' }, { id: 'pii.email', severity: 'high', re: '@' }],
    allow: ['example\\.com'],
    ignore_paths: ['dist/', 'docs/JOURNAL\\.md$'],
    hashed_terms: [{ id: 'identity.email', sha256: 'abc' }, { id: 'identity.fixture', sha256: 'def', note: 'SYNTHETIC' }],
    exempt_blobs: [{ path: 'kept/LICENSE', sha256: '1' }, { path: 'gone/LICENSE', sha256: '2' }],
  };
  it('keeps the general rules and drops the site’s own: named rules, the site’s hashed terms, and paths that are not in the tree', () => {
    const out = publicPatterns(full, { dropIds: ['brand.*', 'net.other_hosts'], keepHashed: ['identity.fixture'], has: (p: string) => p === 'kept/LICENSE', dropIgnore: ['docs/JOURNAL\\.md$'] });
    expect(out.patterns.map((p: { id: string }) => p.id)).toEqual(['secret.openai_key', 'pii.email']);
    expect(out.hashed_terms).toEqual([{ id: 'identity.fixture', sha256: 'def', note: 'SYNTHETIC' }]);
    expect(out.exempt_blobs).toEqual([{ path: 'kept/LICENSE', sha256: '1' }]);
    expect(out.ignore_paths).toEqual(['dist/']);
    expect(out.allow).toEqual(['example\\.com']);
  });
});

describe('the package manifest the public tree ships', () => {
  const pkg = {
    name: 'timmy-tui', version: '2.0.0', description: 'old words', homepage: 'https://example.test', author: 'Someone <someone@example.com>',
    files: ['dist', 'assets/themes', 'docs/A.md', 'README.md'],
    scripts: { build: 'tsc', test: 'vitest run', 'cf:deploy': 'wrangler deploy', 'docs:gitbook': 'tsx scripts/timmy-docs.ts publish' },
    dependencies: { react: '19' },
  };
  it('keeps the named scripts only, drops the files the tree does not hold, and sets what the manifest sets', () => {
    const out = publicPackage(pkg, { keepScripts: ['build', 'test'], set: { description: 'new words' }, unset: ['author', 'homepage'] }, (p: string) => p !== 'docs/A.md');
    expect(out.scripts).toEqual({ build: 'tsc', test: 'vitest run' });
    expect(out.files).toEqual(['dist', 'assets/themes', 'README.md']);
    expect(out.description).toBe('new words');
    expect('author' in out).toBe(false);
    expect('homepage' in out).toBe(false);
    expect(out.dependencies).toEqual({ react: '19' });
    expect(out.name).toBe('timmy-tui');
  });
});

describe('the last scan: a word the public tree must not hold', () => {
  const rules = [{ id: 'price', re: '\\$\\d+ ?/ ?mo', why: 'a price' }, { id: 'mark', re: '@private-(begin|end|line)', why: 'a private mark left in' }];
  it('names the file, the line and the rule of every hit, and nothing of a clean file', () => {
    const texts: Record<string, string> = { 'a.ts': 'ok\nPro ($5/mo)\n', 'b.ts': 'clean', 'c.ts': '// @private-begin' };
    expect(forbidScan(['a.ts', 'b.ts', 'c.ts'], (p: string) => texts[p], rules)).toEqual([
      { file: 'a.ts', line: 2, id: 'price', why: 'a price' },
      { file: 'c.ts', line: 1, id: 'mark', why: 'a private mark left in' },
    ]);
  });
  it('a rule may be limited to some paths, or skip some', () => {
    const only = [{ id: 'x', re: 'secret', why: 'w', only: ['src/**'] }, { id: 'y', re: 'word', why: 'w', skip: ['LICENSE'] }];
    const texts: Record<string, string> = { 'src/a.ts': 'secret word', 'docs/a.md': 'secret', LICENSE: 'word' };
    expect(forbidScan(['src/a.ts', 'docs/a.md', 'LICENSE'], (p: string) => texts[p], only).map((h) => `${h.file}:${h.id}`)).toEqual(['src/a.ts:x', 'src/a.ts:y']);
  });
});

describe('the tree’s own ignore file: a file the tree holds must not be one git would leave out of a commit', () => {
  const tree = (files: Record<string, string>) => {
    const dir = mkdtempSync(join(tmpdir(), 'timmy-export-ignore-'));
    for (const [p, text] of Object.entries(files)) { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), text); }
    return dir;
  };
  it('names every file the tree’s .gitignore matches (a pattern, a folder), and not one it lets back in', () => {
    const dir = tree({ '.gitignore': '*.png\nbuild/\n!keep.png\n', 'a.png': 'x', 'keep.png': 'x', 'b.txt': 'x', 'build/x.js': 'x', 'src/deep/c.png': 'x' });
    try {
      expect(ignoredFiles(dir, ['.gitignore', 'a.png', 'keep.png', 'b.txt', 'build/x.js', 'src/deep/c.png']).sort()).toEqual(['a.png', 'build/x.js', 'src/deep/c.png']);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it('a tree with no ignore file, or with nothing matched, ignores nothing', () => {
    const none = tree({ 'a.png': 'x' });
    const clean = tree({ '.gitignore': 'node_modules/\n', 'a.png': 'x' });
    try {
      expect(ignoredFiles(none, ['a.png'])).toEqual([]);
      expect(ignoredFiles(clean, ['.gitignore', 'a.png'])).toEqual([]);
      expect(ignoredFiles(clean, [])).toEqual([]);
    } finally { rmSync(none, { recursive: true, force: true }); rmSync(clean, { recursive: true, force: true }); }
  });
});

describe('this repository’s own privacy scanner, run over the tree with its full rules: which findings stop the export', () => {
  const found = [
    { file: 'src/a.ts', line: 3, pattern: 'secret.openrouter_key', severity: 'critical' },
    { file: 'src/b.ts', line: 9, pattern: 'net.other_hosts', severity: 'medium' },
    { file: 'src/c.css', line: 1, pattern: 'media.personal', severity: 'review' },
    { file: 'src/d.ts', line: 2, pattern: 'pii.person_name', severity: 'review' },
    { file: 'src/e.ts', line: 5, pattern: 'brand.some_place', severity: 'review' },
    { file: 'lanes/privacy/fixtures/must-fail.txt', line: 2, pattern: 'secret.openrouter_key', severity: 'critical' },
    { file: 'companion/studio-canvas/licenses/x.LICENSE', line: 4, pattern: 'pii.email', severity: 'high' },
  ];
  const policy = { failOn: ['critical', 'high', 'medium'], alsoFailOnIds: ['pii.person_name', 'brand.*'], skip: ['lanes/privacy/fixtures/**', 'companion/studio-canvas/licenses/**'] };
  it('a finding at a named severity stops it, and so does a named rule at any severity; a skipped path never does', () => {
    expect(gateFindings(found, policy).map((f) => `${f.file}:${f.pattern}`)).toEqual([
      'src/a.ts:secret.openrouter_key', 'src/b.ts:net.other_hosts', 'src/d.ts:pii.person_name', 'src/e.ts:brand.some_place',
    ]);
  });
  it('with no policy nothing is asked of the scanner, so nothing stops', () => {
    expect(gateFindings(found, undefined)).toEqual([]);
    expect(gateFindings([], policy)).toEqual([]);
  });
});

describe('which files are read as text: by what they hold, never by their name', () => {
  it('a file with a zero byte near its start is binary; anything else is text, whatever its extension', () => {
    expect(isBinary(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]))).toBe(true);
    expect(isBinary(Buffer.from('foreground #e8e6df\nbackground #101010\n'))).toBe(false); // a terminal theme with no extension
    expect(isBinary(Buffer.from('declare module "x" { export const a: string }\n'))).toBe(false); // a .d.mts
    expect(isBinary(Buffer.alloc(0))).toBe(false);
  });
  it('only the first 8,000 bytes are looked at (the privacy scanner’s own rule)', () => {
    expect(isBinary(Buffer.concat([Buffer.alloc(8000, 0x61), Buffer.from([0])]))).toBe(false);
    expect(isBinary(Buffer.concat([Buffer.alloc(7999, 0x61), Buffer.from([0])]))).toBe(true);
  });
});
