import { DurableObject } from 'cloudflare:workers';
import { createModels } from '@earendil-works/pi-ai/models';
import {
  fauxProvider,
  fauxAssistantMessage,
  fauxToolCall,
} from '@earendil-works/pi-ai/providers/faux';
import { createRegistry, Harness } from '@earendil-works/pi-durable';
import { obj } from '@earendil-works/pi-schema';
import { PiHarness } from 'agents/harness/pi';
import { Lifecycle } from 'agents/lifecycle';

const operation = 'case-catalog';
const tool = 'read_case_catalog';

function scriptedTurn(context) {
  const last = context.messages.at(-1);
  if (last?.role === 'toolResult' && last.toolName === tool && !last.isError) {
    return fauxAssistantMessage(
      last.content.find((part) => part.type === 'text').text,
    );
  }
  return fauxAssistantMessage([fauxToolCall(tool, {})], {
    stopReason: 'toolUse',
  });
}

export class CatalogSession extends DurableObject {
  model = fauxProvider({
    provider: 'timmy-fixture',
    models: [{ id: 'catalog', name: 'Local catalog fixture' }],
  });
  harness = new PiHarness({
    defaults: { model: this.model.getModel(), maxTurns: 3 },
    harness: ({ storage, context, onWake }) => {
      const models = createModels();
      this.model.setResponses([scriptedTurn, scriptedTurn, scriptedTurn]);
      models.setProvider(this.model.provider);
      const registry = createRegistry();
      registry.install({
        name: 'timmy-catalog',
        tools: [
          {
            name: tool,
            description: 'Read the catalog for this case.',
            parameters: obj({}),
            replay: 'safe',
            execute: async () => ({
              output: [
                {
                  type: 'text',
                  text: JSON.stringify(await this.ctx.storage.get('job')),
                },
              ],
            }),
          },
        ],
      });
      return Harness.open(storage, { models, registry, onWake }, context);
    },
  });
  lifecycle = Lifecycle.install(this).use(this.harness);

  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (request.method === 'POST' && path === '/submit') {
      const job = await request.json();
      if (
        !['rive', 'wheel', 'studio'].includes(job.case) ||
        job.model !== 'fixture' ||
        !job.catalog ||
        Array.isArray(job.catalog) ||
        typeof job.catalog !== 'object' ||
        JSON.stringify(job).length > 65536
      ) {
        return new Response('invalid catalog job', { status: 400 });
      }
      const stored = await this.ctx.storage.get('job');
      if (stored && JSON.stringify(stored) !== JSON.stringify(job))
        return new Response('run already has a job', { status: 409 });
      if (!stored) await this.ctx.storage.put('job', job);
      return Response.json(
        await this.harness.submit('Read the case catalog once.', {
          operationId: operation,
        }),
      );
    }
    if (request.method === 'POST' && path === '/cancel') {
      return Response.json({ aborted: await this.harness.abort(operation) });
    }
    if (request.method === 'GET' && path === '/result') {
      if (!(await this.ctx.storage.get('job')))
        return new Response('run does not exist', { status: 404 });
      const result = await this.harness.wait(operation);
      if (result.status !== 'done')
        return new Response('Pi ended: ' + (result.reason ?? result.status), {
          status: 409,
        });
      const transcript = await this.harness.messages();
      const calls = transcript
        .flatMap((e) => e.model ?? [])
        .filter(
          (m) => m.role === 'toolResult' && m.toolName === tool && !m.isError,
        );
      if (calls.length !== 1)
        return new Response(
          'Expected one completed catalog tool, saw ' + calls.length,
          { status: 422 },
        );
      return Response.json({
        harness: 'pi-cloudflare',
        model: 'fixture',
        mode: 'fixture',
        output: result.text,
        toolCalls: calls.length,
      });
    }
    return new Response('Unknown operation', { status: 404 });
  }
}

// Host calls the object through its binding. The worker exposes no public route.
export default {
  fetch: () => new Response('No public route', { status: 404 }),
};
