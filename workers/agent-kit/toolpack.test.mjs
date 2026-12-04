import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { inspectCase, runPack, toolInventory } from './toolpack.mjs';

async function fixture(t, {waiting = false, unexpected = false} = {}) {
  const root = await mkdtemp(join(tmpdir(), 'timmy-kit-test-'));
  const bin = join(root, 'timmy-sherlock');
  const runId = '20260102T030405Z-123456789a';
  const folder = join(root, 'runs', runId);
  const pack = join(folder, 'pack');
  const definitions = [{name: unexpected ? 'unexpected' : 'wheel_status', description: 'Read wheel status', inputSchema: {type: 'object'}, privateField: 'private'}];
  const missing = join(root, 'absent');
  const settings = { TIMMY_SHERLOCK_BIN: bin, TIMMY_OAPI_REPO: missing, TIMMY_MCPC_BIN: missing };
  const before = {};
  for (const [key,value] of Object.entries(settings)) {
    before[key] = process.env[key];
    process.env[key] = value;
  }
  t.after(async () => {
    for (const [key,value] of Object.entries(before)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(root, {recursive: true, force: true});
  });
  await mkdir(pack, {recursive: true});
  await writeFile(join(pack, 'contract.json'), JSON.stringify({name:'wheel', tools:definitions}));
  const script = `#!/usr/bin/env node
const {writeFileSync} = require('node:fs');
const [verb, value] = process.argv.slice(2);
const runId = ${JSON.stringify(runId)};
const marker = ${JSON.stringify(join(root, 'started'))};
switch (verb) {
  case 'inspect': console.log(JSON.stringify(${JSON.stringify(definitions)})); break;
  case 'start': writeFileSync(marker, value); console.log(JSON.stringify({runId})); break;
  case 'status': console.log(JSON.stringify({runId, case:'wheel', status:${JSON.stringify(waiting ? 'running' : 'passed')}, stages:[]})); break;
  case 'cancel': writeFileSync(${JSON.stringify(join(root, 'cancelled'))}, value); console.log('{}'); break;
  default: process.exit(1);
}`;
  await writeFile(bin, script, {mode:0o700});
  return {root, runId};
}

test('fixed case inspection requires exact advertised operations and omits unrelated metadata', async t => {
  await fixture(t);
  assert.deepEqual(await inspectCase('wheel'), {case:'wheel', tools:[{name:'wheel_status', description:'Read wheel status', inputSchema:{type:'object'}}]});
  for (const name of ['__proto__', 'unregistered', 'constructor']) {
    await assert.rejects(inspectCase(name), /Expected one of/);
    await assert.rejects(runPack(name), /Expected one of/);
  }
  assert.ok(toolInventory().tools.some(t => t.id === 'sherlock' && t.installed));
});

test('a change in the generated pack and a change in the live catalog are both detected', async t => {
  await fixture(t, {unexpected:true});
  await assert.rejects(inspectCase('wheel'), /Operation names differ/);
  await assert.rejects(runPack('wheel'), /Operation names differ/);
});

test('missing clients are reported individually and keep the full run partial', async t => {
  await fixture(t);
  const {status,sherlock,operations} = await runPack('wheel');
  assert.equal(sherlock.status, 'passed');
  assert.equal(status, 'partial');
  assert.equal(operations.find(c => c.id === 'oapi').status, 'needs_setup');
  assert.equal(operations.find(c => c.id === 'mcpc').status, 'needs_setup');
});

test('an abort cancels the specific already-started native Sherlock job', async t => {
  const {root,runId} = await fixture(t, {waiting:true});
  const ctrl = new AbortController();
  const run = runPack('wheel', {signal:ctrl.signal});
  const clock = AbortSignal.timeout(5000);
  while (!existsSync(join(root, 'started'))) await sleep(5, undefined, {signal:clock});
  ctrl.abort();
  await assert.rejects(run, {name:'AbortError'});
  assert.equal(await readFile(join(root, 'cancelled'), 'utf8'), runId);
});
