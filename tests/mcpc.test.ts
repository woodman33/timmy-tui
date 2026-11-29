import { describe, it, expect, beforeEach } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createHash } from 'crypto';
import { MCPC_PIN, planMcpc, resolveMcpc, runMcpc } from '../src/mcp/mcpc.js';
import { readChain, receiptsPath, verifyChain } from '../src/utils/receipts.js';

// A stand-in for mcpc: records the argv it was given, prints a fixed MCP-shaped
// result, and exits with STUB_EXIT. No network, no real MCP server.
const STUB = `
import { writeFileSync } from 'node:fs';
if (process.argv.includes('--version')) { console.log('9.9.9-stub'); process.exit(0); }
if (process.env.STUB_ARGV) writeFileSync(process.env.STUB_ARGV, JSON.stringify(process.argv.slice(2)));
process.stdout.write(JSON.stringify({ content: [{ type: 'text', text: 'stub-result' }] }) + '\\n');
process.exit(Number(process.env.STUB_EXIT ?? 0));
`;
const STUB_OUT = JSON.stringify({ content: [{ type: 'text', text: 'stub-result' }] }) + '\n';
const sha = (s: string) => 'sha256_' + createHash('sha256').update(s).digest('hex');

let dir: string;
let env: NodeJS.ProcessEnv;
let argvFile: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'timmy-mcpc-'));
  const stub = join(dir, 'stub-mcpc.mjs');
  writeFileSync(stub, STUB);
  argvFile = join(dir, 'argv.json');
  env = { ...process.env, TIMMY_MCPC: `${process.execPath} ${stub}`, STUB_ARGV: argvFile };
});

describe('timmy mcp → mcpc argv', () => {
  it('maps each verb onto mcpc grammar', () => {
    expect(planMcpc('connect', ['mcp.example.com', '@ex'])).toMatchObject({ argv: ['connect', 'mcp.example.com', '@ex'] });
    expect(planMcpc('close', ['@ex'])).toMatchObject({ argv: ['close', '@ex'] });
    expect(planMcpc('sessions', [])).toMatchObject({ argv: [] });
    expect(planMcpc('tools', ['@ex', '--json'])).toMatchObject({ argv: ['@ex', 'tools-list', '--json'] });
    expect(planMcpc('grep', ['invoice'])).toMatchObject({ argv: ['grep', 'invoice'] });
  });

  it('forces --json on call exactly once and keeps it out of the hashed args', () => {
    const a = planMcpc('call', ['@ex', 'search', 'q:=cards']);
    const b = planMcpc('call', ['@ex', 'search', 'q:=cards', '--json']);
    expect(a).toMatchObject({ argv: ['@ex', 'tools-call', 'search', 'q:=cards', '--json'], call: { session: '@ex', tool: 'search', args: ['q:=cards'] } });
    expect(b).toMatchObject({ argv: ['@ex', 'tools-call', 'search', 'q:=cards', '--json'], call: { args: ['q:=cards'] } });
  });

  it('refuses a verb that is missing its @session or tool', () => {
    for (const bad of [planMcpc('connect', ['mcp.example.com']), planMcpc('close', ['ex']), planMcpc('tools', []), planMcpc('call', ['@ex']), planMcpc('call', ['ex', 'tool']), planMcpc('grep', [])]) {
      expect(bad).toHaveProperty('error');
    }
  });
});

describe('mcpc launcher', () => {
  it('defaults to the pinned version through npx', () => {
    expect(resolveMcpc({})).toEqual({ launcher: ['npx', '-y', `@apify/mcpc@${MCPC_PIN}`], pinned: true });
  });
  it('honours an explicit override, TIMMY_MCPC before WIRE_MCPC', () => {
    expect(resolveMcpc({ WIRE_MCPC: '/opt/bin/mcpc' })).toEqual({ launcher: ['/opt/bin/mcpc'], pinned: false });
    expect(resolveMcpc({ TIMMY_MCPC: 'node x.mjs', WIRE_MCPC: '/opt/bin/mcpc' })).toEqual({ launcher: ['node', 'x.mjs'], pinned: false });
  });
});

describe('timmy mcp call seals a receipt', () => {
  it('seals one ok receipt that binds hashes, never raw arguments or output', () => {
    let printed = '';
    const secret = 'token:=sk-not-a-real-secret-123';
    const r = runMcpc('call', ['@ex', 'search', 'q:=cards', secret], { env, storeDir: dir, write: s => { printed += s; } });
    expect(r.exit).toBe(0);
    expect(printed).toBe(STUB_OUT);
    expect(JSON.parse(readFileSync(argvFile, 'utf8'))).toEqual(['@ex', 'tools-call', 'search', 'q:=cards', secret, '--json']);

    const chain = readChain('runs', dir);
    expect(chain).toHaveLength(1);
    expect(chain[0]).toMatchObject({
      kind: 'run', subject: 'mcp @ex search', policy: 'auto', status: 'ok', via: 'mcpc@9.9.9-stub',
      spans: [{ name: '@ex.search (mcpc)', kind: 'execute_tool' }],
      prompt_hash: sha(JSON.stringify(['q:=cards', secret])),
      output_sha256: sha(STUB_OUT),
    });
    expect(r.receipt?.id).toBe(chain[0].id);
    const raw = readFileSync(receiptsPath('runs', dir), 'utf8');
    expect(raw).not.toContain('sk-not-a-real-secret-123');
    expect(raw).not.toContain('stub-result');
    expect(verifyChain('runs', dir).ok).toBe(true);
  });

  it('seals a failed receipt with the exit code when the call fails', () => {
    const r = runMcpc('call', ['@ex', 'search'], { env: { ...env, STUB_EXIT: '3' }, storeDir: dir, write: () => {} });
    expect(r.exit).toBe(3);
    expect(readChain('runs', dir)[0]).toMatchObject({ status: 'failed', exit_code: 3, error_class: 'exec' });
  });

  it('seals a failed receipt when mcpc cannot be launched', () => {
    const r = runMcpc('call', ['@ex', 'search'], { env: { ...env, TIMMY_MCPC: join(dir, 'no-such-mcpc') }, storeDir: dir, write: () => {} });
    expect(r.exit).toBe(127);
    expect(r.error).toContain('could not launch mcpc');
    expect(readChain('runs', dir)[0]).toMatchObject({ status: 'failed', exit_code: 127, error_class: 'env' });
  });

  it('negative control: a usage error and a read-only verb seal nothing', () => {
    expect(runMcpc('call', ['@ex'], { env, storeDir: dir })).toMatchObject({ exit: 2 });
    expect(existsSync(argvFile)).toBe(false);
    expect(runMcpc('tools', ['@ex', '--json'], { env, storeDir: dir }).exit).toBe(0);
    expect(JSON.parse(readFileSync(argvFile, 'utf8'))).toEqual(['@ex', 'tools-list', '--json']);
    expect(readChain('runs', dir)).toHaveLength(0);
  });
});
