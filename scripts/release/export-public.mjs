#!/usr/bin/env node
// Round R25 (the operator's order of 2026-12-10): the public source tree, made from this repository.
//
// The public repository is bare code: what a person needs to build and run Timmy with their own keys, and nothing else.
// This tool makes that tree. It never edits this repository, and it publishes nothing: it writes a folder.
//
//   node scripts/release/export-public.mjs --out <new folder> [--manifest release/public/manifest.json] [--report <file>]
//                                          [--private-rules <file>]   (default .timmy/private/public-export-forbid.json)
//                                          [--allow-hits]   (write the tree even when the last scan finds a forbidden word)
//
// WHAT GOES IN is decided by lists the build already keeps, so the tree is what the build needs and no more:
//   1. the manifest's own `include` globs (the source folders and the root files of a build);
//   2. the package's `files` (package.json: what `npm pack` ships);
//   3. the build's runtime assets (scripts/copy-runtime-assets.mjs: RUNTIME_ASSETS);
//   4. the compiler's `include` (tsconfig.json);
//   5. every tracked file those files import (followed to the end), and the type declarations beside a script (x.d.mts).
// Only tracked files are ever copied (git ls-files), and the manifest's `exclude` globs win over every list.
//
// WHAT IS CUT OUT of a copied file: a private region, marked in the source by two comment lines,
//       // @private-begin <why>          {/* @private-begin <why> */}          # @private-begin <why>
//       …                                …                                     …
//       // @private-end                  {/* @private-end */}                  # @private-end
// or a single line that carries `@private-line`. The marks and everything between them stay in this repository and never
// reach the public tree. An unbalanced mark stops the export.
//
// WHAT IS WRITTEN IN ITS PLACE: release/public/overlay/** is copied over the tree last (the public README and the like),
// package.json is reduced to the scripts and files the tree holds, and the privacy scanner's pattern file is reduced to
// its general rules (the site's own names stay here).
//
// THE LAST SCAN reads every text file of the tree three ways, and refuses the tree if one of them finds something:
//   a. the manifest's `forbid` rules: general shapes (a price, a private mark left in, a home path, …);
//   b. this repository's own privacy scanner (lanes/privacy/scan.mjs) with its FULL pattern set: the site's own names
//      and the hashed identity terms. The names stay in the scanner's files and are not repeated in the manifest;
//   c. when .timmy/private/public-export-forbid.json exists (never tracked: the privacy lane keeps its literals in
//      .timmy/private/ too), its rules as well: a place for a literal word the scanner has no rule for.
// Before the scan, the tree's own .gitignore is asked about every file of the tree: a file git would leave out of a
// commit would be missing from the public repository, so the export stops and names it.
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// ── globs ────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A glob as a RegExp over a repository path: `**` crosses folders, `*` stays in one; a name with no star is that file, or everything under that folder. */
export function globToRegExp(glob) {
  const g = String(glob).replace(/\/+$/, '');
  if (!/[*?]/.test(g)) return new RegExp(`^${g.replace(/[.+^${}()|[\]\\]/g, '\\$&')}(?:/.*)?$`);
  let re = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*' && g[i + 1] === '*') {
      if (g[i + 2] === '/') { re += '(?:.*/)?'; i += 2; }               // "**/": any folders, or none
      else if (i + 2 === g.length && re.endsWith('/')) { re = `${re.slice(0, -1)}(?:/.*)?`; i += 1; } // "/**" at the end: the folder and all under it
      else { re += '.*'; i += 1; }
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}
const matcher = (globs) => { const res = (globs || []).map(globToRegExp); return (p) => res.some((r) => r.test(p)); };

// ── private regions ──────────────────────────────────────────────────────────────────────────────────────────────────

const BEGIN = /@private-begin\b/;
const END = /@private-end\b/;
const LINE = /@private-line\b/;

