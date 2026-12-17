import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, chmodSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AgentPassportVault } from '../src/utils/agent-passport.js';
import { processInboxDrop, processInboxDropAsync, startDropWatcher, type DropOutcome } from '../src/drop/index.js';
import {
  checkInboxPermissions,
  DropRateLimiter,
  isChecksumCompanion,
  lockInboxPermissions,
  planWatcherIsolation,
  setupWatcherIsolation,
  verifyPayloadChecksum,
  type DropRejection,
} from '../src/drop/security.js';
import { dropMain } from '../src/drop/cli.js';

const sha = (s: string): string => createHash('sha256').update(s).digest('hex');
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
async function until(ok: () => boolean, ms = 8_000): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (ok()) return; await sleep(30); }
  throw new Error('timed out after ' + ms + ' ms');
}
function findRuns(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (n === 'runs.jsonl') out.push(p);
    }
  };
  walk(dir);
  return out;
}
const mode = (p: string): number => statSync(p).mode & 0o777;

let drop = '';
let out = '';
let store = '';
beforeEach(() => {
  drop = mkdtempSync(join(tmpdir(), 'timmy-sec-drop-'));
  out = mkdtempSync(join(tmpdir(), 'timmy-sec-out-'));
  store = mkdtempSync(join(tmpdir(), 'timmy-sec-store-'));
  process.env.TIMMY_DROP_ROOT = drop;
  process.env.TIMMY_OUT_ROOT = out;
});
afterEach(() => {
  for (const d of [drop, out, store]) rmSync(d, { recursive: true, force: true });
});

describe('hardening 1: per-agent drop rate limiting', () => {
  it('allows up to the threshold, rejects in cooldown, recovers after it, and keeps agents independent', () => {
    let now = 1_000_000;
    const rl = new DropRateLimiter({ maxDropsPerWindow: 3, windowMs: 1_000, cooldownMs: 5_000, now: () => now });
    expect([rl.check('sam'), rl.check('sam'), rl.check('sam')].every((d) => d.allowed)).toBe(true);
    const over = rl.check('sam');
    expect(over).toMatchObject({ allowed: false, reason: 'rate_limited', retryAfterMs: 5_000 });
    expect(rl.check('depth').allowed).toBe(true); // other agents unaffected
    now += 4_000;
    expect(rl.check('sam')).toMatchObject({ allowed: false, reason: 'cooldown', retryAfterMs: 1_000 });
    now += 1_001;
    expect(rl.check('sam').allowed).toBe(true);
    expect(new DropRateLimiter({ maxDropsPerWindow: 0 }).check('x').allowed).toBe(true); // 0 disables
  });

  it('silently skips excess inbox drops: no agent.start, no spawn, no events, no throw; recovers after cooldown', async () => {
    let now = 5_000_000;
    const limiter = new DropRateLimiter({ maxDropsPerWindow: 2, windowMs: 10_000, cooldownMs: 30_000, now: () => now });
    const events: string[] = [];
    const rejections: DropRejection[] = [];
    let spawns = 0;
    mkdirSync(join(drop, 'inbox-sam'), { recursive: true });
    const opts = {
      receiptDir: store, env: { PATH: '/usr/bin' }, vault: new AgentPassportVault(), rateLimit: limiter,
      onEvent: (ev: { kind: string }) => events.push(ev.kind),
      onRejection: (r: DropRejection) => rejections.push(r),
      spawnAgent: () => { spawns++; return { ok: true }; },
    };
    const drops: string[] = [];
    for (let i = 0; i < 4; i++) {
      const f = join(drop, 'inbox-sam', 'task-' + i + '.txt');
      writeFileSync(f, 'task ' + i + '\n');
      drops.push(f);
    }
    const r1 = await processInboxDropAsync(drops[0], 'sam', drop, opts);
    const r2 = await processInboxDropAsync(drops[1], 'sam', drop, opts);
    expect([r1.status, r2.status]).toEqual(['spawned', 'spawned']);
    const before = events.length;
    const r3 = await processInboxDropAsync(drops[2], 'sam', drop, opts);
    expect(r3.status).toBe('rate_limited');
    expect(r3.receipts).toEqual({ intake: '', result: '' });
    expect(events.length).toBe(before); // silent: nothing on the bus / master log
    expect(spawns).toBe(2);
    expect(existsSync(join(out, 'inbox-sam', 'task-2.txt.board.json'))).toBe(false);
    // the sync CLI path honours the same limiter
    expect(processInboxDrop(drops[3], 'sam', drop, opts).status).toBe('rate_limited');
    expect(rejections.map((r) => r.kind)).toEqual(['rate_limited', 'rate_limited']);
    now += 30_001;
    const r4 = await processInboxDropAsync(drops[2], 'sam', drop, opts);
    expect(r4.status).toBe('spawned');
    expect(spawns).toBe(3);
  });
});

