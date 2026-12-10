#!/usr/bin/env node
// timmy privacy — the public-repo privacy gate (ORDER privacy-d5n9).
//
//   timmy privacy scan [--tree <dir>] [--staged] [--ref <ref>] [--history [--all]] [--json out.json] [--md out.md]
//        [--severity critical,high,medium,review] [--patterns file] [--quiet] [--base <ref> | --no-base]
//   timmy privacy audit                          tree (every open order worktree) + full history, report + privacy.audit seal
//   timmy privacy fixture                        the §12 negative control: scans lanes/privacy/fixtures/must-fail.txt and MUST find it
//   timmy privacy hook install|check             the pre-commit hook (scans the staged diff; a match blocks the commit)
//   timmy privacy hash-term <term> [--add --id identity.x --severity high [--note …]]
//                                                sha256 of the lowercased term; --add stores the hash in patterns.json
//                                                (hashed_terms) and the literal ONLY in .timmy/private/identity-terms.json
//
// Findings: { file, line, pattern, severity, match (masked), where: tree|staged|history, commit? }.
// Exit code 1 when any finding at or above --fail-on (default: medium) exists — that is the gate.
//
// The base-identical rule (BASE_RULE below, sealed as privacy.rule): the staged and history
// scans exist to stop NEW exposure, so a blob that is byte-identical to the blob at the same
// path on the base ref (default origin/main; --base <ref>; --no-base to disable) is skipped and
// counted as base_identical — it is already public. A `--ref A..B` history scan takes A as its
// base. The tree scan never applies the rule: the tree is reported exactly as it is.
// Nothing here writes to the repo besides the reports it is told to write.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const args = process.argv.slice(2);
const flag = (k, d) => { const i = args.indexOf(k); return i >= 0 && args[i + 1] !== undefined && !args[i + 1].startsWith('--') ? args[i + 1] : d; };
const has = (k) => args.includes(k);
const cmd = args.find((a) => !a.startsWith('--') && !['tree', 'staged', 'ref', 'history', 'json', 'md', 'severity', 'patterns', 'fail-on', 'since', 'base'].some((f) => args[args.indexOf(a) - 1] === `--${f}`)) ?? 'scan';
const SEV = { critical: 4, high: 3, medium: 2, review: 1 };
const sha = (s) => createHash('sha256').update(s).digest('hex');

/** The sealed rule text (privacy.rule). Change the version when the semantics change. */
export const BASE_RULE = 'privacy.rule base-identical v1: a staged or history blob that is byte-identical to the blob at the same path on the base ref (default origin/main; a --ref A..B history scan uses A) is not a new leak and is skipped by the staged and history scans, counted as base_identical. The tree scan never applies this rule. Decided by the operator on 2026-09-11 (ORDER privacy-d5n9, option 1: no force-push, no history rewrite).';

/** The sealed rule text for exempt blobs (patterns.json exempt_blobs). Change the version when the semantics change. */
export const EXEMPT_RULE = 'privacy.rule exempt-blob v1: the tree, staged and history scans drop the findings of the patterns an exempt_blobs entry names for a file whose path is the entry\'s path and whose bytes have the entry\'s sha256, and count them as exempted. Any other bytes at that path, the same bytes at any other path, and every pattern the entry does not name are scanned in full. A malformed entry stops the gate. For third-party texts that must ship verbatim (license texts naming their authors).';

/** The base ref for the base-identical rule, or null when disabled / unresolvable. */
export function resolveBase(dir, refs = []) {
  if (has('--no-base')) return null;
  const range = refs.find((r) => typeof r === 'string' && r.includes('..'));
  const want = flag('--base', range ? range.split('..')[0] : 'origin/main');
  if (!want) return null;
  return git(dir, ['rev-parse', '--verify', '--quiet', `${want}^{commit}`]).ok ? want : null;
}

/** Blob id of `path` at `base`, or null when the path does not exist there. */
function baseBlob(dir, base, path) {
  if (!base) return null;
  const r = git(dir, ['rev-parse', '--verify', '--quiet', `${base}:${path}`]);
  return r.ok ? r.out.trim() : null;
}

