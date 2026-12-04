import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

export const caseOperations = Object.freeze({
  rive: ['rive_inspect', 'rive_verify'],
  wheel: ['wheel_status'],
  studio: ['rive_inspect', 'rive_verify', 'wheel_status'],
});
export async function readCaseOperation(caseName, name, { signal } = {}) {
  if (
    !Object.hasOwn(caseOperations, caseName) ||
    !caseOperations[caseName].includes(name)
  )
    throw new Error('Operation outside the selected case.');
  const timeout = AbortSignal.timeout(45000);
  const stop = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const { stdout } = await promisify(execFile)(
    process.env.TIMMY_SHERLOCK_BIN || 'timmy-sherlock',
    ['doctor'],
    { signal: stop, timeout: 15000 },
  );
  const doctor = JSON.parse(stdout);
  if (!doctor.serverFound || typeof doctor.studio !== 'string')
    throw new Error('Sherlock Studio is unavailable.');
  const env = Object.fromEntries(
    ['HOME', 'PATH', 'TMPDIR', 'LANG']
      .filter((key) => process.env[key])
      .map((key) => [key, process.env[key]]),
  );
  env.STUDIO_URL = 'http://127.0.0.1:56426';
  const client = new Client({ name: 'timmy-agent-kit', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [join(doctor.studio, 'tools/mcp-server.mjs')],
    env,
    stderr: 'ignore',
  });
  try {
    await client.connect(transport, { signal: stop, timeout: 15000 });
    const result = await client.callTool(
      {
        name,
        arguments: name === 'wheel_status' ? {} : { asset: 'layer-review' },
      },
      undefined,
      { signal: stop, timeout: 30000 },
    );
    if (result.isError || result.content?.[0]?.type !== 'text')
      throw new Error(
        'Native ' + name + ' did not return a successful result.',
      );
    const value = JSON.parse(result.content[0].text);
    // Public fixture fields only. Studio paths and private project data do not enter the agent context.
    if (name === 'rive_verify')
      return {
        operation: name,
        asset: value.asset,
        verified: value.verified === true,
      };
    if (name === 'wheel_status')
      return {
        operation: name,
        available: value.available === true,
        dashboardAvailable: value.dashboardAvailable === true,
      };
    if (!Array.isArray(value.artboards))
      throw new Error('Rive returned no artboards field.');
    return {
      operation: name,
      artboards: value.artboards.map((a) => ({
        name: a.name,
        animations: a.animations,
      })),
      problems: value.problems?.length,
    };
  } finally {
    await client.close();
  }
}