describe('hardening 2: payload SHA-256 verification before spawn', () => {
  const setup = (body: string): string => {
    mkdirSync(join(drop, 'inbox-sam'), { recursive: true });
    const f = join(drop, 'inbox-sam', 'job.txt');
    writeFileSync(f, body);
    return f;
  };
  const run = async (file: string, extra: Record<string, unknown> = {}, mutateAtIntake?: () => void) => {
    const events: Array<{ kind: string; payload: Record<string, unknown> }> = [];
    const rejections: DropRejection[] = [];
    let spawned = 0;
    const result = await processInboxDropAsync(file, 'sam', drop, {
      receiptDir: store, env: { PATH: '/usr/bin' }, vault: new AgentPassportVault(), rateLimit: false,
      onEvent: (ev) => { events.push({ kind: ev.kind, payload: ev.payload }); if (ev.kind === 'drop.intake') mutateAtIntake?.(); },
      onRejection: (r) => rejections.push(r),
      spawnAgent: () => { spawned++; return { ok: true }; },
      ...extra,
    });
    return { result, events, rejections, spawned };
  };

  it('spawns when the <file>.sha256 sidecar matches', async () => {
    const f = setup('render the depth map\n');
    writeFileSync(f + '.sha256', sha('render the depth map\n') + '  job.txt\n');
    const { result, spawned, events } = await run(f);
    expect(result.status).toBe('spawned');
    expect(spawned).toBe(1);
    expect(events.map((e) => e.kind)).toContain('agent.start');
  });

  it('refuses to spawn on sidecar mismatch and logs the rejection (receipt + drop.rejected event + hook)', async () => {
    const f = setup('real payload\n');
    writeFileSync(f + '.sha256', sha('what the sender meant to send\n') + '\n');
    const { result, spawned, events, rejections } = await run(f);
    expect(result.status).toBe('checksum_mismatch');
    expect(spawned).toBe(0);
    const kinds = events.map((e) => e.kind);
    expect(kinds).not.toContain('agent.start');
    expect(kinds).toContain('drop.rejected');
    const rej = events.find((e) => e.kind === 'drop.rejected')!.payload;
    expect(rej).toMatchObject({ agentId: 'sam', status: 'checksum_mismatch', source: 'sidecar', expectedSha: sha('what the sender meant to send\n'), actualSha: sha('real payload\n') });
    expect(rejections).toHaveLength(1);
    expect(rejections[0].reason).toMatch(/does not match its sidecar checksum/);
    const lines = findRuns(store).flatMap((p) => readFileSync(p, 'utf8').trim().split('\n')).map((l) => JSON.parse(l));
    const rec = lines.find((l) => String(l.subject ?? '').startsWith('drop.rejected'));
    expect(rec).toMatchObject({ status: 'failed', error_class: 'checksum_mismatch', agent_id: 'sam' });
    expect(result.receipts.result).toBe(rec.hash);
  });

  it('checks SHA256SUMS manifests and explicit expected checksums', async () => {
    const f = setup('manifest payload\n');
    writeFileSync(join(drop, 'inbox-sam', 'SHA256SUMS'), sha('tampered\n') + '  job.txt\n');
    expect((await run(f)).result.status).toBe('checksum_mismatch');
    rmSync(join(drop, 'inbox-sam', 'SHA256SUMS'));
    expect((await run(f, { checksum: { expected: { 'job.txt': sha('manifest payload\n') } } })).result.status).toBe('spawned');
    expect((await run(f, { checksum: { expected: { 'job.txt': sha('nope') } } })).result.status).toBe('checksum_mismatch');
    expect((await run(f, { checksum: { requireExpected: true } })).result.status).toBe('checksum_mismatch');
  });

  it('catches tampering between intake and spawn (TOCTOU re-hash)', async () => {
    const f = setup('original\n');
    const { result, spawned, rejections } = await run(f, {}, () => writeFileSync(f, 'swapped after intake\n'));
    expect(result.status).toBe('checksum_mismatch');
    expect(spawned).toBe(0);
    expect(rejections[0].reason).toBe('payload changed between intake and spawn');
    expect(verifyPayloadChecksum(f, sha('original\n')).ok).toBe(false);
    expect(verifyPayloadChecksum(f, sha('swapped after intake\n')).ok).toBe(true);
  });

  it('the watcher treats sidecars as companions, not drops', async () => {
    expect(isChecksumCompanion('job.txt.sha256')).toBe(true);
    expect(isChecksumCompanion('SHA256SUMS')).toBe(true);
    expect(isChecksumCompanion('job.txt')).toBe(false);
    mkdirSync(join(drop, 'inbox-depth'), { recursive: true });
    const outcomes: DropOutcome[] = [];
    const w = startDropWatcher((o) => outcomes.push(o), drop, { settleMs: 60, receiptDir: store, env: { PATH: '/usr/bin' }, vault: new AgentPassportVault() });
    try {
      await sleep(100);
      const f = join(drop, 'inbox-depth', 'scan.txt');
      writeFileSync(f + '.sha256', sha('scan me\n') + '\n');
      writeFileSync(f, 'scan me\n');
      await until(() => outcomes.length >= 1);
      await sleep(300);
    } finally { w.stop(); }
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0].ok && outcomes[0].result.status).toBe('spawned');
  });
});