export function loadPatterns(file = flag('--patterns', join(HERE, 'patterns.json'))) {
  const p = JSON.parse(readFileSync(file, 'utf8'));
  // hashed identity terms (blank-slate-v1k9): sha256(lowercased term) → { id, severity }
  const hashed = new Map();
  for (const t of p.hashed_terms ?? []) if (typeof t.sha256 === 'string' && /^[0-9a-f]{64}$/.test(t.sha256)) hashed.set(t.sha256, { id: t.id, severity: t.severity });
  // exempt blobs (EXEMPT_RULE): path → { sha256, patterns }; a malformed entry throws, so the gate fails closed
  const ids = new Set(p.patterns.map((x) => x.id));
  const exempt = new Map();
  for (const e of p.exempt_blobs ?? []) {
    const ok = e && typeof e.path === 'string' && e.path && !e.path.includes('*') && typeof e.sha256 === 'string' && /^[0-9a-f]{64}$/.test(e.sha256)
      && Array.isArray(e.patterns) && e.patterns.length > 0 && e.patterns.every((id) => ids.has(id)) && typeof e.why === 'string' && e.why.trim();
    if (!ok || exempt.has(e.path)) throw new Error(`patterns.json exempt_blobs: malformed or repeated entry ${JSON.stringify(e?.path ?? e)}`);
    exempt.set(e.path, { sha256: e.sha256, patterns: new Set(e.patterns) });
  }
  return {
    patterns: p.patterns.map((x) => ({ ...x, rx: new RegExp(x.re, (x.flags ?? '') + 'g') })),
    allow: p.allow.map((a) => new RegExp(a)),
    ignore: p.ignore_paths.map((a) => new RegExp(a)),
    hashed,
    exempt,
    sha256: sha(readFileSync(file, 'utf8')),
    file
  };
}

/** Tokens a hashed identity term can hide in: a whole email, else words of 4–64 chars (letters/digits/_+-;
 *  a dot splits, so a handle inside a hostname like `svc.<handle>.workers.dev` is still seen). */
export const TOKEN_RX = /[A-Za-z0-9][A-Za-z0-9._+-]{2,63}@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|[A-Za-z0-9][A-Za-z0-9_+-]{3,63}/g;
export const hashTerm = (term) => sha(String(term).trim().toLowerCase());

/** A finding's match is masked in reports: first 3 + last 2 chars, so the report never repeats the secret. */
const mask = (m) => (m.length <= 6 ? m[0] + '…' : m.slice(0, 3) + '…' + m.slice(-2));

export function scanText(text, file, P, where, extra = {}) {
  const out = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    if (P.allow.some((a) => a.test(line))) continue;
    if (P.hashed?.size) {
      TOKEN_RX.lastIndex = 0;
      let t;
      while ((t = TOKEN_RX.exec(line))) {
        const h = P.hashed.get(sha(t[0].toLowerCase()));
        if (h) out.push({ file, line: i + 1, pattern: h.id, severity: h.severity, match: mask(t[0]), col: t.index + 1, where, ...extra });
        if (out.length > 5000) return out;
      }
    }
    for (const p of P.patterns) {
      p.rx.lastIndex = 0;
      let m;
      while ((m = p.rx.exec(line))) {
        out.push({ file, line: i + 1, pattern: p.id, severity: p.severity, match: mask(m[0]), col: m.index + 1, where, ...extra });
        if (m.index === p.rx.lastIndex) p.rx.lastIndex++;
        if (out.length > 5000) return out;
      }
    }
  }
  return out;
}

/** EXEMPT_RULE: the findings left after an exempt entry for this exact path and these exact bytes; `dropped` counts the rest. */
export function exemptFilter(P, path, bytes, found) {
  const e = P.exempt?.get(path);
  if (!e || sha(bytes) !== e.sha256) return { kept: found, dropped: 0 };
  const kept = found.filter((f) => !e.patterns.has(f.pattern));
  return { kept, dropped: found.length - kept.length };
}

const isBinary = (buf) => { const n = Math.min(buf.length, 8000); for (let i = 0; i < n; i++) if (buf[i] === 0) return true; return false; };

