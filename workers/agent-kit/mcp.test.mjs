import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, writeFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

test(
  'packaged kit entry point initializes over stdio and validates tool arguments',
  { timeout: 10000 },
  async () => {
    const client = new Client({ name: 'agent-kit-test', version: '1.0.0' });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [fileURLToPath(new URL('bin.mjs', import.meta.url)), 'mcp'],
      stderr: 'ignore',
    });
    try {
      await client.connect(transport, { timeout: 5000 });
      const listed = await client.listTools();
      assert.equal(listed.tools.length, 5);
      const invalid = await client.callTool({
        name: 'timmy_kit_read',
        arguments: { operation: 'rive_verify' },
      });
      assert.equal(invalid.isError, true);
      const inventory = await client.callTool({
        name: 'timmy_kit_list',
        arguments: {},
      });
      assert.equal(JSON.parse(inventory.content[0].text).contracts.length, 10);
    } finally {
      await client.close();
    }
  },
);

test('stdio job handles track saved status, accept owner cancellation, and close with their server', { timeout: 20000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'timmy-kit-mcp-'));
  const runs = join(dir, 'runs');
  const fixture = join(dir, 'sherlock');
  const clients = [];
  async function connect() {
    const client = new Client({ name: 'job-test', version: '1' });
    clients.push(client);
    await client.connect(new StdioClientTransport({
      command: process.execPath, args: [fileURLToPath(new URL('bin.mjs', import.meta.url)), 'mcp'],
      stderr: 'ignore', env: { HOME: dir, PATH: process.env.PATH, TIMMY_KIT_RUNS: runs, TIMMY_SHERLOCK_BIN: fixture },
    }));
    return client;
  }
  const call = (client, name, args, opts) => client.callTool({ name: 'timmy_kit_' + name, arguments: args }, undefined, opts);
  const result = response => {
    assert.notEqual(response.isError, true, response.content[0].text);
    return JSON.parse(response.content[0].text);
  };
  async function eventually(read, matches) {
    const until = Date.now() + 3000;
    while (true) {
      const value = await read();
      if (matches(value)) return value;
      assert.ok(Date.now() < until, 'Timed out waiting for persisted job state: ' + JSON.stringify(value));
      await delay(25);
    }
  }
  try {
    await writeFile(fixture, '#!' + process.execPath + '\nsetTimeout(() => {}, 12000);\n', { mode: 0o700 });
    const owner = await connect();
    const other = await connect();
    const start = async () => result(await call(owner, 'run', { action: 'team', delivery: 'job' }));
    const status = async id => JSON.parse((await call(other, 'status', { id })).content[0].text);
    const first = await start();
    assert.match(first.id, /^[a-f0-9-]{36}$/);
    assert.equal(first.current, 'team');
    assert.equal((await status(first.id)).state, 'running');
    assert.equal((await call(owner, 'run', {action:'team'})).isError, true);
    assert.equal((await call(other, 'run', {action:'cancel',id:first.id})).isError, true);
    assert.equal(result(await call(owner, 'run', {action:'cancel',id:first.id})).state, 'cancelling');
    await eventually(() => status(first.id), r => r.state === 'cancelled');
    assert.equal((await call(owner, 'run', {action:'cancel',id:first.id})).isError, true);

    // A synchronous tools/call follows the MCP request's abort signal.
    const controller = new AbortController();
    const syncCall = call(owner, 'run', {action:'team'}, {signal:controller.signal});
    const rejected = assert.rejects(syncCall);
    const records = await eventually(() => readdir(runs), files => files.filter(f => f.endsWith('.json')).length === 2);
    const syncId = records.find(f => f.endsWith('.json') && f !== first.id + '.json').slice(0, -5);
    controller.abort();
    await rejected;
    await eventually(() => status(syncId), r => r.state === 'cancelled');

    const second = await start();
    await owner.close();
    await eventually(() => status(second.id), r => r.state === 'cancelled');
  } finally {
    await Promise.allSettled(clients.map(c => c.close()));
    await rm(dir, { recursive:true, force:true });
  }
});
