import { kitRuntimes } from '../agent-kit/registry.js';
import { CallbackAgentRuntime } from './callback-runtime.js';
import { AgentRuntimeRegistry } from './registry.js';
import { SpawnAgentRuntime } from './spawn-runtime.js';
import type { RunRequest, RuntimeDescriptor } from './types.js';

const spawned = (
  descriptor: Omit<RuntimeDescriptor, 'transport'> & { command: string },
  buildArgs: (request: RunRequest) => string[],
) => new SpawnAgentRuntime({ descriptor: { ...descriptor, transport: 'spawn' }, buildArgs });

const taskFlag = (flag: string, extras: string[] = []) => (request: RunRequest) => [...extras, flag, request.task];

export function createDefaultRuntimeRegistry(): AgentRuntimeRegistry {
  const registry = new AgentRuntimeRegistry();

  registry.register(spawned({
    id: 'pi', displayName: 'Pi Coding Agent', command: 'pi', maturity: 'mvp', risk: 'workspace_mutation',
    capabilities: ['analyze', 'edit', 'shell', 'streaming'],
  }, taskFlag('-p')));

  registry.register(spawned({
    id: 'openhands', displayName: 'OpenHands', command: 'openhands', maturity: 'mvp', risk: 'workspace_mutation',
    capabilities: ['analyze', 'edit', 'shell', 'browser', 'sandbox', 'streaming'],
  }, taskFlag('--task', ['--mode', 'headless'])));

  registry.register(spawned({
    id: 'kimi-code', displayName: 'Kimi Code', command: 'kimi', maturity: 'profile', risk: 'workspace_mutation',
    capabilities: ['analyze', 'edit', 'shell', 'streaming'],
  }, taskFlag('-p')));

  registry.register(spawned({
    id: 'opencode', displayName: 'OpenCode', command: 'opencode', maturity: 'profile', risk: 'workspace_mutation',
    capabilities: ['analyze', 'edit', 'shell', 'mcp', 'streaming'],
  }, request => ['run', request.task]));

  for (const runtime of kitRuntimes()) registry.register(runtime);

  const planned: Array<[string, string, string, RuntimeDescriptor['transport']]> = [
    ['hermes-agent', 'Hermes Agent', 'hermes', 'remote'],
    ['qwen-code', 'Qwen Code', 'qwen', 'spawn'],
    ['kilo-code', 'Kilo Code', 'kilo', 'spawn'],
    ['cline', 'Cline', 'cline', 'sdk'],
    ['cursor-local', 'Cursor Local', 'cursor-agent', 'spawn'],
    ['cursor-cloud', 'Cursor Cloud', 'cursor-cloud', 'remote'],
    ['kimiclaw', 'KimiClaw', 'kimiclaw', 'remote'],
    ['genspark-claw', 'Genspark Claw', 'genspark-claw', 'remote'],
    ['crush', 'Crush CLI', 'crush', 'spawn'],
    ['devin', 'Devin Agents', 'devin', 'remote'],
  ];

  for (const [id, displayName, command, transport] of planned) {
    if (transport === 'spawn') {
      registry.register(spawned({ id, displayName, command, maturity: 'planned', risk: 'workspace_mutation', capabilities: ['analyze', 'edit', 'shell'] }, taskFlag('-p')));
    } else {
      registry.register(new CallbackAgentRuntime({
        descriptor: { id, displayName, transport, maturity: 'planned', risk: 'workspace_mutation', capabilities: ['analyze', 'edit', 'streaming'] },
        detect: async () => ({ available: false, reason: 'Adapter profile exists; transport binding is not configured' }),
        execute: async () => ({ status: 'failed', error: 'Runtime transport is not configured' }),
      }));
    }
  }

  return registry;
}