function git(dir, argv, big = false) {
  const r = spawnSync('git', argv, { cwd: dir, encoding: 'utf8', maxBuffer: big ? 512 * 1024 * 1024 : 64 * 1024 * 1024 });
  return { ok: r.status === 0, out: r.stdout ?? '', err: r.stderr ?? '' };
}

/** Tracked + untracked-not-ignored files of a working tree. */
export function treeFiles(dir) {
  const r = git(dir, ['ls-files', '--cached', '--others', '--exclude-standard', '-z']);
  return r.out.split('\0').filter(Boolean);
}

export function scanTree(dir, P, where = 'tree') {
  const findings = [];
  const files = treeFiles(dir);
  let scanned = 0, exempted = 0;
  for (const f of files) {
    if (P.ignore.some((rx) => rx.test(f))) continue;
    const abs = join(dir, f);
    let st; try { st = statSync(abs); } catch { continue; }
    if (!st.isFile() || st.size > 8 * 1024 * 1024) continue;
    const buf = readFileSync(abs);
    if (isBinary(buf)) continue;
    scanned++;
    const { kept, dropped } = exemptFilter(P, f, buf, scanText(buf.toString('utf8'), f, P, where, { tree: relative(ROOT, dir) || '.' }));
    exempted += dropped;
    findings.push(...kept);
  }
  return { findings, files: files.length, scanned, exempted };
}

