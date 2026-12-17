/**
 * Drop-watcher security hardening (folder-drop / organic autospawn pipeline).
 *
 *   1. Per-agent drop rate limiting   — DropRateLimiter: a sliding window per agentId plus a cooldown once the
 *      threshold is crossed. Excess drops are rejected silently (no agent.start, no bus spam, no throw).
 *   2. Payload SHA-256 verification   — the intake hash is re-checked right before spawn (catches tampering between
 *      intake and spawn) and compared with an expected checksum from a "<file>.sha256" sidecar, a SHA256SUMS manifest
 *      in the inbox folder, or an explicit option. A mismatch refuses the spawn and is logged.
 *   3. Low-privilege watcher isolation — planWatcherIsolation / setupWatcherIsolation generate the commands, the
 *      launchd plist (macOS) or systemd unit (Linux) and a wrapper that run "timmy drop watch" as a dedicated OS user
 *      (default "timmy-watcher", never the Agent Pass broker user), and lock the drop root + inbox folders to 0700.
 *      Account creation always needs root, so it is written out as a script for an operator to review and run; this
 *      module never runs sudo or creates users itself, and --dry-run touches nothing at all.
 */
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { userInfo } from 'node:os';
import { hashFile } from '../project/intake.js';

// ---------------------------------------------------------------------------------------------------------------
// 1. Rate limiting
// ---------------------------------------------------------------------------------------------------------------

export interface DropRateLimitConfig {
  /** Max drops accepted per agent inside one window. 0 or less disables the limiter. */
  maxDropsPerWindow?: number;
  /** Sliding window length in ms. */
  windowMs?: number;
  /** Once an agent crosses the threshold, every drop is rejected for this long (ms). Defaults to windowMs. */
  cooldownMs?: number;
  /** Clock seam for tests. */
  now?: () => number;
}

export interface RateLimitDecision {
  allowed: boolean;
  /** ms until the agent may drop again (0 when allowed). */
  retryAfterMs: number;
  /** Drops counted in the current window, including this one when allowed. */
  count: number;
  reason?: 'rate_limited' | 'cooldown';
}

/** Generous defaults so normal multi-drop pipelines (and the 12-test autospawn suite) never trip them. */
export const DEFAULT_DROP_RATE_MAX = 30;
export const DEFAULT_DROP_RATE_WINDOW_MS = 60_000;

const intEnv = (v: string | undefined, d: number): number => {
  if (v === undefined || v.trim() === '') return d;
  const n = Number(v);
  return Number.isFinite(n) ? Math.floor(n) : d;
};

/** The limiter config from env: TIMMY_DROP_RATE_MAX, TIMMY_DROP_RATE_WINDOW_MS, TIMMY_DROP_RATE_COOLDOWN_MS. */
export function rateLimitConfigFromEnv(env: Record<string, string | undefined> = process.env): Required<Omit<DropRateLimitConfig, 'now'>> {
  const windowMs = Math.max(1, intEnv(env.TIMMY_DROP_RATE_WINDOW_MS, DEFAULT_DROP_RATE_WINDOW_MS));
  return {
    maxDropsPerWindow: intEnv(env.TIMMY_DROP_RATE_MAX, DEFAULT_DROP_RATE_MAX),
    windowMs,
    cooldownMs: Math.max(0, intEnv(env.TIMMY_DROP_RATE_COOLDOWN_MS, windowMs)),
  };
}

export class DropRateLimiter {
  readonly max: number;
  readonly windowMs: number;
  readonly cooldownMs: number;
  private readonly now: () => number;
  private readonly hits = new Map<string, number[]>();
  private readonly blockedUntil = new Map<string, number>();

  constructor(cfg: DropRateLimitConfig = {}) {
    const env = rateLimitConfigFromEnv();
    this.max = cfg.maxDropsPerWindow ?? env.maxDropsPerWindow;
    this.windowMs = Math.max(1, cfg.windowMs ?? env.windowMs);
    this.cooldownMs = Math.max(0, cfg.cooldownMs ?? (cfg.windowMs ?? env.cooldownMs));
    this.now = cfg.now ?? Date.now;
  }

  get enabled(): boolean { return this.max > 0; }

