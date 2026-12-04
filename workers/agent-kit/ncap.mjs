import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { access, open, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const name = 'ncaptool';
const executable = join(homedir(), '.local/share/timmy/tools/ncap-1.9.2/bin', name);
const sandbox = '/usr/bin/sandbox-exec';
const policy = '(version 1)(allow default)(deny network*)(deny file-write*)(deny process-fork)(deny file-read* (regex #"^/dev/bpf"))';
const maxBytes = 64 * 1024 * 1024;

export async function detectNcap() {
  const use = 'Count UDP and ICMP messages and payload bytes in a saved trace. NCAP 1.9.2 skips TCP.';
  let installed = false;
  if (process.platform === 'darwin') {
    try {
      await Promise.all([access(sandbox, constants.X_OK), access(executable, constants.X_OK)]);
      installed = (await stat(executable)).isFile();
    } catch { /* The optional user-local NCAP installation is missing. */ }
  }
  return { name, use, installed };
}

async function summarize(fd, signal) {
  // NCAP reads the validated descriptor, writes binary output directly to /dev/null,
  // and emits only its aggregate counts to stderr via -v.
  const child = spawn(sandbox, ['-p', policy, executable, '-p', '-', '-o', '-', '-v'], {
    env: { LANG: 'C', PATH: '/usr/bin:/bin' },
    stdio: [fd, 'ignore', 'pipe'], signal, killSignal: 'SIGKILL',
  });
  let output = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', chunk => {
    if (output.length < 4096) output += chunk.slice(0, 4096);
  });
  const code = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });
  const summary = /^size (\d+)\/(\d+) time \d+\.\d+ rate \d+\/\d+$/.exec(output.trim());
  if (code !== 0 || !summary) throw new Error('NCAP could not read the trace.');
  return { messages: Number(summary[1]), payloadBytes: Number(summary[2]) };
}

async function readFileCounts(capture, signal) {
  const path = await realpath(capture);
  if (!(await stat(path)).isFile()) throw new Error('Expected a regular trace.');
  const input = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await input.stat();
    if (!info.isFile() || info.size > maxBytes) throw new Error('Expected a trace under 64 MiB.');
    return await summarize(input.fd, signal);
  } finally {
    await input.close();
  }
}

export async function readNcap(capture, { signal } = {}) {
  signal?.throwIfAborted();
  if (!(await detectNcap()).installed) return { name, state: 'unavailable' };
  try {
    const timeout = AbortSignal.timeout(30_000);
    const stop = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const counts = await readFileCounts(capture, stop);
    const fixture = fileURLToPath(new URL('./fixtures/ncap-udp.pcap', import.meta.url));
    const udpControl = await readFileCounts(fixture, stop);
    if (udpControl.messages !== 1 || udpControl.payloadBytes !== 4)
      return { name, state: 'failed', ...counts, udpControl, reason: 'Unexpected UDP control counts.' };
    return { name, state: 'passed', ...counts, udpControl };
  } catch {
    signal?.throwIfAborted();
    return { name, state: 'failed', reason: 'NCAP could not process this file within the saved-trace limits.' };
  }
}