export function scanStaged(dir, P, base = resolveBase(dir)) {
  const names = git(dir, ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z']).out.split('\0').filter(Boolean);
  const findings = [];
  let baseIdentical = 0, exempted = 0;
  for (const f of names) {
    if (P.ignore.some((rx) => rx.test(f))) continue;
    if (base) {
      const staged = git(dir, ['rev-parse', '--verify', '--quiet', `:${f}`]).out.trim();
      if (staged && staged === baseBlob(dir, base, f)) { baseIdentical++; continue; } // BASE_RULE
    }
    const blob = spawnSync('git', ['show', `:${f}`], { cwd: dir, maxBuffer: 64 * 1024 * 1024 });
    if (blob.status !== 0 || isBinary(blob.stdout)) continue;
    const { kept, dropped } = exemptFilter(P, f, blob.stdout, scanText(blob.stdout.toString('utf8'), f, P, 'staged'));
    exempted += dropped;
    findings.push(...kept);
  }
  return { findings, files: names.length, base, base_identical: baseIdentical, exempted };
}

/**
 * Every blob ever reachable from the given refs (default: --all), scanned once per blob and path, and
 * attributed to the first commit that introduced it (oldest first), with the paths it lived at.
 */
export function scanHistory(dir, P, refs = ['--all'], base = resolveBase(dir, refs)) {
  const log = git(dir, ['log', ...refs, '--reverse', '--format=%H %ct %s', '--name-status', '--diff-filter=AM', '--no-renames'], true).out;
  const seen = new Map(); // "blob path" → finding count (each blob once per path, so an exemption at one path never covers a copy at another)
  const findings = [];
  let commit = null, when = null, subject = null, blobs = 0, commits = 0, baseIdentical = 0, exempted = 0;
  const lines = log.split('\n');
  for (const l of lines) {
    const mc = l.match(/^([0-9a-f]{40}) (\d+) (.*)$/);
    if (mc) { commit = mc[1]; when = new Date(Number(mc[2]) * 1000).toISOString(); subject = mc[3]; commits++; continue; }
    const mf = l.match(/^[AM]\t(.+)$/);
    if (!mf || !commit) continue;
    const path = mf[1];
    if (P.ignore.some((rx) => rx.test(path))) continue;
    const rev = git(dir, ['rev-parse', `${commit}:${path}`]);
    if (!rev.ok) continue;
    const blob = rev.out.trim();
    if (seen.has(`${blob} ${path}`)) continue;
    seen.set(`${blob} ${path}`, 0);
    if (base && blob === baseBlob(dir, base, path)) { baseIdentical++; continue; } // BASE_RULE
    const content = spawnSync('git', ['cat-file', '-p', blob], { cwd: dir, maxBuffer: 64 * 1024 * 1024 });
    if (content.status !== 0 || content.stdout.length > 8 * 1024 * 1024 || isBinary(content.stdout)) continue;
    blobs++;
    const { kept: f, dropped } = exemptFilter(P, path, content.stdout, scanText(content.stdout.toString('utf8'), path, P, 'history', { commit: commit.slice(0, 12), when, subject: subject.slice(0, 80), blob: blob.slice(0, 12) }));
    exempted += dropped;
    seen.set(`${blob} ${path}`, f.length);
    findings.push(...f);
  }
  return { findings, commits, blobs, base, base_identical: baseIdentical, exempted };
}

/** Which findings are still in the current tree vs only in history (the same file+pattern). */
export function classify(findings, treeSet) {
  return findings.map((f) => ({ ...f, in_tree: treeSet.has(`${f.file}|${f.pattern}`) }));
}

export function summarize(findings) {
  const by = (k) => { const o = {}; for (const f of findings) o[f[k]] = (o[f[k]] ?? 0) + 1; return o; };
  return { total: findings.length, by_severity: by('severity'), by_pattern: by('pattern'), files: new Set(findings.map((f) => f.file)).size };
}

export function markdown(title, sections) {
  const out = [`# ${title}`, ''];
  for (const s of sections) {
    out.push(`## ${s.title}`, '');
    if (s.note) out.push(s.note, '');
    if (s.findings?.length) {
      out.push('| severity | pattern | file | line | match | where |', '|---|---|---|---|---|---|');
      const sorted = [...s.findings].sort((a, b) => SEV[b.severity] - SEV[a.severity] || a.file.localeCompare(b.file) || a.line - b.line);
      for (const f of sorted.slice(0, s.limit ?? 400)) out.push(`| ${f.severity} | ${f.pattern} | ${f.file} | ${f.line} | \`${f.match}\` | ${f.where}${f.commit ? ' ' + f.commit : ''}${f.tree ? ' ' + f.tree : ''} |`);
      if (sorted.length > (s.limit ?? 400)) out.push(`| … | … | ${sorted.length - (s.limit ?? 400)} more | | | |`);
      out.push('');
    } else if (s.findings) out.push('_none_', '');
  }
  return out.join('\n');
}

function seal(subject, meta) {
  const a = ['tsx', 'src/cli.ts', 'seal', subject];
  for (const [k, v] of Object.entries(meta)) if (v != null && v !== '') a.push('--meta', `${k}=${String(v).replace(/\n/g, ' ').slice(0, 1500)}`);
  const r = spawnSync('npx', a, { cwd: ROOT, encoding: 'utf8' });
  if (r.status !== 0) { process.stderr.write(r.stderr ?? ''); throw new Error(`seal ${subject} failed`); }
  const store = existsSync(join(ROOT, '.timmy', 'store-pin')) ? readFileSync(join(ROOT, '.timmy', 'store-pin'), 'utf8').trim() : join(ROOT, '.timmy', 'receipts');
  const lines = readFileSync(join(store, 'runs.jsonl'), 'utf8').trim().split('\n');
  return JSON.parse(lines[lines.length - 1]).hash;
}

const failOn = SEV[flag('--fail-on', 'medium')] ?? 2;
const gate = (findings) => findings.filter((f) => SEV[f.severity] >= failOn);

if (import.meta.url === new URL(`file://${process.argv[1]}`).href || process.argv[1]?.endsWith('scan.mjs')) {
  const P = loadPatterns();
  const jsonOut = flag('--json');
  const mdOut = flag('--md');
  try {
    if (cmd === 'fixture') {
      // §12 negative control: the fixture MUST trip the gate, or the gate is broken.
      const fx = join(HERE, 'fixtures', 'must-fail.txt');
      const f = scanText(readFileSync(fx, 'utf8'), relative(ROOT, fx), P, 'fixture');
      const g = gate(f);
      const trips = g.length >= 8 && ['critical', 'high', 'medium'].every((s) => g.some((x) => x.severity === s)) && g.some((x) => x.pattern === 'identity.fixture');
      // …and the tree/staged/history scans must skip the fixture itself (patterns.json ignore_paths),
      // or the negative control would fail every real scan. Both facts are asserted together.
      const excluded = P.ignore.some((rx) => rx.test(relative(ROOT, fx)));
      const ok = trips && excluded;
      const note = !trips ? 'THE GATE IS BROKEN: the must-fail fixture did not trip it (or the hashed-term path is dead)' : !excluded ? 'THE GATE IS BROKEN: the fixture is not in ignore_paths, so every tree scan would fail on it' : 'the negative control trips the gate and is excluded from tree scans';
      console.log(JSON.stringify({ ok, fixture: relative(ROOT, fx), findings: f.length, gated: g.length, severities: summarize(g).by_severity, excluded_from_tree_scans: excluded, note }));
      process.exit(ok ? 0 : 1);
    }
    if (cmd === 'hash-term') {
      const term = args.find((a, i) => i > 0 && args[i - 1] === 'hash-term');
      if (!term) throw new Error('usage: timmy privacy hash-term <term> [--add --id identity.x --severity high [--note …]]');
      const h = hashTerm(term);
      if (has('--add')) {
        const id = flag('--id', 'identity.term'), severity = flag('--severity', 'high'), note = flag('--note', 'operator-added identity term');
        const pj = JSON.parse(readFileSync(P.file, 'utf8'));
        pj.hashed_terms = (pj.hashed_terms ?? []).filter((t) => t.sha256 !== h);
        pj.hashed_terms.push({ id, severity, sha256: h, note });
        writeFileSync(P.file, JSON.stringify(pj, null, 1) + '\n');
        const priv = join(ROOT, '.timmy', 'private', 'identity-terms.json');
        mkdirSync(join(ROOT, '.timmy', 'private'), { recursive: true });
        const cur = existsSync(priv) ? JSON.parse(readFileSync(priv, 'utf8')) : { terms: [] };
        cur.terms = [...cur.terms.filter((t) => t.sha256 !== h), { id, term, sha256: h }];
        writeFileSync(priv, JSON.stringify(cur, null, 1) + '\n', { mode: 0o600 });
        console.log(JSON.stringify({ ok: true, id, severity, sha256: h, added_to: relative(ROOT, P.file), literal_kept_in: relative(ROOT, priv) }));
      } else console.log(JSON.stringify({ sha256: h }));
      process.exit(0);
    }
    if (cmd === 'hook') {
      const hook = join(ROOT, '.git', 'hooks', 'pre-commit');
      const gitDir = git(ROOT, ['rev-parse', '--git-common-dir']).out.trim();
      const target = join(ROOT, gitDir, 'hooks', 'pre-commit');
      if (args.includes('install')) {
        mkdirSync(join(ROOT, gitDir, 'hooks'), { recursive: true });
        writeFileSync(target, `#!/bin/sh\n# timmy privacy gate (ORDER privacy-d5n9): a staged match blocks the commit\nexec node "$(git rev-parse --show-toplevel)/lanes/privacy/scan.mjs" scan --staged --fail-on medium\n`, { mode: 0o755 });
        console.log(JSON.stringify({ ok: true, installed: target }));
      } else {
        console.log(JSON.stringify({ installed: existsSync(target), path: target, note: existsSync(hook) ? 'per-worktree hook present' : 'shared hooks dir' }));
      }
      process.exit(0);
    }
    if (cmd === 'audit') {
      // every order worktree's tree + the shared full history
      const wts = git(ROOT, ['worktree', 'list', '--porcelain']).out.split('\n').filter((l) => l.startsWith('worktree ')).map((l) => l.slice(9));
      const trees = [];
      const all = [];
      for (const wt of wts) { const r = scanTree(wt, P, 'tree'); trees.push({ tree: wt, ...summarize(r.findings), files: r.files, scanned: r.scanned }); all.push(...r.findings); }
      const hist = scanHistory(ROOT, P, ['--all']);
      const treeSet = new Set(all.map((f) => `${f.file}|${f.pattern}`));
      const histClassified = classify(hist.findings, treeSet);
      const report = { generated_at: new Date().toISOString(), patterns_sha256: P.sha256, trees, history: { commits: hist.commits, blobs: hist.blobs, ...summarize(hist.findings), only_in_history: histClassified.filter((f) => !f.in_tree).length }, findings: { tree: all, history: histClassified } };
      const md = markdown('privacy.audit — woodman33/timmy-tui', [
        { title: 'Working trees', note: trees.map((t) => `- ${t.tree}: ${t.total} findings in ${t.files} files (${t.scanned} text files scanned) — ${JSON.stringify(t.by_severity)}`).join('\n') },
        { title: 'History', note: `${hist.commits} commits, ${hist.blobs} distinct text blobs scanned; ${hist.findings.length} findings, ${report.history.only_in_history} of them only in history (no longer in any tree). By pattern: ${JSON.stringify(report.history.by_pattern)}` },
        { title: 'Findings in the working trees (gate: critical/high/medium)', findings: gate(all), limit: 600 },
        { title: 'Findings only in history (first commit that introduced each)', findings: gate(histClassified.filter((f) => !f.in_tree)), limit: 400 },
        { title: 'Review-tier findings (brand / media)', findings: [...all, ...histClassified].filter((f) => f.severity === 'review'), limit: 200 }
      ]);
      if (jsonOut) writeFileSync(jsonOut, JSON.stringify(report, null, 1));
      if (mdOut) writeFileSync(mdOut, md);
      const receipt = has('--no-seal') ? null : seal('privacy.audit', { order: 'privacy-d5n9', patterns_sha256: P.sha256, trees: trees.length, tree_findings: all.length, tree_critical: all.filter((f) => f.severity === 'critical').length, tree_high: all.filter((f) => f.severity === 'high').length, tree_medium: all.filter((f) => f.severity === 'medium').length, tree_review: all.filter((f) => f.severity === 'review').length, history_commits: hist.commits, history_blobs: hist.blobs, history_findings: hist.findings.length, history_only: report.history.only_in_history, history_critical: hist.findings.filter((f) => f.severity === 'critical').length, report_sha256: mdOut ? sha(md) : '', report: mdOut ? relative(ROOT, mdOut) : '', gitleaks: flag('--gitleaks', '') });
      console.log(JSON.stringify({ ok: true, trees, history: report.history, receipt, json: jsonOut, md: mdOut }, null, 1));
      process.exit(0);
    }
    // scan
    let result;
    if (has('--staged')) result = scanStaged(ROOT, P);
    else if (has('--history')) result = scanHistory(ROOT, P, flag('--ref') ? [flag('--ref')] : ['--all']);
    else {
      const dir = resolve(flag('--tree', ROOT));
      result = scanTree(dir, P);
      // Fail closed (2026-12-10): a scan that read no file must never say ok. git lists the files a tree scan reads, so a
      // folder that is not a git work tree, or one git ignores entirely, lists none, and "0 findings" there says nothing.
      if (!result.files) throw new Error(`nothing was scanned: git lists no file in ${dir} (it is not a git work tree, or git ignores all of it), so this scan cannot say the tree is clean`);
    }
    const g = gate(result.findings);
    const out = { ok: g.length === 0, ...summarize(result.findings), scanned: result.scanned ?? undefined, gated: g.length, fail_on: flag('--fail-on', 'medium'), base: result.base ?? undefined, base_identical: result.base_identical ?? undefined, exempted: result.exempted ?? undefined, patterns_sha256: P.sha256, findings: has('--quiet') ? undefined : result.findings.slice(0, 2000) };
    if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ ...out, findings: result.findings }, null, 1));
    if (mdOut) writeFileSync(mdOut, markdown('privacy.scan', [{ title: 'Findings', findings: result.findings }]));
    if (!has('--quiet') && !jsonOut) console.log(JSON.stringify(out, null, 1)); else console.log(JSON.stringify({ ...out, findings: undefined }));
    if (g.length) { console.error(`[privacy] BLOCKED: ${g.length} finding(s) at or above ${flag('--fail-on', 'medium')}; see the report`); process.exit(1); }
  } catch (e) {
    console.error(`[privacy] ${e instanceof Error ? e.message : String(e)}`);
    process.exit(2);
  }
}
