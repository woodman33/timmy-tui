import { execFile, spawn } from 'node:child_process';
import {
  access,
  mkdir,
  mkdtemp,
  realpath,
  stat,
  writeFile,
} from 'node:fs/promises';
import { constants } from 'node:fs';
import { delimiter, join } from 'node:path';
import { homedir } from 'node:os';
import { promisify } from 'node:util';
import { detectNcap, readNcap } from './ncap.mjs';

const exec = promisify(execFile);
const uses = {
  tshark: 'Decode packet lengths and protocol layers',
  capinfos: 'Count packets and report capture size and format',
  ncaptool: 'Read DNS-OARC NCAP datagram counts from a saved trace',
  editcap: 'Extract a frame range for regression tests',
  mergecap: 'Combine related trace files',
  reordercap: 'Sort a trace by packet time',
  text2pcap: 'Turn a synthetic MCP request into an HTTP trace',
  tcpdump: 'Cross-check with a second decoder',
  sharkd: 'Query frame counts through JSON-RPC',
  wireshark: 'Open the trace in a graphical protocol inspector',
};
async function binary(name) {
  const dirs = (process.env.PATH || '').split(delimiter).filter(Boolean);
  if (name === 'wireshark')
    dirs.push(
      '/Applications/Wireshark.app/Contents/MacOS',
      join(homedir(), 'Applications/Wireshark.app/Contents/MacOS'),
    );
  for (const dir of dirs) {
    const path = join(dir, name);
    try {
      await access(path, constants.X_OK);
      if ((await stat(path)).isFile()) return path;
    } catch {}
  }
}
async function openTrace(bin, capture, signal) {
  signal?.throwIfAborted();
  const bundle =
    process.platform === 'darwin' &&
    bin.match(/^(.+\.app)\/Contents\/MacOS\//i)?.[1];
  if (bundle) {
    await exec('/usr/bin/open', ['-a', bundle, capture], {
      timeout: 15000,
      signal,
    });
    return;
  }
  const viewer = spawn(bin, ['-r', capture], {
    detached: true,
    stdio: 'ignore',
  });
  await new Promise((resolve, reject) => {
    viewer.once('spawn', resolve);
    viewer.once('error', reject);
  });
  viewer.unref();
}

export async function packetInventory() {
  return Promise.all(
    Object.entries(uses).map(async ([name, use]) => ({
      name,
      use,
      installed:
        name === 'ncaptool'
          ? (await detectNcap()).installed
          : !!(await binary(name)),
    })),
  );
}
export async function packetReport(file, options = {}) {
  const base =
    options.dir ??
    join(process.cwd(), '.timmy', 'private', 'agent-kit', 'packets');
  let capture;
  if (file) {
    capture = await realpath(file);
    const info = await stat(capture);
    if (!info.isFile() || info.size > 64 * 1024 * 1024)
      throw new Error('Choose a regular capture file under 64 MiB.');
  }
  await mkdir(base, { recursive: true, mode: 0o700 });
  const folder = await mkdtemp(join(base, 'trace-'));
  const steps = [];
  async function step(name, args, read = () => ({}), input) {
    const bin = await binary(name);
    if (!bin) {
      steps.push({ name, state: 'unavailable' });
      return false;
    }
    try {
      const proc = exec(bin, args, {
        cwd: folder,
        signal: options.signal,
        timeout: 30000,
        maxBuffer: 4 * 1024 * 1024,
        encoding: 'utf8',
      });
      proc.child.stdin.on('error', () => {});
      proc.child.stdin.end(input);
      steps.push({
        name,
        state: 'passed',
        ...read((await proc).stdout.trim()),
      });
      return true;
    } catch (error) {
      if (options.signal?.aborted) throw error;
      steps.push({
        name,
        state: 'failed',
        reason: String(error.code ?? 'invalid output'),
      });
      return false;
    }
  }
  const sample = [
    [
      'I',
      'POST /mcp HTTP/1.1\r\nHost: localhost',
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    ],
    [
      'O',
      'HTTP/1.1 200 OK',
      {
        jsonrpc: '2.0',
        id: 1,
        result: {
          tools: [
            {
              name: 'fixture_read',
              inputSchema: { type: 'object', properties: {} },
            },
          ],
        },
      },
    ],
  ];
  const hex = [];
  for (const [direction, header, message] of sample) {
    const body = JSON.stringify(message);
    const packet = Buffer.from(
      header +
        '\r\nContent-Type: application/json\r\nContent-Length: ' +
        Buffer.byteLength(body) +
        '\r\n\r\n' +
        body,
    );
    hex.push(direction);
    for (let i = 0; i < packet.length; i += 16) {
      const bytes = [...packet.subarray(i, i + 16)].map((n) =>
        n.toString(16).padStart(2, '0'),
      );
      hex.push(i.toString(16).padStart(4, '0') + ' ' + bytes.join(' '));
    }
    hex.push('');
  }
  await writeFile(join(folder, 'exchange.hex'), hex.join('\n'), {
    mode: 0o600,
  });
  const made = await step('text2pcap', [
    '-q',
    '-D',
    '-4',
    '127.0.0.1,127.0.0.1',
    '-T',
    '48000,18080',
    'exchange.hex',
    'fixture.pcapng',
  ]);
  capture ??= made ? join(folder, 'fixture.pcapng') : undefined;
  if (!capture)
    throw new Error(
      'Install text2pcap to build the example or provide a saved PCAP.',
    );
  await step('capinfos', ['-c', '-s', '-u', '-t', capture], (out) => ({
    metadata: out.split('\n').filter((x) => !x.startsWith('File name:')),
  }));
  await step(
    'tshark',
    [
      '-n',
      '-r',
      capture,
      '-c',
      '10',
      '-d',
      'tcp.port==18080,http',
      '-T',
      'fields',
      '-e',
      'frame.number',
      '-e',
      'frame.len',
      '-e',
      'frame.protocols',
      '-e',
      'http.request.method',
      '-e',
      'http.response.code',
    ],
    (out) => ({ frames: out.split('\n').filter(Boolean) }),
  );
  await step('tcpdump', ['-nn', '-q', '-r', capture, '-c', '10'], (out) => ({
    decodedFrames: out.split('\n').filter(Boolean).length,
  }));
  steps.push(await readNcap(capture, { signal: options.signal }));
  const slice = await step('editcap', ['-r', capture, 'slice.pcapng', '1-10']);
  if (slice && made)
    await step('mergecap', [
      '-w',
      'combined.pcapng',
      'slice.pcapng',
      'fixture.pcapng',
    ]);
  else steps.push({ name: 'mergecap', state: 'blocked' });
  await step('reordercap', [capture, 'ordered.pcapng']);
  const rpc = (id, method, params) =>
    JSON.stringify({ jsonrpc: '2.0', id, method, params });
  await step(
    'sharkd',
    ['-'],
    (out) => {
      const messages = out.split('\n').filter(Boolean).map(JSON.parse);
      const frames = messages.find((x) => x.id === 2)?.result?.frames;
      if (!Number.isInteger(frames) || messages.find((x) => x.id === 1)?.error)
        throw new Error('invalid reply');
      return { frames };
    },
    rpc(1, 'load', { file: capture }) + '\n' + rpc(2, 'status', {}) + '\n',
  );
  const gui = await binary('wireshark');
  const viewer = {
    name: 'wireshark',
    state: gui ? 'available' : 'unavailable',
    file: capture,
  };
  if (options.open && gui) {
    try {
      await openTrace(gui, capture, options.signal);
      viewer.state = 'open-requested';
    } catch (error) {
      options.signal?.throwIfAborted();
      viewer.state = 'failed';
      viewer.reason = error.code || 'launch failed';
    }
  }
  steps.push(viewer);
  const ok = steps.every((s) =>
    s.name === 'wireshark'
      ? !options.open || s.state === 'open-requested'
      : s.state === 'passed',
  );
  const report = {
    ok,
    source: file ? 'operator-supplied file' : 'synthetic MCP HTTP exchange',
    folder,
    capture,
    steps,
  };
  await writeFile(
    join(folder, 'report.json'),
    JSON.stringify(report, null, 2) + '\n',
    { mode: 0o600 },
  );
  return report;
}