  /** Records a drop for agentId when allowed; never records a rejected one (so floods do not extend themselves). */
  check(agentId: string): RateLimitDecision {
    if (!this.enabled) return { allowed: true, retryAfterMs: 0, count: 0 };
    const id = agentId.toLowerCase();
    const t = this.now();
    const until = this.blockedUntil.get(id);
    if (until !== undefined) {
      if (t < until) return { allowed: false, retryAfterMs: until - t, count: this.hits.get(id)?.length ?? 0, reason: 'cooldown' };
      this.blockedUntil.delete(id);
      this.hits.delete(id);
    }
    const recent = (this.hits.get(id) ?? []).filter((h) => t - h < this.windowMs);
    if (recent.length >= this.max) {
      const end = t + (this.cooldownMs > 0 ? this.cooldownMs : this.windowMs - (t - recent[0]));
      this.blockedUntil.set(id, end);
      this.hits.set(id, recent);
      return { allowed: false, retryAfterMs: end - t, count: recent.length, reason: 'rate_limited' };
    }
    recent.push(t);
    this.hits.set(id, recent);
    return { allowed: true, retryAfterMs: 0, count: recent.length };
  }

  reset(agentId?: string): void {
    if (agentId === undefined) { this.hits.clear(); this.blockedUntil.clear(); return; }
    this.hits.delete(agentId.toLowerCase());
    this.blockedUntil.delete(agentId.toLowerCase());
  }
}

let processLimiter: DropRateLimiter | null = null;
/** The process-wide limiter used when a caller passes no rateLimit option (built from env on first use). */
export function defaultDropRateLimiter(): DropRateLimiter {
  if (!processLimiter) processLimiter = new DropRateLimiter();
  return processLimiter;
}
/** Test seam: forget the process-wide limiter so the next call rebuilds it from env. */
export function resetDefaultDropRateLimiter(): void { processLimiter = null; }

/** Normalizes the rateLimit option: an instance is used as is, a config builds one, false disables. */
export function toRateLimiter(opt: DropRateLimiter | DropRateLimitConfig | false | undefined): DropRateLimiter | null {
  if (opt === false) return null;
  if (opt instanceof DropRateLimiter) return opt;
  if (opt) return new DropRateLimiter(opt);
  return defaultDropRateLimiter();
}

// ---------------------------------------------------------------------------------------------------------------
// 2. Payload checksum verification
// ---------------------------------------------------------------------------------------------------------------

export const CHECKSUM_SIDECAR_EXT = '.sha256';
export const CHECKSUM_MANIFEST_NAMES = ['SHA256SUMS', 'SHA256SUMS.txt', 'checksums.sha256'] as const;

const HEX64 = /^[0-9a-f]{64}$/i;

/** SHA-256 hex of a file, streamed in 1 MiB pieces (same hasher the intake uses). */
export function sha256File(path: string): string { return hashFile(path); }

/** True for a checksum sidecar or manifest: these ride along with a payload and are never drops themselves. */
export function isChecksumCompanion(name: string): boolean {
  const n = basename(name);
  return n.toLowerCase().endsWith(CHECKSUM_SIDECAR_EXT) || (CHECKSUM_MANIFEST_NAMES as readonly string[]).includes(n);
}

export interface ChecksumOptions {
  /** Expected SHA-256 by file basename or absolute path (explicit option / external manifest). */
  expected?: Record<string, string>;
  /** Refuse any payload that has no expected checksum (sidecar, manifest or option). Default false. */
  requireExpected?: boolean;
  /** Turn verification off entirely (not recommended). Default true. */
  enabled?: boolean;
}

export type ChecksumSource = 'option' | 'sidecar' | 'manifest';

function parseSumLine(line: string): { hash: string; name?: string } | null {
  const m = /^([0-9a-f]{64})(?:\s+\*?(.+))?$/i.exec(line.trim());
  return m ? { hash: m[1].toLowerCase(), name: m[2]?.trim() } : null;
}

/** The checksum a payload is expected to have, and where it came from, or null when none is declared. */
export function readExpectedChecksum(file: string, opts: ChecksumOptions = {}): { hash: string; source: ChecksumSource } | { error: string; source: ChecksumSource } | null {
  const name = basename(file);
  const explicit = opts.expected?.[resolve(file)] ?? opts.expected?.[file] ?? opts.expected?.[name];
  if (explicit !== undefined) {
    const h = explicit.trim().replace(/^sha256:/i, '').toLowerCase();
    return HEX64.test(h) ? { hash: h, source: 'option' } : { error: 'malformed expected checksum option', source: 'option' };
  }
  const sidecar = file + CHECKSUM_SIDECAR_EXT;
  if (existsSync(sidecar)) {
    let text = '';
    try { text = readFileSync(sidecar, 'utf8'); } catch { return { error: 'checksum sidecar cannot be read', source: 'sidecar' }; }
    const first = text.split('\n').map((l) => l.trim()).find(Boolean) ?? '';
    const p = parseSumLine(first.replace(/^sha256:/i, ''));
    return p ? { hash: p.hash, source: 'sidecar' } : { error: 'malformed checksum sidecar', source: 'sidecar' };
  }
  for (const m of CHECKSUM_MANIFEST_NAMES) {
    const mp = join(dirname(file), m);
    if (!existsSync(mp)) continue;
    let text = '';
    try { text = readFileSync(mp, 'utf8'); } catch { continue; }
    for (const line of text.split('\n')) {
      const p = parseSumLine(line);
      if (p?.name && basename(p.name) === name) return { hash: p.hash, source: 'manifest' };
    }
  }
  return null;
}