describe('hardening 3: low-privilege watcher user + locked inbox permissions', () => {
  it('detects loose inbox permissions, previews in dry-run, then locks to 0700/0600', () => {
    const inbox = join(drop, 'inbox-sam');
    mkdirSync(inbox, { recursive: true });
    writeFileSync(join(inbox, 'a.txt'), 'x');
    chmodSync(drop, 0o755); chmodSync(inbox, 0o755); chmodSync(join(inbox, 'a.txt'), 0o644);
    const loose = checkInboxPermissions(drop);
    expect(loose.ok).toBe(false);
    expect(loose.issues.map((i) => i.path)).toEqual(expect.arrayContaining([drop, inbox]));
    const preview = lockInboxPermissions(drop, { dryRun: true });
    expect(preview.changed).toEqual(expect.arrayContaining([drop, inbox, join(inbox, 'a.txt')]));
    expect(mode(inbox)).toBe(0o755); // dry run changed nothing
    lockInboxPermissions(drop);
    expect(mode(drop)).toBe(0o700);
    expect(mode(inbox)).toBe(0o700);
    expect(mode(join(inbox, 'a.txt'))).toBe(0o600);
    expect(checkInboxPermissions(drop).ok).toBe(true);
    // owned by someone other than the expected watcher uid -> flagged
    const other = checkInboxPermissions(drop, { expectedUid: (process.getuid?.() ?? 0) + 1 });
    expect(other.ok).toBe(false);
    expect(other.issues[0].problem).toMatch(/owned by uid/);
  });

  it('the watcher locks new inbox folders when lockInboxes is on', async () => {
    const w = startDropWatcher(() => {}, drop, { settleMs: 50, lockInboxes: true, receiptDir: store, rateLimit: false });
    try {
      expect(mode(drop)).toBe(0o700);
      mkdirSync(join(drop, 'inbox-late'), { mode: 0o755 });
      chmodSync(join(drop, 'inbox-late'), 0o755);
      writeFileSync(join(drop, 'inbox-late', 'wake.txt'), 'x');
      await until(() => mode(join(drop, 'inbox-late')) === 0o700);
    } finally { w.stop(); }
  });

  it('plans a dedicated watcher user separate from the broker (launchd + systemd), refusing unsafe configs', () => {
    const mac = planWatcherIsolation({ dropRoot: drop, platform: 'darwin', outDir: join(store, 'iso'), nodeBin: '/usr/local/bin/node', timmyEntry: '/opt/timmy/dist/timmy.js' });
    expect(mac.watcherUser).toBe('timmy-watcher');
    expect(mac.brokerUser).toBe('timmy-broker');
    const plist = Object.entries(mac.files).find(([p]) => p.endsWith('.plist'))![1];
    expect(plist).toContain('<key>UserName</key><string>timmy-watcher</string>');
    expect(mac.rootCommands.join('\n')).toContain(`dscl . -create /Users/${mac.watcherUser} UserShell /usr/bin/false`);
    expect(mac.rootCommands.join('\n')).toContain('chmod 0700');
    const wrapper = Object.entries(mac.files).find(([p]) => p.endsWith('run-drop-watcher.sh'))![1];
    expect(wrapper).toContain('refusing to run the drop watcher as root');
    expect(wrapper).toContain('drop watch --lock-inbox');
    const linux = planWatcherIsolation({ dropRoot: drop, platform: 'linux', outDir: join(store, 'iso') });
    const unit = Object.entries(linux.files).find(([p]) => p.endsWith('.service'))![1];
    expect(unit).toContain('User=timmy-watcher');
    expect(unit).toContain('NoNewPrivileges=true');
    expect(linux.rootCommands.join('\n')).toContain('useradd --system');
    expect(() => planWatcherIsolation({ dropRoot: drop, watcherUser: 'agentpass', brokerUser: 'agentpass' })).toThrow(/different OS user/);
    expect(() => planWatcherIsolation({ dropRoot: drop, watcherUser: 'root' })).toThrow(/dedicated service account/);
    expect(() => planWatcherIsolation({ dropRoot: drop, watcherUser: 'bad user;rm' })).toThrow(/invalid watcher user/);
  });

  it('setupWatcherIsolation: dry-run writes nothing; real run writes owner-only files and never runs root steps', () => {
    const iso = join(store, 'iso');
    const dry = setupWatcherIsolation({ dropRoot: drop, platform: 'darwin', outDir: iso, dryRun: true });
    expect(dry.written).toEqual([]);
    expect(existsSync(iso)).toBe(false);
    const real = setupWatcherIsolation({ dropRoot: drop, platform: 'darwin', outDir: iso });
    expect(real.written.length).toBe(3);
    expect(mode(join(iso, 'setup-watcher-user.sh'))).toBe(0o700);
    expect(mode(join(iso, 'dev.timmy.drop-watcher.plist'))).toBe(0o600);
    expect(readFileSync(join(iso, 'setup-watcher-user.sh'), 'utf8')).toMatch(/Review, then run with sudo/);
  });

  it('timmy drop setup-isolation --dry-run --json previews without touching disk', async () => {
    chmodSync(drop, 0o755);
    const lines: string[] = [];
    const code = await dropMain(['setup-isolation', '--dry-run', '--json', '--platform', 'darwin', '--out-dir', join(store, 'cli-iso')], { out: (l) => lines.push(l), err: (l) => lines.push(l), cwd: store });
    expect(code).toBe(0);
    const j = JSON.parse(lines.join('\n'));
    expect(j).toMatchObject({ dry_run: true, watcher_user: 'timmy-watcher', broker_user: 'timmy-broker', written: [] });
    expect(j.inbox_locked).toContain(drop);
    expect(mode(drop)).toBe(0o755);
    expect(existsSync(join(store, 'cli-iso'))).toBe(false);
    const bad = await dropMain(['setup-isolation', '--dry-run', '--user', 'same', '--broker-user', 'same'], { out: () => {}, err: (l) => lines.push(l), cwd: store });
    expect(bad).toBe(2);
  });
});
