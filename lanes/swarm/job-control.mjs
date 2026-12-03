// Durable local cancellation state. Each run gets a fresh directory before any work starts.
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const validId = /^swarm_[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

function roomDir(root, room) {
  return join(root, '.timmy', 'swarm', 'jobs', createHash('sha256').update(room).digest('hex'));
}

export function edgeRunnable(spec) {
  return spec.topology !== 'closed' && spec.judge.tier === 'edge' && spec.members.every((m) =>
    (m.kind === 'model' && m.provider === 'openrouter') || m.kind === 'timmy');
}

export function reserveJob(root, room, edge) {
  const id = 'swarm_' + randomUUID();
  const parent = roomDir(root, room);
  mkdirSync(parent, { recursive: true, mode: 0o700 });
  const dir = join(parent, id + (edge ? '.edge' : '.local'));
  mkdirSync(dir, { mode: 0o700 });
  return { id, dir, edge };
}

export function roomJobs(root, room) {
  const parent = roomDir(root, room);
  if (!existsSync(parent)) return [];
  return readdirSync(parent, { withFileTypes: true }).flatMap((entry) => {
    const [id, mode] = entry.name.split('.');
    if (!entry.isDirectory() || !validId.test(id) || !['local', 'edge'].includes(mode)) return [];
    return [{ id, dir: join(parent, entry.name), edge: mode === 'edge' }];
  });
}

export function claimJob(job) {
  writeFileSync(join(job.dir, 'worker'), String(process.pid), { flag: 'wx', mode: 0o600 });
  process.once('exit', code => finishJob(job, code));
}

export function finishJob(job, code) {
  writeFileSync(join(job.dir, 'finished'), String(code), { mode: 0o600 });
}

export function cancelJob(job) {
  if (job.edge) throw new Error('Edge cancellation requires an explicit room-wide request');
  writeFileSync(join(job.dir, 'cancel'), '', { mode: 0o600 });
  const list = spawnSync('tmux', ['list-panes', '-a', '-F', '#{pane_id} #{@timmy_swarm_job}'], { encoding: 'utf8', timeout: 5000 });
  let panes = 0;
  for (const line of (list.stdout ?? '').trim().split('\n')) {
    const [pane, owner] = line.split(' ');
    if (owner === job.id && /^%[0-9]+$/.test(pane) &&
        spawnSync('tmux', ['kill-pane', '-t', pane], { timeout: 5000 }).status === 0) panes++;
  }
  return panes;
}

export const isCancelled = job => existsSync(join(job.dir, 'cancel'));
export const isFinished = job => existsSync(join(job.dir, 'finished'));
