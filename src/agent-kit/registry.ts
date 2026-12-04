import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BaseAgentRuntime } from '../runtime/base.js';
import { assertPlanApproved } from '../runtime/approval.js';
import { spawnProcess } from '../runtime/spawn-runtime.js';
import type { ApprovedRunPlan, RunRequest, RunResult, RuntimeAvailability, RuntimeDescriptor, RuntimeEventSink } from '../runtime/types.js';
import { kitFile } from './index.js';

const profiles = [
  ['pydantic', 'Pydantic AI'],
  ['pydantic-deep', 'Pydantic Deep Agents'],
  ['langchain-deepagents', 'LangChain Deep Agents'],
  ['vercel', 'Vercel AI SDK'],
  ['openai', 'OpenAI Agents SDK'],
  ['openrouter', 'OpenRouter Agents SDK'],
  ['orcarouter', 'OrcaRouter compatible route'],
  ['pi-cloudflare', 'Pi Durable on local Cloudflare workerd'],
] as const;

type Harness = typeof profiles[number][0];
const pythonModules: Partial<Record<Harness, string>> = {
  pydantic: 'pydantic_ai',
  'pydantic-deep': 'pydantic_deep',
  'langchain-deepagents': 'deepagents',
};

class KitRuntime extends BaseAgentRuntime {
  readonly descriptor: RuntimeDescriptor;
  private readonly active = new Map<string, () => boolean>();

  constructor(private readonly harness: Harness, label: string) {
    super();
    this.descriptor = {
      id: harness === 'openrouter' ? 'openrouter-agents' : harness,
      displayName: label, transport: 'sdk', maturity: 'mvp', risk: 'workspace_mutation',
      capabilities: ['analyze'],
    };
  }

  async detect(): Promise<RuntimeAvailability> {
    try {
      if (Number(process.versions.node.split('.')[0]) < 24) throw new Error('Node 24 or newer required');
      const root = dirname(kitFile('kit.mjs'));
      const load = (file: string) => import(pathToFileURL(join(root, file)).href);
      (await load('config.mjs')).loadKitConfig();
      const { tools } = (await load('toolpack.mjs')).toolInventory() as { tools: Array<{id: string; installed: boolean}> };
      if (!tools.find(tool => tool.id === 'sherlock')?.installed) throw new Error('Timmy Sherlock catalog executable missing');
      const module = pythonModules[this.harness];
      if (module) {
        const python = process.env.TIMMY_KIT_PYTHON || resolve(root, '../../packages/python-agents/.venv/bin/python');
        const probe = spawnProcess(python, ['-I', '-c', 'import importlib.util, sys; sys.exit(importlib.util.find_spec(sys.argv[1]) is None)', module],
          { timeoutMs: 5000, maxBuffer: 4096 });
        probe.child.stdin.end();
        if ((await probe.outcome).status !== 0) throw new Error('Configured Python environment needs ' + module);
      } else {
        await load(this.harness === 'pi-cloudflare' ? 'pi-cloudflare/index.mjs' : 'sdk/index.mjs');
      }
      return { available: true, reason: 'Local fixture dependencies present. Model and provider have not been exercised by detection.' };
    } catch (error) { return { available: false, reason: (error as Error).message }; }
  }

  private args(request: RunRequest): string[] {
    const name = request.task.trim();
    if (!['rive', 'studio', 'wheel'].includes(name)) throw new Error('Choose a Timmy catalog task: rive, studio or wheel.');
    const model = request.model ?? 'fixture';
    if (!/^[A-Za-z0-9][A-Za-z0-9:._/+@-]{0,199}$/.test(model)) throw new Error('Invalid model identifier');
    if (model !== 'fixture' && this.harness === 'pi-cloudflare') throw new Error('Pi Cloudflare supports the fixture model.');
    if (model !== 'fixture' && request.maxCostUsd !== undefined) throw new Error('This model endpoint cannot enforce a dollar budget.');
    return [kitFile('kit.mjs'), 'agent', this.harness, name, model, '--json'];
  }

  override async plan(request: RunRequest) {
    const args = this.args(request);
    return { ...await super.plan(request), command: process.execPath, args };
  }

  async execute(plan: ApprovedRunPlan, sink?: RuntimeEventSink): Promise<RunResult> {
    if (plan.runtimeId !== this.descriptor.id) throw new Error('Wrong runtime for plan');
    // All kit runs persist receipts. Recompute the fixed command and approval requirement on invocation.
    assertPlanApproved({ ...plan, approvalRequired: true });
    if (this.active.has(plan.runId)) throw new Error('Run is already active');
    const args = this.args(plan.request);
    const startedAt = new Date().toISOString();
    const child = spawnProcess(process.execPath, args, {
      cwd: plan.request.cwd, detached: true, maxBuffer: 1024 * 1024,
      timeoutMs: plan.request.timeoutMs ?? 180000,
    });
    child.child.stdin.end();
    this.active.set(plan.runId, child.stop);
    try {
      await this.emit(sink, this.event(plan, 'process.started', { transport: 'sdk', model: plan.request.model ?? 'fixture', cwd: plan.request.cwd }));
      const outcome = await child.outcome;
      const result: RunResult = { runId: plan.runId, runtimeId: plan.runtimeId, startedAt,
        finishedAt: new Date().toISOString(), exitCode: outcome.status, status: 'failed' };
      if (outcome.killed || outcome.signal || outcome.timedOut) {
        result.status = outcome.timedOut ? 'failed' : 'cancelled';
        result.error = outcome.error || (outcome.timedOut ? 'Timed out' : 'Cancelled');
      } else if (outcome.error) {
        result.error = outcome.error;
      } else {
        try {
          const record = JSON.parse(outcome.stdout);
          if (typeof record.id !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(record.id))
            throw new Error('Worker returned no kit run ID');
          const path = resolve(plan.request.cwd, process.env.TIMMY_KIT_RUNS || '.timmy/private/agent-kit/runs', record.id + '.json');
          const receipt = JSON.parse(await readFile(path, 'utf8'));
          if (receipt.id !== record.id || receipt.verb !== 'agent' || receipt.case !== plan.request.task.trim() || receipt.stages?.[0]?.label !== this.harness)
            throw new Error('Unexpected worker receipt');
          result.artifacts = [path];
          await this.emit(sink, this.event(plan, 'artifact.created', { path, kitRunId: record.id }));
          if (outcome.status === 0 && receipt.ok === true && receipt.state === 'completed') result.status = 'completed';
          else result.error = receipt.stages[0]?.error || 'Kit run failed';
        } catch (error) { result.error = 'No matching worker receipt: ' + (error as Error).message; }
      }
      await this.emit(sink, this.event(plan, result.status === 'completed' ? 'run.completed' : 'run.failed', { exitCode: result.exitCode, error: result.error }));
      return result;
    } finally {
      child.stop();
      await child.outcome;
      this.active.delete(plan.runId);
    }
  }

  async cancel(runId: string): Promise<boolean> {
    return this.active.get(runId)?.() ?? false;
  }
}

export function kitRuntimes() {
  return profiles.map(([id, label]) => new KitRuntime(id, label));
}