/** A file's text without its private regions: { text, regions, lines }. A file with no mark is returned exactly as it is. */
export function stripPrivate(text, file = '(text)') {
  if (!BEGIN.test(text) && !END.test(text) && !LINE.test(text)) return { text, regions: 0, lines: 0 };
  const kept = [];
  let open = 0; let regions = 0; let lines = 0;
  const all = text.split('\n');
  all.forEach((line, i) => {
    if (BEGIN.test(line)) {
      if (open) throw new Error(`${file}:${i + 1}: @private-begin inside a private region (opened on line ${open})`);
      open = i + 1; regions += 1; lines += 1;
    } else if (END.test(line)) {
      if (!open) throw new Error(`${file}:${i + 1}: @private-end without a @private-begin`);
      open = 0; lines += 1;
    } else if (open) lines += 1;
    else if (LINE.test(line)) { regions += 1; lines += 1; }
    else kept.push(line);
  });
  if (open) throw new Error(`${file}:${open}: @private-begin has no @private-end`);
  return { text: kept.join('\n'), regions, lines };
}

// ── imports ──────────────────────────────────────────────────────────────────────────────────────────────────────────

const IMPORT = /(?:\bimport|\bexport)\s+(?:[^'"`;]*?\s+from\s+)?['"]([^'"\n]+)['"]|\bimport\(\s*['"]([^'"\n]+)['"]\s*\)|\brequire\(\s*['"]([^'"\n]+)['"]\s*\)|new URL\(\s*['"]([^'"\n]+)['"]\s*,\s*import\.meta\.url/g;

/** The relative specifiers a source file imports, in the order it names them. */
export function importSpecifiers(source) {
  const out = [];
  for (const m of String(source).matchAll(IMPORT)) {
    const spec = m[1] || m[2] || m[3] || m[4];
    if (spec && spec.startsWith('.')) out.push(spec);
  }
  return out;
}

const CODE = /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/;

/** The tracked file a relative specifier of `from` names (a `.js` specifier is its `.ts` source; a folder is its index), or null. */
export function resolveImport(from, spec, has) {
  const p = posix.normalize(posix.join(posix.dirname(from), spec));
  if (p.startsWith('..') || posix.isAbsolute(p)) return null;
  const tries = [p];
  if (p.endsWith('.js')) tries.push(`${p.slice(0, -3)}.ts`, `${p.slice(0, -3)}.tsx`, `${p.slice(0, -3)}.jsx`, `${p.slice(0, -3)}.mjs`);
  if (p.endsWith('.jsx')) tries.push(`${p.slice(0, -4)}.tsx`);
  if (p.endsWith('.mjs')) tries.push(`${p.slice(0, -4)}.mts`, `${p.slice(0, -4)}.ts`);
  for (const e of ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json']) tries.push(`${p}${e}`);
  for (const e of ['.ts', '.tsx', '.js', '.jsx', '.mjs']) tries.push(`${p}/index${e}`);
  return tries.find((t) => has(t)) ?? null;
}

// ── the selection ────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The files of the public tree: { files: Set, why: { file: reason }, problems: string[] }. `tracked`: every tracked path;
 * `manifest`: { include, exclude }; `packageFiles`: package.json's `files`; `runtimeAssets`: the build's own list;
 * `compilerInclude`: tsconfig's `include`; `read(path)`: a file's text (its imports are followed, private regions aside).
 */
export function selectFiles({ tracked, manifest, packageFiles = [], runtimeAssets = [], compilerInclude = [], read }) {
  const all = new Set(tracked);
  const excluded = matcher(manifest.exclude);
  const files = new Set();
  const why = {};
  const problems = [];
  const queue = [];
  const add = (p, reason) => {
    if (!all.has(p) || excluded(p) || files.has(p)) return;
    files.add(p); why[p] = reason;
    if (CODE.test(p)) queue.push(p);
    // the type declarations that stand beside a script (x.mjs → x.d.mts): the compiler reads them in its place
    const typed = /^(.*)\.(m|c)?js$/.exec(p);
    if (typed) add(`${typed[1]}.d.${typed[2] || ''}ts`, `types of ${p}`);
  };
  const addGlob = (glob, reason) => { const re = globToRegExp(glob); for (const p of tracked) if (re.test(p)) add(p, reason); };

  for (const g of manifest.include || []) addGlob(g, `include: ${g}`);
  for (const f of packageFiles) if (f !== 'dist') addGlob(f, `package files: ${f}`);
  for (const f of runtimeAssets) {
    if (!all.has(f)) problems.push(`the build’s runtime asset ${f} is not a tracked file`);
    else if (excluded(f)) problems.push(`the build’s runtime asset ${f} is excluded: the public tree would not build`);
    else add(f, 'runtime asset');
  }
  for (const g of compilerInclude) addGlob(g, `compiled: ${g}`);

  while (queue.length) {
    const from = queue.pop();
    let source = '';
    try { source = stripPrivate(read(from) ?? '', from).text; } catch (e) { problems.push(String(e.message || e)); continue; }
    for (const spec of importSpecifiers(source)) {
      const to = resolveImport(from, spec, (p) => all.has(p));
      if (!to) continue;
      if (excluded(to)) problems.push(`${from} imports ${to}, which is excluded: the public tree would not build`);
      else add(to, `imported by ${from}`);
    }
  }
  return { files, why, problems };
}

// ── the two files that are reduced ───────────────────────────────────────────────────────────────────────────────────

const idMatcher = (ids) => { const res = (ids || []).map((id) => new RegExp(`^${String(id).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`)); return (id) => res.some((r) => r.test(id)); };

/** The privacy scanner's pattern file without the site's own rules: the named rules, its hashed terms, and paths not in the tree. */
export function publicPatterns(json, { dropIds = [], keepHashed = [], has = () => true, dropIgnore = [] } = {}) {
  const drop = idMatcher(dropIds);
  return {
    ...json,
    patterns: (json.patterns || []).filter((p) => !drop(p.id)),
    ignore_paths: (json.ignore_paths || []).filter((p) => !dropIgnore.includes(p)),
    hashed_terms: (json.hashed_terms || []).filter((t) => keepHashed.includes(t.id)),
    exempt_blobs: (json.exempt_blobs || []).filter((b) => has(b.path)),
  };
}

/** package.json for the public tree: the named scripts only, the `files` the tree holds, and the manifest's own fields. */
export function publicPackage(pkg, { keepScripts = [], set = {}, unset = [] } = {}, has = () => true) {
  const out = { ...pkg };
  if (pkg.scripts) out.scripts = Object.fromEntries(Object.entries(pkg.scripts).filter(([k]) => keepScripts.includes(k)));
  if (Array.isArray(pkg.files)) out.files = pkg.files.filter((f) => f === 'dist' || has(f));
  for (const k of unset) delete out[k];
  return Object.assign(out, set);
}

// ── the last scan ────────────────────────────────────────────────────────────────────────────────────────────────────

/** Every line of the tree a forbid rule matches: [{ file, line, id, why }]. A rule: { id, re, flags?, why, only?, skip? }. */
export function forbidScan(files, read, rules) {
  const compiled = (rules || []).map((r) => ({ ...r, rx: new RegExp(r.re, r.flags ?? 'i'), onlyIn: r.only ? matcher(r.only) : null, skipIn: r.skip ? matcher(r.skip) : null }));
  const hits = [];
  for (const file of files) {
    const mine = compiled.filter((r) => (!r.onlyIn || r.onlyIn(file)) && !(r.skipIn && r.skipIn(file)));
    if (!mine.length) continue;
    let text;
    try { text = read(file); } catch { continue; }
    if (typeof text !== 'string') continue;
    text.split('\n').forEach((line, i) => { for (const r of mine) if (r.rx.test(line)) hits.push({ file, line: i + 1, id: r.id, why: r.why }); });
  }
  return hits;
}

/**
 * Of the privacy scanner's findings over the tree, the ones that stop the export: a finding at a severity the policy
 * names, or of a rule it names (at any severity), outside the paths it skips. No policy: the scanner is not asked.
 * A finding: { file, line, pattern, severity }. The policy: { failOn: [severity], alsoFailOnIds: [id or id.*], skip: [glob] }.
 */
export function gateFindings(findings, policy) {
  if (!policy) return [];
  const severities = new Set(policy.failOn || []);
  const named = idMatcher(policy.alsoFailOnIds || []);
  const skipped = matcher(policy.skip || []);
  return (findings || []).filter((f) => !skipped(f.file) && (severities.has(f.severity) || named(f.pattern)));
}

// ── the tree's own ignore file ───────────────────────────────────────────────────────────────────────────────────────

/**
 * The files of a tree that the tree's own .gitignore would keep out of a commit, as git itself answers (check-ignore).
 * The tree is not made a repository: an empty one is made beside it and pointed at the tree as its work tree, and the
 * machine's own ignore settings are left out so the answer is the tree's alone.
 */
export function ignoredFiles(treeDir, files) {
  if (!files.length) return [];
  const scratch = mkdtempSync(join(tmpdir(), 'timmy-export-git-'));
  try {
    execFileSync('git', ['init', '-q', scratch], { stdio: 'ignore' });
    const r = spawnSync('git', ['-c', 'core.excludesFile=', `--git-dir=${join(scratch, '.git')}`, `--work-tree=${treeDir}`, 'check-ignore', '--no-index', '-z', '--stdin'],
      { cwd: treeDir, input: files.join('\0'), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    // git's own contract: 0 = at least one is ignored, 1 = none is, anything else = it could not answer
    if (r.status !== 0 && r.status !== 1) throw new Error(`git check-ignore could not answer for ${treeDir}: ${String(r.stderr || r.error || '').trim().slice(0, 300)}`);
    return String(r.stdout || '').split('\0').filter(Boolean);
  } finally { rmSync(scratch, { recursive: true, force: true }); }
}

// ── the export ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** Text or not, by what the file holds and never by its name: a zero byte in its first 8,000 bytes is binary (the privacy scanner's own rule). */
export const isBinary = (buf) => { const n = Math.min(buf.length, 8000); for (let k = 0; k < n; k++) if (buf[k] === 0) return true; return false; };
const walk = (dir, base = dir) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name), base) : [relative(base, join(dir, e.name)).split('\\').join('/')])) : []);