export interface ChecksumVerdict {
  ok: boolean;
  /** Hash taken at intake. */
  intakeSha: string;
  /** Hash re-taken right before spawn. */
  actualSha: string;
  expectedSha?: string;
  source?: ChecksumSource | 'intake';
  reason?: string;
}

/**
 * Pre-spawn verification: re-hashes the payload, refuses when it changed since intake (TOCTOU) or when it differs
 * from the declared checksum. Never throws; a file that vanished is a refusal.
 */
export function verifyPayloadChecksum(file: string, intakeSha: string, opts: ChecksumOptions = {}): ChecksumVerdict {
  if (opts.enabled === false) return { ok: true, intakeSha, actualSha: intakeSha };
  let actualSha = '';
  try { actualSha = sha256File(file); } catch (err) {
    return { ok: false, intakeSha, actualSha: '', source: 'intake', reason: 'payload vanished or became unreadable before spawn (' + ((err as NodeJS.ErrnoException).code ?? 'error') + ')' };
  }
  if (actualSha !== intakeSha) {
    return { ok: false, intakeSha, actualSha, expectedSha: intakeSha, source: 'intake', reason: 'payload changed between intake and spawn' };
  }
  const exp = readExpectedChecksum(file, opts);
  if (exp && 'error' in exp) return { ok: false, intakeSha, actualSha, source: exp.source, reason: exp.error };
  if (exp) {
    return exp.hash === actualSha
      ? { ok: true, intakeSha, actualSha, expectedSha: exp.hash, source: exp.source }
      : { ok: false, intakeSha, actualSha, expectedSha: exp.hash, source: exp.source, reason: 'payload SHA-256 does not match its ' + exp.source + ' checksum' };
  }
  if (opts.requireExpected) return { ok: false, intakeSha, actualSha, reason: 'no expected checksum (sidecar, manifest or option) and one is required' };
  return { ok: true, intakeSha, actualSha, source: 'intake' };
}

/** Structured record of a refused drop, for logs, receipts and the master log. */
export interface DropRejection {
  kind: 'checksum_mismatch' | 'rate_limited';
  agentId: string;
  runId?: string;
  path: string;
  at: string;
  reason: string;
  intakeSha?: string;
  actualSha?: string;
  expectedSha?: string;
  source?: string;
  retryAfterMs?: number;
}

// ---------------------------------------------------------------------------------------------------------------
// 3. Low-privilege watcher user + locked inbox permissions
// ---------------------------------------------------------------------------------------------------------------

export const DEFAULT_WATCHER_USER = 'timmy-watcher';
export const DEFAULT_BROKER_USER = 'timmy-broker';
export const INBOX_DIR_MODE = 0o700;
export const INBOX_FILE_MODE = 0o600;
const USER_RE = /^[a-z_][a-z0-9_-]{0,31}$/;

export interface InboxPermissionIssue { path: string; mode: string; problem: string }
export interface InboxPermissionReport { ok: boolean; checked: string[]; issues: InboxPermissionIssue[] }

const modeStr = (m: number): string => '0' + (m & 0o777).toString(8).padStart(3, '0');
const currentUid = (): number | undefined => (typeof process.getuid === 'function' ? process.getuid() : undefined);

/** The drop root plus every inbox-<agentId> folder (and intents/) under it. */
export function inboxDirsUnder(root: string): string[] {
  const out = [root];
  let names: string[] = [];
  try { names = readdirSync(root); } catch { return existsSync(root) ? out : []; }
  for (const n of names.sort()) {
    if (!/^inbox-[a-z0-9][a-z0-9._-]{0,62}$/i.test(n) && n !== 'intents') continue;
    try { if (lstatSync(join(root, n)).isDirectory()) out.push(join(root, n)); } catch { /* gone */ }
  }
  return out;
}

