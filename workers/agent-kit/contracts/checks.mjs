import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { receipt, receiptSchema, spec } from './fixture.mjs';

const exec = promisify(execFile);
const root = path.dirname(fileURLToPath(import.meta.url));
const nodeTool = name => path.join(root, 'node_modules', '.bin', name);
const pyTool = name => path.join(root, '.venv', 'bin', name);
const put = (file, value) => writeFile(file, JSON.stringify(value, null, 2));
const command = async (exe, args) => (await exec(exe, args, { timeout: 40_000, maxBuffer: 2_000_000 })).stdout;
const nodeCli = (name, args) => command(process.execPath, [nodeTool(name), ...args]);

const checks = {
  async spectral() {
    await writeFile('rules.yaml', 'extends: ["spectral:oas"]\n');
    const findings = JSON.parse(await nodeCli('spectral', ['lint', 'catalog.json', '-r', 'rules.yaml', '-F', 'error', '-f', 'json']));
    assert(!findings.some(item => item.severity === 0));
    await put('lint.json', findings);
    return 'OpenAPI rules passed at error severity';
  },
  async oasdiff() {
    await put('revision.json', { ...spec, paths: {} });
    const differences = JSON.parse(await command(path.join(root, '.bin/oasdiff'), [
      'breaking', 'catalog.json', 'revision.json', '--format', 'json', '--allow-external-refs=false',
    ]));
    assert(differences.some(item => item.id === 'api-path-removed-without-deprecation' && item.operation === 'GET' && item.path === '/catalog'));
    await put('changes.json', differences);
    return 'Detected deletion of the catalog endpoint';
  },
  async prism() {
    const { getHttpOperationsFromSpec } = await import('@stoplight/prism-http');
    const { createServer } = await import('@stoplight/prism-http-server');
    const { createLogger } = await import('@stoplight/prism-core');
    const server = createServer(await getHttpOperationsFromSpec(path.resolve('catalog.json')), {
      components: { logger: createLogger('fixture', { level: 'silent' }) }, cors: false,
      config: { mock: { dynamic: false }, validateRequest: true, validateResponse: true, checkSecurity: true, errors: true, isProxy: false },
    });
    const address = await server.listen(0, '127.0.0.1');
    try {
      const response = await fetch(address + '/catalog');
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), receipt);
    } finally { await server.close(); }
    return 'GET /catalog returned the OpenAPI example from Prism';
  },
  async 'openapi-generator'() {
    await command(pyTool('openapi-generator-cli'), ['generate', '-i', 'catalog.json', '-g', 'typescript-fetch', '-o', 'client']);
    const source = await readFile('client/apis/DefaultApi.ts', 'utf8');
    assert.match(source, /readCatalog\(/);
    assert.match(source, /\/catalog/);
    return 'Generated a TypeScript fetch client with readCatalog()';
  },
  async 'datamodel-code-generator'() {
    await command(pyTool('datamodel-codegen'), ['--input', 'receipt.schema.json', '--input-file-type', 'jsonschema', '--output-model-type', 'pydantic_v2.BaseModel', '--output', 'receipt.py']);
    await command(pyTool('python'), ['-c', 'from receipt import Receipt; assert Receipt.model_validate({"state":"ready"}).model_dump(mode="json") == {"state":"ready"}']);
    return 'Generated and validated a Pydantic v2 receipt';
  },
  async 'mcp-conformance'() {
    const { McpServer } = await import('@modelcontextprotocol/sdk/server/mcp.js');
    const { StreamableHTTPServerTransport } = await import('@modelcontextprotocol/sdk/server/streamableHttp.js');
    const { createMcpExpressApp } = await import('@modelcontextprotocol/sdk/server/express.js');
    const app = createMcpExpressApp();
    app.post('/mcp', async (req, res) => {
      const mcp = new McpServer({ name: 'timmy-contract-fixture', version: '1.0.0' });
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on('close', () => { void mcp.close(); });
      await mcp.connect(transport);
      await transport.handleRequest(req, res, req.body);
    });
    const http = app.listen(0, '127.0.0.1');
    await once(http, 'listening');
    try {
      await nodeCli('conformance', ['server', '--url', 'http://127.0.0.1:' + http.address().port + '/mcp', '--scenario', 'server-initialize', '--output-dir', 'conformance']);
    } finally {
      http.closeAllConnections();
      await new Promise(resolve => http.close(resolve));
    }
    return 'Official server-initialize scenario passed against the local SDK fixture';
  },
  async 'pact-js'() {
    const { PactV3 } = await import('@pact-foundation/pact');
    const provider = new PactV3({ consumer: 'TimmyFixture', provider: 'CaseCatalog', dir: path.resolve('pacts'), logLevel: 'error', host: '127.0.0.1' });
    provider.uponReceiving('a catalog read').withRequest({ method: 'GET', path: '/catalog' }).willRespondWith({
      status: 200, headers: { 'Content-Type': 'application/json' }, body: receipt,
    });
    await provider.executeTest(async mock => {
      const response = await fetch(mock.url + '/catalog');
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), receipt);
    });
    const pact = JSON.parse(await readFile('pacts/' + (await readdir('pacts')).find(name => name.endsWith('.json'))));
    assert.equal(pact.interactions[0].request.path, '/catalog');
    return 'Verified the consumer interaction and wrote its Pact contract';
  },
  async 'ajv-cli'() {
    await put('receipt.valid.json', receipt);
    await put('receipt.invalid.json', { state: 5 });
    for (const kind of ['valid', 'invalid']) {
      await nodeCli('ajv', ['test', '-s', 'receipt.schema.json', '-d', 'receipt.' + kind + '.json', '--' + kind]);
    }
    return 'Accepted the valid receipt and rejected the wrong state type';
  },
  async 'temporal-python'() {
    await command(pyTool('python'), [path.join(root, 'temporal_check.py')]);
    return 'Replayed a five-event workflow history in the Temporal Python worker';
  },
  async wiremock() {
    await mkdir('mappings');
    await put('mappings/catalog.json', { request: { method: 'GET', url: '/catalog' }, response: {
      status: 200, headers: { 'Content-Type': 'application/json' }, jsonBody: receipt,
    } });
    const child = spawn('java', ['-jar', path.join(root, '.bin/wiremock-3.13.2.jar'), '--port', '0', '--bind-address', '127.0.0.1', '--root-dir', process.cwd()], { stdio: ['ignore', 'pipe', 'pipe'] });
    const closed = once(child, 'close');
    try {
      let logs = '';
      const port = await new Promise((resolve, reject) => {
        const onData = chunk => {
          logs = (logs + chunk).slice(-16_384);
          const match = logs.match(/^port:\s+(\d+)/im);
          if (match && Number(match[1]) > 0) resolve(match[1]);
        };
        child.stdout.on('data', onData);
        child.stderr.on('data', onData);
        closed.then(([code]) => reject(new Error('WireMock exited ' + code + ': ' + logs.slice(-400))), reject);
      });
      const response = await fetch('http://127.0.0.1:' + port + '/catalog');
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), receipt);
    } finally { child.kill('SIGTERM'); await closed; }
    return 'Replayed the authored HTTP mapping in WireMock';
  },
};

const id = process.argv[2];
if (!Object.hasOwn(checks, id)) throw new Error('Unknown contract tool');
await put('catalog.json', spec);
await put('receipt.schema.json', receiptSchema);
const detail = await checks[id]();
await put('result.json', { id, status: 'passed', detail });