async function main(argv) {
  const arg = (name, fallback = null) => { const i = argv.indexOf(name); return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback; };
  const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
  const out = arg('--out');
  if (!out) { console.error('usage: export-public.mjs --out <new folder> [--manifest <file>] [--report <file>] [--allow-hits]'); return 2; }
  const outDir = resolve(out);
  if (existsSync(outDir) && readdirSync(outDir).length) { console.error(`export-public: ${outDir} is not empty; name a new folder`); return 2; }
  const manifestFile = resolve(root, arg('--manifest', 'release/public/manifest.json'));
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
  const git = (...a) => execFileSync('git', ['-C', root, ...a], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const tracked = git('ls-files', '-z').split('\0').filter(Boolean);
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const tsconfig = JSON.parse(readFileSync(join(root, 'tsconfig.json'), 'utf8'));
  const { RUNTIME_ASSETS } = await import(pathToFileURL(join(root, 'scripts', 'copy-runtime-assets.mjs')).href);
  const read = (p) => readFileSync(join(root, p), 'utf8');

  const chosen = selectFiles({ tracked, manifest, packageFiles: pkg.files || [], runtimeAssets: [...RUNTIME_ASSETS], compilerInclude: tsconfig.include || [], read });
  if (chosen.problems.length) { for (const p of chosen.problems) console.error(`export-public: ${p}`); return 2; }

  // copy, cutting the private regions out of text files
  let regions = 0; let cutLines = 0;
  const cutFiles = [];
  for (const p of [...chosen.files].sort()) {
    const to = join(outDir, p);
    mkdirSync(dirname(to), { recursive: true });
    // a file is copied byte for byte, unless it is text that carries a private mark: then the marked part is cut out
    const bytes0 = readFileSync(join(root, p));
    if (!isBinary(bytes0) && bytes0.includes('@private-')) {
      const cut = stripPrivate(bytes0.toString('utf8'), p);
      if (cut.regions) { regions += cut.regions; cutLines += cut.lines; cutFiles.push(p); }
      writeFileSync(to, cut.text);
    } else copyFileSync(join(root, p), to);
    chmodSync(to, statSync(join(root, p)).mode & 0o777);
  }
  const inTree = (p) => existsSync(join(outDir, p));

  // the overlay: the public tree's own files, over the top
  const overlayDir = join(root, manifest.overlay || 'release/public/overlay');
  const overlay = walk(overlayDir).filter((p) => tracked.includes(relative(root, join(overlayDir, p)).split('\\').join('/')));
  for (const p of overlay) { const to = join(outDir, p); mkdirSync(dirname(to), { recursive: true }); copyFileSync(join(overlayDir, p), to); }

  // the two reduced files
  if (inTree('lanes/privacy/patterns.json') && manifest.privacyPatterns) {
    const reduced = publicPatterns(JSON.parse(readFileSync(join(outDir, 'lanes/privacy/patterns.json'), 'utf8')), { ...manifest.privacyPatterns, has: inTree });
    writeFileSync(join(outDir, 'lanes/privacy/patterns.json'), `${JSON.stringify(reduced, null, 1)}\n`);
  }
  writeFileSync(join(outDir, 'package.json'), `${JSON.stringify(publicPackage(JSON.parse(readFileSync(join(outDir, 'package.json'), 'utf8')), manifest.package || {}, inTree), null, 2)}\n`);

  // the tree's own ignore file must leave every file of the tree in
  const final = walk(outDir).sort();
  const bytes = final.reduce((n, p) => n + statSync(join(outDir, p)).size, 0); // the tree as written: the overlay and the reduced files too
  const texts = final.filter((p) => !isBinary(readFileSync(join(outDir, p)))); // every file that is text, whatever its name
  const ignored = ignoredFiles(outDir, final);
  if (ignored.length) {
    for (const p of ignored.slice(0, 40)) console.error(`export-public: the tree’s own .gitignore would leave ${p} out of a commit: the public repository would not hold it`);
    if (ignored.length > 40) console.error(`export-public: … and ${ignored.length - 40} more`);
    return 2;
  }

  // the last scan: (a) the manifest's rules and (c) the private ones, when that file exists
  const privateRulesFile = resolve(root, arg('--private-rules', '.timmy/private/public-export-forbid.json'));
  const privateRules = existsSync(privateRulesFile) ? (JSON.parse(readFileSync(privateRulesFile, 'utf8')).forbid || []) : [];
  const readOut = (p) => readFileSync(join(outDir, p), 'utf8');
  const hits = forbidScan(texts, readOut, [...(manifest.forbid || []), ...privateRules]);

  // (b) this repository's own scanner, with its full pattern set, over the tree
  let scanner = { asked: false, files: 0, findings: 0, gated: 0, by_rule: [] };
  if (manifest.privateScanner) {
    const { loadPatterns, scanText } = await import(pathToFileURL(join(root, 'lanes', 'privacy', 'scan.mjs')).href);
    const P = loadPatterns();
    const found = [];
    let scanned = 0;
    for (const p of texts) {
      if ((P.ignore || []).some((rx) => rx.test(p))) continue; // the lane's own exclusions (lock files, its pattern file, …)
      scanned++;
      for (const f of scanText(readOut(p), p, P, 'public-export')) found.push({ file: f.file ?? p, line: f.line, pattern: f.pattern, severity: f.severity });
    }
    const gated = gateFindings(found, manifest.privateScanner);
    scanner = { asked: true, files: scanned, findings: found.length, gated: gated.length, by_rule: Object.entries(gated.reduce((m, f) => { m[f.pattern] = (m[f.pattern] || 0) + 1; return m; }, {})) };
    for (const f of gated) hits.push({ file: f.file, line: f.line, id: `scanner:${f.pattern}`, why: `the privacy scanner’s rule ${f.pattern} (${f.severity})` });
  }
  const report = {
    schema: 1, kind: 'public-export', at: new Date().toISOString(), source: { commit: git('rev-parse', 'HEAD').trim(), branch: git('rev-parse', '--abbrev-ref', 'HEAD').trim(), dirty: git('status', '--porcelain').trim() !== '' },
    files: final.length, text_files: texts.length, bytes, tracked: tracked.length, overlay: overlay.length, private_regions: { regions, lines: cutLines, files: cutFiles },
    by_reason: Object.entries(Object.values(chosen.why).reduce((m, w) => { const k = w.startsWith('imported by') ? 'imported' : w.split(':')[0]; m[k] = (m[k] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]),
    forbidden: { hits: hits.length, by_rule: Object.entries(hits.reduce((m, h) => { m[h.id] = (m[h.id] || 0) + 1; return m; }, {})) },
    rules: { manifest: (manifest.forbid || []).length, private: privateRules.length }, scanner,
  };
  const reportFile = arg('--report');
  if (reportFile) writeFileSync(resolve(reportFile), `${JSON.stringify({ ...report, hits, why: chosen.why }, null, 1)}\n`);
  console.log(JSON.stringify(report));
  if (hits.length) {
    for (const h of hits.slice(0, 40)) console.error(`export-public: FORBIDDEN ${h.file}:${h.line} ${h.id} (${h.why})`);
    if (hits.length > 40) console.error(`export-public: … and ${hits.length - 40} more (see the report)`);
    return argv.includes('--allow-hits') ? 0 : 3;
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => { console.error(`export-public: ${e.message || e}`); process.exitCode = 1; });
}
