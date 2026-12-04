import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { clientCommand, launchHand } from './clients.mjs';

test('client profiles are private, reusable, and preserve local edits', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'kit-clients-'));
  try {
    const { profiles } = await clientCommand(['clients', dir]);
    assert.equal(profiles.length, 7);
    const byId = (id) => profiles.find((row) => row.id === id);
    assert.equal(byId('jcode').launcher, undefined);
    assert.equal(byId('minds').interface, 'local context handoff');
    for (const row of profiles)
      assert.equal((await stat(row.profile)).mode & 0o077, 0);
    const opencode = JSON.parse(await readFile(byId('opencode').profile));
    assert.deepEqual(opencode.mcp.timmykit.command.slice(-1), ['mcp']);
    assert.deepEqual(
      (await clientCommand(['clients', dir])).profiles,
      profiles,
    );
    await writeFile(byId('qwen').profile, 'owned by the operator');
    await assert.rejects(
      clientCommand(['clients', dir]),
      /Existing file differs/,
    );
    assert.equal(
      await readFile(byId('qwen').profile, 'utf8'),
      'owned by the operator',
    );
    const extension = await import('file://' + byId('pi').profile);
    const tools = new Map();
    extension.default({
      registerTool: (value) => {
        tools.set(value.name, value);
      },
    });
    const tool = tools.get('read_case_catalog');
    assert(tools.has('run_case_tools'));
    assert.equal(tool.name, 'read_case_catalog');
    await assert.rejects(tool.execute('fixture', { case: 'other' }), /Unknown/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('host routes reject arbitrary commands and targets before dispatch', async () => {
  await assert.rejects(
    clientCommand(['host', 'cloudroom', 'a; bad']),
    /Use host/,
  );
  await assert.rejects(clientCommand(['host', 't3', 'shell']), /Choose/);
  await assert.rejects(
    clientCommand(['host', 'herdr', 'sample', 'shell']),
    /Choose/,
  );
  await assert.rejects(
    clientCommand(['host', 'cloudroom', 'sample', 'rive', 'shell']),
    /Unknown/,
  );
  await assert.rejects(
    clientCommand([
      'host',
      'cloudroom-machine',
      'sample',
      'rive',
      'inspect',
      '--cwd',
      'relative',
    ]),
    /absolute/,
  );
  await assert.rejects(
    clientCommand([
      'host',
      'cloudroom-machine',
      'sample',
      'rive',
      'inspect',
      '--command',
      'pwd',
    ]),
    /Unexpected/,
  );
  await assert.rejects(
    clientCommand(['host', 't3', 'rive', 'shell']),
    /Unknown/,
  );
  await assert.rejects(
    clientCommand(['host', 't3-local', 'rive', 'shell']),
    /Unknown/,
  );
  await assert.rejects(
    clientCommand(['host', 'cloudroom-local', 'rive', 'inspect', 'extra']),
    /Use host/,
  );
});

test('isolated host publishes its running receipt before reporting progress and finalizes cancellation', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'kit-host-receipt-'));
  const previous = process.env.TIMMY_KIT_RUNS;
  const controller = new AbortController();
  try {
    process.env.TIMMY_KIT_RUNS = directory;
    const result = await clientCommand(
      ['host', 't3-local', 'rive', 'inspect'],
      {
        signal: controller.signal,
        progress: ({ id, stage }) => {
          const running = JSON.parse(
            readFileSync(join(directory, id + '.json'), 'utf8'),
          );
          assert.equal(stage, 'host');
          assert.equal(running.state, 'running');
          assert.equal(running.pid, process.pid);
          controller.abort();
        },
      },
    );
    assert.equal(result.state, 'cancelled');
    assert.deepEqual(JSON.parse(await readFile(result.receipt)), result);
  } finally {
    if (previous === undefined) delete process.env.TIMMY_KIT_RUNS;
    else process.env.TIMMY_KIT_RUNS = previous;
    await rm(directory, { recursive: true, force: true });
  }
});

test('hand preserves cwd, literal argv, client exit code and explicit Minds recipient', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'kit-hand-'));
  const previousPath = process.env.PATH;
  const resultFile = join(dir, 'observed.json');
  try {
    process.env.PATH = dir + ':' + previousPath;
    await writeFile(
      join(dir, 'hermes'),
      '#!/usr/bin/env node\nconst fs=require("node:fs");fs.writeFileSync(' +
        JSON.stringify(resultFile) +
        ',JSON.stringify({args:process.argv.slice(2),cwd:process.cwd(),home:process.env.HERMES_HOME}));process.exit(7);\n',
      { mode: 0o700 },
    );
    const args = ['chat', 'literal; argument', '$PLACEHOLDER'];
    assert.equal(
      await launchHand(['hermes', ...args], { privateFolder: dir }),
      7,
    );
    const observed = JSON.parse(await readFile(resultFile));
    assert.deepEqual(observed.args, args);
    assert.equal(observed.cwd, process.cwd());
    assert.equal(observed.home, join(dir, 'v2', 'hermes'));
    await writeFile(
      join(dir, 'minds'),
      '#!/usr/bin/env node\nconst fs=require("node:fs");fs.writeFileSync(' +
        JSON.stringify(resultFile) +
        ',JSON.stringify({args:process.argv.slice(2),body:JSON.parse(fs.readFileSync(0,"utf8"))}));\n',
      { mode: 0o700 },
    );
    assert.equal(
      await launchHand(['minds', 'send', 'test-alias', 'inspect', 'rive'], {
        privateFolder: dir,
      }),
      0,
    );
    const delivered = JSON.parse(await readFile(resultFile));
    assert.deepEqual(delivered.args, ['send', 'test-alias', '-']);
    assert.deepEqual(delivered.body.tools, ['rive_inspect', 'rive_verify']);
    await assert.rejects(launchHand(['jcode']), /cockpit/);
  } finally {
    process.env.PATH = previousPath;
    await rm(dir, { recursive: true, force: true });
  }
});
