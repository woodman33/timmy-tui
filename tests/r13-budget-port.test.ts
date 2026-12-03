import { afterEach, describe, expect, it, vi } from 'vitest';
import { tool } from '@openrouter/sdk/lib/tool.js';
import { z } from 'zod/v4';
import { Agent } from '../src/agent/core.js';
import { parseSpendLimit } from '../src/agent/openrouter-budget.js';

afterEach(() => vi.unstubAllGlobals());
type Reply = () => Response;
function setup(maxCost: number | undefined, ...replies: Reply[]) {
  const sent: string[] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(input, init);
    sent.push((await req.json()).model);
    const reply = replies.shift();
    if (!reply) throw new Error('Unexpected request in offline test');
    return reply();
  });
  const agent = new Agent({ model: 'fixture/model', apiKey: 'fixture', maxCost: maxCost!,
    maxSteps: 4, instructions: '' }, { multiplexer: 'none' });
  agent.clearHistory();
  const execute = vi.fn(() => 'done');
  agent.setTools([tool({ name: 'mark', inputSchema: z.object({}), execute })]);
  const bills: {cost: number; complete?: boolean}[] = [];
  agent.on('cost:update', (cost, _total, info) => bills.push({cost, complete:info?.complete}));
  return { agent, sent, execute, bills };
}

type Wire = 'json' | 'sse';
function ok(cost: number | null, calls = false, wire: Wire = 'sse', extraUsage = {}): Reply {
  const usage = { input_tokens: 1, output_tokens: 1, total_tokens: 2,
    input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 }, cost, ...extraUsage };
  const output = calls ? [{ type: 'function_call', call_id: 'id', name: 'mark', arguments: '{}' }] :
    [{ type: 'message', id: 'msg', role: 'assistant', status: 'completed',
      content: [{ type: 'output_text', text: 'complete', annotations: [] }] }];
  const payload = { id: 'response', object: 'response', model: 'fixture', status: 'completed',
    created_at: 1, completed_at: 2, error: null, incomplete_details: null, frequency_penalty: null,
    presence_penalty: null, instructions: null, metadata: null, parallel_tool_calls: false,
    temperature: 0, top_p: null, tool_choice: 'auto', tools: [], output, usage };
  if (wire === 'json') return () => Response.json(payload);
  return () => new Response('data: ' + JSON.stringify({ type: 'response.completed', sequence_number: 1, response: payload }) +
    '\n\ndata: [DONE]\n\n', {headers: {'Content-Type':'text/event-stream'}});
}

function failure(cost?: number): Reply {
  return () => Response.json({ error: { code: 503, message: 'fixture failure' },
    ...(cost === undefined ? {} : { usage: { cost } }) }, {status: 503});
}

describe('spending through R13 and its lean OpenRouter client', () => {
  it('keeps zero through the CLI parser and skips send and health traffic', async () => {
    expect(parseSpendLimit('0')).toBe(0);
    expect(parseSpendLimit(undefined)).toBe(1);
    for (const value of ['abc', '-1', '', '0.2garbage']) expect(() => parseSpendLimit(value)).toThrow();
    const { agent, sent } = setup(0);
    expect((await agent.testModelHealth('fixture/model')).ok).toBe(false);
    await expect(agent.send('hi')).rejects.toThrow(/spending limit/);
    expect(sent).toEqual([]);
  });
  it('preserves session policy errors when the selected cloud route is blocked', async () => {
    const {agent, sent} = setup(0);
    agent.setRoutePolicy(() => ({localOnly:true,freeOnly:false}));
    await expect(agent.send('hi')).rejects.toThrow(/local/i);
    expect(sent).toEqual([]);
  });
  it.each(['json','sse'] as const)('checks the entire BYOK price before tool execution over %s', async wire => {
    const { agent, execute, sent, bills } = setup(.4, ok(.1, true, wire,
      {is_byok:true, cost_details:{upstream_inference_cost:.3, upstream_inference_input_cost:.1, upstream_inference_output_cost:.2}}));
    await expect(agent.send('fixture')).rejects.toThrow(/spending limit/);
    expect(sent).toHaveLength(1);
    expect(execute).not.toHaveBeenCalled();
    expect(bills.at(-1)?.cost).toBeCloseTo(.4);
  });
  it('checks the combined balance on an explicitly requested retry and refuses its next tool turn', async () => {
    const {agent, sent, execute, bills} = setup(.9, failure(.3), ok(.6, true));
    await expect(agent.send('fixture', {retry:true})).rejects.toThrow(/spending limit/);
    expect(sent).toEqual(['fixture/model','fixture/model']);
    expect(execute).not.toHaveBeenCalled();
    expect(bills.at(-1)?.cost).toBeCloseTo(.9);
  });
  it('refuses a retry when the failed request carried no bill', async () => {
    const {agent, sent, bills} = setup(1, failure());
    await expect(agent.send('fixture',{retry:true})).rejects.toThrow();
    expect(sent).toEqual(['fixture/model']);
    expect(bills.at(-1)?.complete).toBe(false);
  });
  it('keeps the existing no-paid-fallback policy on a priced rejection', async () => {
    const {agent, sent, bills} = setup(1, failure(.1));
    await expect(agent.send('fixture')).rejects.toThrow(/No fallback model/);
    expect(sent).toEqual(['fixture/model']);
    expect(bills.at(-1)?.cost).toBeCloseTo(.1);
  });
  it('retains a missing BYOK upstream fee as incomplete and never executes a follow-up tool', async () => {
    const {agent, sent, execute} = setup(undefined, ok(.1,true,'sse',{is_byok:true}));
    await expect(agent.send('fixture')).rejects.toThrow(/did not confirm/);
    expect(sent).toHaveLength(1);
    expect(execute).not.toHaveBeenCalled();
  });
});
