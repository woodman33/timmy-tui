import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { approveRunPlan, createDefaultRuntimeRegistry, type RuntimeEvent } from '../src/runtime/index.js';

const scratch: string[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(scratch.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

it('keeps incumbent runtime IDs while registering the kit SDKs', () => {
  const registry = createDefaultRuntimeRegistry();
  for (const name of ['pydantic', 'pydantic-deep', 'langchain-deepagents', 'vercel', 'openai', 'openrouter-agents', 'orcarouter', 'pi-cloudflare'])
    expect(registry.get(name).descriptor.transport).toBe('sdk');
  expect(registry.get('pi').descriptor.transport).toBe('spawn');
});

it('rejects general commands in the fixed case runtime', async () => {
  const runtime = createDefaultRuntimeRegistry().get('pydantic');
  await expect(runtime.plan({ cwd: '.', task: 'something else' })).rejects.toThrow('catalog task');
});

it('executes in the caller project after approval and reports its persisted receipt', async () => {
  const project = await mkdtemp(join(tmpdir(), 'timmy-registry-'));
  scratch.push(project);
  const bin = join(project, 'bin');
  await mkdir(bin);
  const fixture = async (name: string, code: string) => {
    const exe = join(bin, name);
    await writeFile(exe, '#!' + process.execPath + '\n' + code, { mode: 0o700 });
    return exe;
  };
  vi.stubEnv('XDG_CONFIG_HOME', join(project, 'config'));
  await mkdir(join(project, 'tools'));
  await writeFile(join(project, 'tools/mcp-server.mjs'), `
    import { createInterface } from 'node:readline';
    for await (const line of createInterface({ input: process.stdin })) {
      const { id, method, params } = JSON.parse(line);
      if (id === undefined) continue;
      const result = method === 'initialize'
        ? { protocolVersion:params.protocolVersion, capabilities:{tools:{}}, serverInfo:{name:'fixture',version:'1'} }
        : { content:[{type:'text', text:JSON.stringify({artboards:[], problems:[]})}] };
      console.log(JSON.stringify({jsonrpc:'2.0', id, result}));
    }
  `);
  vi.stubEnv('TIMMY_SHERLOCK_BIN', await fixture('timmy-sherlock', `
    const info = process.argv[2] === 'doctor'
      ? {serverFound:true,studio:process.cwd()} : [{name:'rive_inspect'},{name:'rive_verify'}];
    console.log(JSON.stringify(info));
  `));
  vi.stubEnv('TIMMY_KIT_PYTHON', await fixture('worker', `
    let input = '';
    process.stdin.on('data', chunk => input += chunk);
    process.stdin.on('end', () => {
      const {model,catalog} = JSON.parse(input);
      console.log(JSON.stringify({harness:'pydantic',model,toolCalls:1,output:catalog.operations.join(',')}));
    });
  `));
  vi.stubEnv('TIMMY_KIT_RUNS', join(project, '.timmy/private/agent-kit/runs'));
  const runtime = createDefaultRuntimeRegistry().get('pydantic');
  const plan = await runtime.plan({ cwd: project, task: 'rive' });
  expect(plan.approvalRequired).toBe(true);
  await expect(runtime.execute(plan)).rejects.toThrow('approval');
  const events: RuntimeEvent[] = [];
  const result = await runtime.execute(approveRunPlan(plan), event => { events.push(event); });
  expect(result.status, result.error).toBe('completed');
  const record = JSON.parse(await readFile(result.artifacts![0], 'utf8'));
  expect(record).toMatchObject({ verb: 'agent', case: 'rive', state: 'completed', stages: [{ label: 'pydantic', ok: true }] });
  expect(events.map(event => event.type)).toEqual(['process.started', 'artifact.created', 'run.completed']);
});

it('stops a dispatched fixture through the runtime cancellation interface', async () => {
  const runtime = createDefaultRuntimeRegistry().get('pydantic');
  const plan = approveRunPlan(await runtime.plan({ task:'rive', cwd:tmpdir() }));
  const result = await runtime.execute(plan, async event => {
    if (event.type === 'process.started') expect(await runtime.cancel(plan.runId)).toBe(true);
  });
  expect(result.status).toBe('cancelled');
  expect(await runtime.cancel(plan.runId)).toBe(false);
});