/**
 * Checks that the drop root and its inbox folders are real directories (not links), owner-only (no group/other
 * bits) and owned by expectedUid (default: this process's uid, i.e. the watcher user when run under it).
 */
export function checkInboxPermissions(root: string, opts: { expectedUid?: number } = {}): InboxPermissionReport {
  const expectedUid = opts.expectedUid ?? currentUid();
  const issues: InboxPermissionIssue[] = [];
  const checked: string[] = [];
  if (!existsSync(root)) return { ok: false, checked, issues: [{ path: root, mode: '-', problem: 'drop root does not exist' }] };
  for (const d of inboxDirsUnder(root)) {
    checked.push(d);
    let st;
    try { st = lstatSync(d); } catch { issues.push({ path: d, mode: '-', problem: 'cannot stat' }); continue; }
    const mode = modeStr(st.mode);
    if (st.isSymbolicLink()) { issues.push({ path: d, mode, problem: 'is a symbolic link' }); continue; }
    if ((st.mode & 0o077) !== 0) issues.push({ path: d, mode, problem: 'group/other can access it (want ' + modeStr(INBOX_DIR_MODE) + ')' });
    if ((st.mode & 0o700) !== 0o700) issues.push({ path: d, mode, problem: 'owner lacks rwx' });
    if (expectedUid !== undefined && st.uid !== expectedUid) issues.push({ path: d, mode, problem: 'owned by uid ' + st.uid + ', want uid ' + expectedUid });
  }
  return { ok: issues.length === 0, checked, issues };
}

/**
 * Locks the drop root and its inbox folders to 0700 and the files in inbox folders to 0600. Only touches paths this
 * process owns (chmod on someone else's folder would fail anyway). dryRun reports what it would change.
 */
export function lockInboxPermissions(root: string, opts: { dryRun?: boolean; create?: boolean } = {}): { changed: string[]; skipped: string[] } {
  const changed: string[] = [];
  const skipped: string[] = [];
  if (!existsSync(root)) {
    if (!opts.create) return { changed, skipped: [root] };
    if (!opts.dryRun) mkdirSync(root, { recursive: true, mode: INBOX_DIR_MODE });
    changed.push(root);
    if (opts.dryRun) return { changed, skipped };
  }
  const uid = currentUid();
  const fix = (p: string, want: number): void => {
    let st;
    try { st = lstatSync(p); } catch { skipped.push(p); return; }
    if (st.isSymbolicLink()) { skipped.push(p); return; }
    if (uid !== undefined && st.uid !== uid) { skipped.push(p); return; }
    if ((st.mode & 0o777) === want) return;
    if (!opts.dryRun) chmodSync(p, want);
    if (!changed.includes(p)) changed.push(p);
  };
  for (const d of inboxDirsUnder(root)) {
    fix(d, INBOX_DIR_MODE);
    if (d === root) continue;
    let files: string[] = [];
    try { files = readdirSync(d); } catch { continue; }
    for (const f of files) {
      const p = join(d, f);
      try { if (lstatSync(p).isFile()) fix(p, INBOX_FILE_MODE); } catch { /* gone */ }
    }
  }
  return { changed, skipped };
}

export interface WatcherIsolationOptions {
  watcherUser?: string;
  brokerUser?: string;
  /** Drop root the watcher owns. */
  dropRoot: string;
  outRoot?: string;
  /** Absolute path of the node binary and of timmy's entry (dist/timmy.js). */
  nodeBin?: string;
  timmyEntry?: string;
  platform?: NodeJS.Platform;
  /** Where the generated files go. */
  outDir?: string;
  /** macOS uid/gid for the service account (dscl needs explicit ids). */
  uid?: number;
}

export interface WatcherIsolationPlan {
  watcherUser: string;
  brokerUser: string;
  platform: 'darwin' | 'linux' | 'other';
  dropRoot: string;
  /** Root-only steps, written to setup-watcher-user.sh for an operator to review and run with sudo. */
  rootCommands: string[];
  /** Files to write: path -> contents. */
  files: Record<string, string>;
  notes: string[];
}

