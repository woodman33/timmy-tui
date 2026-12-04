import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  ListToolsRequestSchema,
  CallToolRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';

const caseProp = { type: 'string', enum: ['rive', 'studio', 'wheel'] };
const actionProp = {
  type: 'string',
  enum: ['run', 'pack', 'team', 'contracts', 'packets', 'cancel'],
};
function schema(properties, required = []) {
  return { type: 'object', additionalProperties: false, properties, required };
}
export const kitTools = [
  {
    name: 'timmy_kit_read',
    description:
      'Read an actual native sample operation through Model Studio MCP.',
    inputSchema: schema(
      {
        case: caseProp,
        operation: {
          type: 'string',
          enum: ['rive_inspect', 'rive_verify', 'wheel_status'],
        },
      },
      ['case', 'operation'],
    ),
  },
  {
    name: 'timmy_kit_list',
    description:
      'List harnesses, contract tools and saved-trace readers available to this worker.',
    inputSchema: schema({}),
  },
  {
    name: 'timmy_kit_inspect',
    description: 'Read the operation catalog of a named Timmy creative case.',
    inputSchema: schema({ case: caseProp }),
  },
  {
    name: 'timmy_kit_run',
    description:
      'Run a local pack, fixture team, contracts or synthetic packet analysis on Timmy or a selected local host. Set delivery to job for a persisted ID, poll timmy_kit_status, or cancel by ID on this server.',
    inputSchema: schema(
      {
        action: actionProp,
        case: caseProp,
        host: { type: 'string', enum: ['t3-local', 'cloudroom-local'] },
        delivery: { type: 'string', enum: ['receipt', 'job'] },
        id: { type: 'string' },
      },
      ['action'],
    ),
  },
  {
    name: 'timmy_kit_status',
    description: 'Read a previous kit run by its UUID in this project.',
    inputSchema: schema({ id: { type: 'string' } }, ['id']),
  },
];
function validate(name, input) {
  const definition = kitTools.find((t) => t.name === name);
  if (
    !definition ||
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input)
  )
    throw new Error('Invalid tool request.');
  for (const key of definition.inputSchema.required) {
    if (!Object.hasOwn(input, key))
      throw new Error('Missing tool argument: ' + key);
  }
  for (const [key, value] of Object.entries(input)) {
    if (!Object.hasOwn(definition.inputSchema.properties, key))
      throw new Error('Unknown tool argument.');
    const spec = definition.inputSchema.properties[key];
    if (typeof value !== 'string' || (spec.enum && !spec.enum.includes(value)))
      throw new Error('Invalid tool argument: ' + key);
  }
}

export function createKitSession() {
  const lifetime = new AbortController();
  const active = new Map();

  async function callKit(name, input = {}, options = {}) {
    validate(name, input);
    const { main } = await import('./kit.mjs');
    const requestSignal = options.signal
      ? AbortSignal.any([options.signal, lifetime.signal])
      : lifetime.signal;
    requestSignal.throwIfAborted();
    const opts = { ...options, signal: requestSignal };
    if (name === 'timmy_kit_read')
      return main(['read', input.case, input.operation], opts);
    if (name === 'timmy_kit_list') return main(['list'], opts);
    if (name === 'timmy_kit_inspect')
      return main(['inspect', input.case || 'rive'], opts);
    if (name === 'timmy_kit_status') return main(['status', input.id], opts);

    if (input.action === 'cancel') {
      if (
        !input.id ||
        input.case !== undefined ||
        input.delivery !== undefined ||
        input.host !== undefined
      )
        throw new Error('Cancel requires only the active job ID.');
      const job = active.get(input.id);
      if (!job)
        throw new Error('No active kit job with that ID on this server.');
      job.abort(new Error('Cancelled by client'));
      return { id: input.id, state: 'cancelling' };
    }
    if (input.id !== undefined)
      throw new Error('ID is only valid for cancellation.');
    const needsCase = ['run', 'pack', 'team'].includes(input.action);
    if (!needsCase && input.case !== undefined)
      throw new Error('This action takes no case.');
    if (active.size) throw new Error('A kit run is active on this server.');

    const job = new AbortController();
    // Reserve a slot while the worker is creating its private receipt.
    let key = Symbol('starting');
    active.set(key, job);
    const background = input.delivery === 'job';
    const ready = Promise.withResolvers();
    const abortRequest = () => job.abort(requestSignal.reason);
    requestSignal.addEventListener('abort', abortRequest, { once: true });
    const signal = AbortSignal.any([job.signal, lifetime.signal]);
    const args = input.host
      ? ['host', input.host, input.case || 'rive', input.action]
      : needsCase
        ? [input.action, input.case || 'rive']
        : [input.action];
    const complete = main(args, {
      ...options,
      signal,
      progress(event) {
        if (typeof key === 'symbol') {
          active.delete(key);
          key = event.id;
          active.set(key, job);
          if (background)
            requestSignal.removeEventListener('abort', abortRequest);
          ready.resolve({
            id: event.id,
            state: 'running',
            current: event.stage,
          });
        }
        options.progress?.(event);
      },
    }).finally(() => {
      requestSignal.removeEventListener('abort', abortRequest);
      active.delete(key);
    });
    return background ? Promise.race([ready.promise, complete]) : complete;
  }

  return {
    callKit,
    close: () => lifetime.abort(new Error('MCP server closed')),
  };
}

// Programmatic API for callers with a single process-level session.
export const { callKit } = createKitSession();
export async function serve() {
  const session = createKitSession();
  const server = new Server(
    { name: 'timmy-agent-kit', version: '1.0.0' },
    { capabilities: { tools: {} } },
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: kitTools,
  }));
  server.setRequestHandler(CallToolRequestSchema, async (req, extra) => {
    try {
      const result = await session.callKit(
        req.params.name,
        req.params.arguments ?? {},
        { signal: extra.signal },
      );
      return {
        content: [{ type: 'text', text: JSON.stringify(result) }],
        isError: result.ok === false,
      };
    } catch (e) {
      return { content: [{ type: 'text', text: e.message }], isError: true };
    }
  });
  const shutdown = () => {
    session.close();
    void server.close();
  };
  server.onclose = () => {
    session.close();
    process.stdin.off('end', shutdown);
    process.off('SIGINT', shutdown);
    process.off('SIGTERM', shutdown);
  };
  await server.connect(new StdioServerTransport());
  process.stdin.once('end', shutdown);
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
