import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { mkdir, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { Miniflare, Log, LogLevel, convertV4MiniflareOptions } from 'miniflare';

const root = dirname(fileURLToPath(import.meta.url));
let bundle;
function workerScript() {
  bundle ??= build({
    entryPoints: [join(root, 'worker.mjs')],
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    conditions: ['workerd', 'worker', 'browser'],
    mainFields: ['module', 'main'],
    target: 'es2022',
    external: ['cloudflare:*', 'node:*'],
    write: false,
    logLevel: 'silent',
  })
    .then((r) => r.outputFiles[0].text)
    .catch((e) => {
      bundle = undefined;
      throw e;
    });
  return bundle;
}
function folderFor(id, stateDir) {
  if (!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/.test(id))
    throw new Error('Invalid Pi run ID');
  return resolve(stateDir || '.timmy/private/agent-kit/pi-cloudflare', id);
}
async function withObject(folder, operation) {
  // One workerd owns a run's storage. SQLite releases its process lock after a crash.
  const owner = new DatabaseSync(join(folder, 'owner.sqlite'));
  let runtime;
  try {
    owner.exec('BEGIN IMMEDIATE');
    const config = convertV4MiniflareOptions({
      cf: false,
      host: '127.0.0.1',
      port: 0,
      log: new Log(LogLevel.ERROR),
      name: 'timmy-local-pi',
      compatibilityDate: '2026-11-01',
      compatibilityFlags: ['nodejs_compat'],
      modules: true,
      script: await workerScript(),
      durableObjects: {
        SESSION: { className: 'CatalogSession', useSQLite: true },
      },
      outboundService: () => new Response('Offline fixture', { status: 403 }),
    });
    runtime = new Miniflare({
      ...config,
      enableDevRegistry: false,
      resourcePersistencePath: folder,
      isolatedResourcePersistencePath: folder,
    });
    const namespace = await runtime.getDurableObjectNamespace('SESSION');
    return await operation(namespace.get(namespace.idFromName('catalog')));
  } finally {
    try {
      if (runtime) await runtime.dispose();
    } finally {
      owner.close();
    }
  }
}
async function request(stub, path, init) {
  const res = await stub.fetch('https://catalog.invalid/' + path, init);
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}
export async function runPi(job, { signal, stateDir, onRunId } = {}) {
  signal?.throwIfAborted();
  if (job.model !== 'fixture')
    throw new Error('Pi Cloudflare uses the local fixture model.');
  const runId = randomUUID();
  const folder = folderFor(runId, stateDir);
  await mkdir(folder, { mode: 0o700, recursive: true });
  return withObject(folder, async (stub) => {
    onRunId?.(runId);
    signal?.throwIfAborted();
    await request(stub, 'submit', {
      method: 'POST',
      body: JSON.stringify(job),
    });
    let stopping;
    const cancel = () => {
      stopping ??= request(stub, 'cancel', { method: 'POST' }).catch(() => {});
    };
    signal?.addEventListener('abort', cancel, { once: true });
    if (signal?.aborted) cancel();
    try {
      const result = await request(stub, 'result');
      signal?.throwIfAborted();
      return { ...result, runId };
    } finally {
      signal?.removeEventListener('abort', cancel);
      if (stopping) await stopping;
    }
  });
}
export async function readPi(runId, { stateDir } = {}) {
  const folder = folderFor(runId, stateDir);
  if (!(await stat(folder)).isDirectory())
    throw new Error('Pi run directory missing.');
  const result = await withObject(folder, (stub) => request(stub, 'result'));
  return { ...result, runId };
}