const shq = (s: string): string => "'" + s.replace(/'/g, "'\\''") + "'";
const xml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Builds (never runs) the isolation plan. Throws on an unsafe config: bad names or watcher == broker. */
export function planWatcherIsolation(o: WatcherIsolationOptions): WatcherIsolationPlan {
  const watcherUser = o.watcherUser ?? DEFAULT_WATCHER_USER;
  const brokerUser = o.brokerUser ?? DEFAULT_BROKER_USER;
  if (!USER_RE.test(watcherUser)) throw new Error('invalid watcher user name: ' + watcherUser);
  if (!USER_RE.test(brokerUser)) throw new Error('invalid broker user name: ' + brokerUser);
  if (watcherUser === brokerUser) throw new Error('the watcher must run as a different OS user than the Agent Pass broker');
  let login = '';
  try { login = userInfo().username; } catch { login = ''; }
  if (watcherUser === 'root' || watcherUser === login) throw new Error('the watcher user must be a dedicated service account, not root or the current login user');
  const plat = o.platform ?? process.platform;
  const platform: WatcherIsolationPlan['platform'] = plat === 'darwin' ? 'darwin' : plat === 'linux' ? 'linux' : 'other';
  const dropRoot = resolve(o.dropRoot);
  const outRoot = o.outRoot ? resolve(o.outRoot) : join(dirname(dropRoot), 'out');
  const nodeBin = o.nodeBin ?? process.execPath;
  const timmyEntry = o.timmyEntry ?? resolve('dist/timmy.js');
  const outDir = resolve(o.outDir ?? join('.timmy', 'watcher-isolation'));
  const uid = o.uid ?? 497;
  const label = 'dev.timmy.drop-watcher';
  const files: Record<string, string> = {};
  const rootCommands: string[] = ['set -eu'];
  const notes: string[] = [];

  const wrapper = join(outDir, 'run-drop-watcher.sh');
  files[wrapper] = [
    '#!/bin/sh',
    '# Runs the timmy drop watcher as the dedicated low-privilege user ' + watcherUser + '.',
    '# Refuses to start as root, as the broker user, or with raw provider keys in its environment.',
    'set -eu',
    'me="$(id -un)"',
    'if [ "$(id -u)" = "0" ]; then echo "refusing to run the drop watcher as root" >&2; exit 64; fi',
    'if [ "$me" = ' + shq(brokerUser) + ' ]; then echo "drop watcher must not share the broker user" >&2; exit 64; fi',
    'if [ "$me" != ' + shq(watcherUser) + ' ]; then echo "drop watcher must run as ' + watcherUser + ' (is $me)" >&2; exit 64; fi',
    'umask 077',
    'unset OPENROUTER_API_KEY OPENAI_API_KEY ANTHROPIC_API_KEY AWS_SECRET_ACCESS_KEY GITHUB_TOKEN NPM_TOKEN',
    'export TIMMY_DROP_ROOT=' + shq(dropRoot),
    'export TIMMY_OUT_ROOT=' + shq(outRoot),
    'export TIMMY_WATCHER_USER=' + shq(watcherUser),
    'exec ' + shq(nodeBin) + ' ' + shq(timmyEntry) + ' drop watch --lock-inbox',
    '',
  ].join('\n');

  if (platform === 'darwin') {
    const plist = join(outDir, label + '.plist');
    files[plist] = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
      '<plist version="1.0"><dict>',
      '  <key>Label</key><string>' + label + '</string>',
      '  <key>UserName</key><string>' + xml(watcherUser) + '</string>',
      '  <key>GroupName</key><string>' + xml(watcherUser) + '</string>',
      '  <key>ProgramArguments</key><array><string>/bin/sh</string><string>' + xml(wrapper) + '</string></array>',
      '  <key>Umask</key><integer>63</integer>',
      '  <key>RunAtLoad</key><true/>',
      '  <key>KeepAlive</key><true/>',
      '  <key>StandardErrorPath</key><string>/var/log/timmy-drop-watcher.log</string>',
      '</dict></plist>',
      '',
    ].join('\n');
    rootCommands.push(
      '# 1. dedicated hidden service account + group (no shell, no password, no login)',
      'if ! dscl . -read /Users/' + watcherUser + ' >/dev/null 2>&1; then',
      '  dscl . -create /Groups/' + watcherUser,
      '  dscl . -create /Groups/' + watcherUser + ' PrimaryGroupID ' + uid,
      '  dscl . -create /Users/' + watcherUser,
      '  dscl . -create /Users/' + watcherUser + ' UniqueID ' + uid,
      '  dscl . -create /Users/' + watcherUser + ' PrimaryGroupID ' + uid,
      '  dscl . -create /Users/' + watcherUser + ' UserShell /usr/bin/false',
      '  dscl . -create /Users/' + watcherUser + ' NFSHomeDirectory /var/empty',
      '  dscl . -create /Users/' + watcherUser + ' IsHidden 1',
      '  dscl . -create /Users/' + watcherUser + ' Password "*"',
      'fi',
    );
  } else if (platform === 'linux') {
    const unit = join(outDir, 'timmy-drop-watcher.service');
    files[unit] = [
      '[Unit]',
      'Description=timmy drop watcher (low-privilege, isolated from the Agent Pass broker)',
      'After=network.target',
      '',
      '[Service]',
      'User=' + watcherUser,
      'Group=' + watcherUser,
      'ExecStart=/bin/sh ' + wrapper,
      'UMask=0077',
      'NoNewPrivileges=true',
      'PrivateTmp=true',
      'ProtectSystem=strict',
      'ProtectHome=read-only',
      'ReadWritePaths=' + dropRoot + ' ' + outRoot,
      'Restart=on-failure',
      '',
      '[Install]',
      'WantedBy=multi-user.target',
      '',
    ].join('\n');
    rootCommands.push(
      '# 1. dedicated system account (no login shell, no home)',
      'id -u ' + watcherUser + ' >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin --user-group ' + watcherUser,
    );
  } else {
    notes.push('No service-manager template for this platform; run the wrapper under a dedicated account manually.');
  }

  rootCommands.push(
    '# 2. the watcher owns the drop root and out root; nobody else (including the broker) can read drops',
    'mkdir -p ' + shq(dropRoot) + ' ' + shq(outRoot),
    'chown -R ' + watcherUser + ':' + watcherUser + ' ' + shq(dropRoot) + ' ' + shq(outRoot),
    'chmod 0700 ' + shq(dropRoot) + ' ' + shq(outRoot),
    'find ' + shq(dropRoot) + ' -type d -exec chmod 0700 {} +',
    'find ' + shq(dropRoot) + ' -type f -exec chmod 0600 {} +',
    '# 3. the wrapper is root-owned so the watcher cannot rewrite its own launch',
    'chown root ' + shq(wrapper) + ' && chmod 0755 ' + shq(wrapper),
  );
  if (platform === 'darwin') {
    rootCommands.push(
      '# 4. install and load the launchd daemon (runs as ' + watcherUser + ')',
      'install -o root -g wheel -m 0644 ' + shq(join(outDir, label + '.plist')) + ' /Library/LaunchDaemons/' + label + '.plist',
      'launchctl bootstrap system /Library/LaunchDaemons/' + label + '.plist',
    );
  } else if (platform === 'linux') {
    rootCommands.push(
      '# 4. install and start the systemd unit (runs as ' + watcherUser + ')',
      'install -o root -g root -m 0644 ' + shq(join(outDir, 'timmy-drop-watcher.service')) + ' /etc/systemd/system/timmy-drop-watcher.service',
      'systemctl daemon-reload && systemctl enable --now timmy-drop-watcher.service',
    );
  }
  files[join(outDir, 'setup-watcher-user.sh')] = ['#!/bin/sh', '# Review, then run with sudo. Generated by "timmy drop setup-isolation"; nothing here has been run.', ...rootCommands, ''].join('\n');
  notes.push(
    'The Agent Pass broker keeps running as ' + brokerUser + '; the watcher only ever sees $AGENT_PASS_<NAME> proxy tokens.',
    'Hand drops to the watcher as that user, e.g. "sudo -u ' + watcherUser + ' timmy drop <file>".',
  );
  return { watcherUser, brokerUser, platform, dropRoot, rootCommands, files, notes };
}

/**
 * The setup path. dryRun: returns the plan, writes nothing. Otherwise writes the generated wrapper / service file /
 * root script into outDir (0700 dir, 0600/0700 files). It never executes the root script, never calls sudo and never
 * creates OS users; an operator runs setup-watcher-user.sh with sudo after reviewing it.
 */
export function setupWatcherIsolation(o: WatcherIsolationOptions & { dryRun?: boolean }): WatcherIsolationPlan & { written: string[]; dryRun: boolean } {
  const plan = planWatcherIsolation(o);
  const written: string[] = [];
  if (!o.dryRun) {
    for (const [p, body] of Object.entries(plan.files)) {
      mkdirSync(dirname(p), { recursive: true, mode: 0o700 });
      const mode = p.endsWith('.sh') ? 0o700 : 0o600;
      writeFileSync(p, body, { encoding: 'utf8', mode });
      chmodSync(p, mode);
      written.push(p);
    }
  }
  return { ...plan, written, dryRun: Boolean(o.dryRun) };
}
