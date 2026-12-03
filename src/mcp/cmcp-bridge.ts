// Local stdio clients discover a scoped Timmy registry. The private cmcp session
// owns registration and runs the same dispatcher used by the direct MCP server.
import { parseArgs } from 'node:util';
import { createClientExecClient, createClientExecServer } from '@mcpc-tech/cmcp';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ErrorCode, ListToolsRequestSchema, McpError, ToolSchema } from '@modelcontextprotocol/sdk/types.js';
import { VERSION } from '../version.js';
import { dispatchMcpTool, TOOLS } from './server.js';

const { values } = parseArgs({
  options: { tool: { type: 'string', multiple: true }, 'all-tools': { type: 'boolean' } }
});
if (values.tool && values['all-tools']) throw new Error('Choose --tool NAME (repeatable) or --all-tools.');
const defaults = ['timmy_list_lanes', 'timmy_animate_catalog'];
const requested = new Set(values.tool ?? defaults);
const chosen = TOOLS.filter(tool => values['all-tools'] || requested.has(tool.name)).map(tool => ToolSchema.parse(tool));
for (const name of values.tool ?? []) {
  if (!chosen.some(tool => tool.name === name)) throw new Error(`Unknown Timmy tool: ${name}`);
}

const info = { name: 'timmy-cmcp', version: VERSION };
const owner = new Client({ ...info, name: 'timmy-local-executor' });
const registry = new Server(info, { capabilities: { tools: {} } });
// cmcp publishes CJS SDK types while Timmy uses ESM. Both use the installed SDK.
const server = createClientExecServer(registry as unknown as Parameters<typeof createClientExecServer>[0], 'timmy-registry');
const executor = createClientExecClient(owner as unknown as Parameters<typeof createClientExecClient>[0], 'timmy-local');
executor.registerTools(chosen.map(tool => ({
  ...tool,
  description: tool.description ?? tool.name,
  implementation: async (args: Record<string, unknown>) => {
    try {
      return { content: [{ type: 'text', text: JSON.stringify(await dispatchMcpTool(tool.name, args)) }] };
    } catch (error) {
      // cmcp 0.0.15 drops the reason for a thrown implementation. Preserve MCP's
      // tool-error envelope so a failed Timmy call stays a failed call.
      return { isError: true, content: [{ type: 'text', text: `error: ${error instanceof Error ? error.message : String(error)}` }] };
    }
  }
})));

const [ownerPort, registryPort] = InMemoryTransport.createLinkedPair();
await registry.connect(registryPort);
// cmcp 0.0.15 logs registration to console.log. stdio stdout is JSON-RPC only.
const previousLog = console.log;
try {
  console.log = console.error;
  await executor.connect(ownerPort);
} finally {
  console.log = previousLog;
}
const registered = new Set((await owner.listTools()).tools.map(tool => tool.name));
if (registered.size !== chosen.length || chosen.some(tool => !registered.has(tool.name))) {
  throw new Error('cmcp failed to register the selected Timmy tools.');
}

const frontend = new Server(info, { capabilities: { tools: {} } });
const pageSize = 32;
frontend.setRequestHandler(ListToolsRequestSchema, async request => {
  const cursor = request.params?.cursor;
  const start = cursor ? Number(cursor) : 0;
  if (cursor !== undefined && (!Number.isSafeInteger(start) || start <= 0 || String(start) !== cursor || start >= chosen.length || start % pageSize !== 0)) {
    throw new McpError(ErrorCode.InvalidParams, 'Unknown tools/list cursor');
  }
  const end = start + pageSize;
  return { tools: chosen.slice(start, end), ...(end < chosen.length && { nextCursor: String(end) }) };
});
frontend.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
  if (!registered.has(request.params.name)) throw new McpError(ErrorCode.InvalidParams, 'Unknown or unexposed Timmy tool');
  return owner.callTool(request.params, undefined, { signal: extra.signal });
});
frontend.onclose = () => { server.cleanup(); void owner.close(); };
const stdio = new StdioServerTransport();
process.stdin.once('end', () => { void frontend.close(); });
await frontend.connect(stdio);
