/** Bounded worker: existing usd/0.1 box request -> existing compiler -> native readback.
 * Produces unsigned local artifacts only. The Timmy host owns jobs and receipts.
 * Run with Node 22: node --experimental-strip-types scripts/usd-intent.mts --help
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, resolve, join, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileUsdStage, type UsdScene } from '../src/utils/usd-compiler.ts';

const self = fileURLToPath(import.meta.url);
const repo = resolve(dirname(self), '..');
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
const keys = (o: Record<string, unknown>, allowed: string[]) => {
  if (Object.keys(o).some(k => !allowed.includes(k))) throw Error('Unsupported request property');
};
const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Expected object');
  return value as Record<string, unknown>;
};
const identifier = (value: unknown): string => {
  if (typeof value !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(value)) throw Error('Expected safe identifier');
  return value;
};
const vec = (value: unknown, positive = false): number[] => {
  if (!Array.isArray(value) || value.length !== 3 || value.some(n => typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > 1e9 || (positive && n <= 0))) throw Error('Expected exactly three bounded finite dimensions');
  return value;
};

export function validateBox(input: unknown): UsdScene {
  const s = object(input);
  keys(s, ['schema_version', 'name', 'meters_per_unit', 'up_axis', 'root', 'prims']);
  if (s.schema_version !== 'usd/0.1' || !['Y', 'Z'].includes(String(s.up_axis))) throw Error('Expected usd/0.1 and explicit Y/Z up_axis');
  identifier(s.name); if (s.root !== undefined) identifier(s.root);
  if (typeof s.meters_per_unit !== 'number' || !Number.isFinite(s.meters_per_unit) || s.meters_per_unit < 1e-9 || s.meters_per_unit > 1e6) throw Error('Invalid bounded meters_per_unit');
  if (!Array.isArray(s.prims) || s.prims.length !== 1) throw Error('Exactly one cube is supported');
  const p = object(s.prims[0]); keys(p, ['id', 'kind', 'size', 'translate']);
  identifier(p.id); if (p.kind !== 'cube') throw Error('Only axis-aligned cubes are supported');
  const size = vec(p.size, true); const translate = p.translate === undefined ? [0, 0, 0] : vec(p.translate);
  if (size.some((v, i) => v <= Math.max(1e-9, Math.abs(translate[i]) * 2e-6))) throw Error('Box dimensions are too small for the requested coordinate precision');
  return input as UsdScene;
}

export function predictBox(scene: UsdScene) {
  const p = scene.prims[0], dimensions = p.size!, center = p.translate ?? [0, 0, 0];
  // The incumbent compiler authors float3 scale/translation. Bound their
  // float32 rounding relative to each component, never to a unit-sized floor.
  const float32Relative = 2 ** -23;
  const tolerance = { basis: 'float3 component rounding plus double arithmetic', float32_relative: float32Relative,
    dimension_absolute: dimensions.map(n => n * float32Relative),
    coordinate_absolute: dimensions.map((n, i) => (Math.abs(center[i]) + n / 2) * float32Relative + 16 * Number.EPSILON * (Math.abs(center[i]) + n)) };
  return { kind: 'analytical-box-prediction', provenance: 'generated', prim_path: `/${scene.root ?? 'World'}/${p.id}`,
    meters_per_unit: scene.meters_per_unit, up_axis: scene.up_axis, dimensions, center, tolerance,
    bounds: { min: center.map((n, i) => n - dimensions[i] / 2), max: center.map((n, i) => n + dimensions[i] / 2) },
    volume_stage_units3: dimensions.reduce((a, b) => a * b, 1),
    surface_area_stage_units2: 2 * (dimensions[0] * dimensions[1] + dimensions[1] * dimensions[2] + dimensions[0] * dimensions[2]),
    physical_validation: false, material: 'unknown', density: 'unknown' };
}

export function compareReadback(prediction: ReturnType<typeof predictBox>, value: unknown) {
  const r = object(value), checks: Array<{ name: string; passed: boolean }> = [];
  const check = (name: string, passed: boolean) => checks.push({ name, passed });
  check('native-reader', r.reader === 'OpenUSD pxr');
  check('primitive', r.prim_type === 'Cube' && r.prim_path === prediction.prim_path && r.cube_size === 1);
  check('units', r.meters_per_unit === prediction.meters_per_unit && r.up_axis === prediction.up_axis);
  const near = (a: unknown, b: number, tolerance: number) => typeof a === 'number' && Number.isFinite(a) && Math.abs(a - b) <= tolerance;
  const match = (a: unknown, b: number[], tolerance: number[]) => Array.isArray(a) && a.length === 3 && a.every((n, i) => near(n, b[i], tolerance[i]));
  check('dimensions', match(r.dimensions, prediction.dimensions, prediction.tolerance.dimension_absolute));
  check('center', match(r.center, prediction.center, prediction.tolerance.coordinate_absolute));
  const bounds = r.bounds && typeof r.bounds === 'object' ? r.bounds as Record<string, unknown> : {};
  check('minimum', match(bounds.min, prediction.bounds.min, prediction.tolerance.coordinate_absolute));
  check('maximum', match(bounds.max, prediction.bounds.max, prediction.tolerance.coordinate_absolute));
  if (checks.some(c => !c.passed)) throw Error(`Native USD differs: ${checks.filter(c => !c.passed).map(c => c.name).join(', ')}`);
  const dimensions = r.dimensions as number[], meters = prediction.meters_per_unit;
  return { checks, provenance: 'generated', evidence_state: 'checked', measurement: 'native USD box readback; deterministic computation',
    dimensions_m: dimensions.map(n => n * meters), volume_m3: dimensions.reduce((a, b) => a * b, 1) * meters ** 3,
    surface_area_m2: 2 * (dimensions[0] * dimensions[1] + dimensions[1] * dimensions[2] + dimensions[0] * dimensions[2]) * meters ** 2,
    physical_validation: false, material: 'unknown', density: 'unknown' };
}

async function run(executable: string, args: string[], timeout: number) {
  return await new Promise<{ code: number | null; stdout: string; stderr: string; reason?: string }>((done) => {
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/(KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL)/i.test(k)));
    const child = spawn(executable, args, { cwd: repo, shell: false, detached: process.platform !== 'win32', env: { ...env, PYTHONDONTWRITEBYTECODE: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', reason: string | undefined, settled = false;
    const kill = (why: string) => { reason = why; try { if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, 'SIGKILL'); else child.kill('SIGKILL'); } catch {} };
    const interrupt = () => kill('cancelled:SIGINT'), terminate = () => kill('cancelled:SIGTERM');
    process.on('SIGINT', interrupt); process.on('SIGTERM', terminate);
    const timer = setTimeout(() => kill('timeout'), timeout);
    const finish = (code: number | null, error?: string) => {
      if (settled) return; settled = true; clearTimeout(timer);
      process.off('SIGINT', interrupt); process.off('SIGTERM', terminate);
      done({ code, stdout, stderr, ...((reason || error) ? { reason: reason || error } : {}) });
    };
    child.stdout.on('data', b => { stdout += b; if (stdout.length > 1024 * 1024) kill('output limit'); });
    child.stderr.on('data', b => { stderr += b; if (stderr.length > 1024 * 1024) kill('output limit'); });
    child.on('error', e => finish(null, e.message));
    child.on('close', code => finish(code));
  });
}

function json(file: string, value: unknown) { writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx', mode: 0o600 }); }

export async function execute(input: string, output: string, python: string, timeout = 30000, operation?: string) {
  if (!isAbsolute(python)) throw Error('--usd-python must be an explicit absolute executable path');
  if (!Number.isInteger(timeout) || timeout < 1000 || timeout > 120000) throw Error('Timeout must be 1000–120000 ms');
  if (operation !== undefined && !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(operation)) throw Error('Invalid host operation ID');
  const raw = readFileSync(input); if (raw.length > 1024 * 1024) throw Error('Request is larger than 1 MiB');
  const scene = validateBox(JSON.parse(raw.toString('utf8'))), prediction = predictBox(scene);
  const out = resolve(output); mkdirSync(out, { mode: 0o700 }); // Existing directory or symlink refuses, never overwrites.
  writeFileSync(join(out, 'request.json'), raw, { flag: 'wx', mode: 0o600 });
  json(join(out, 'prediction.json'), prediction); // Persist before any compiler/native subprocess starts.
  const result: Record<string, unknown> = { kind: 'unsigned-worker-artifact', status: 'failed', request_sha256: hash(raw),
    prediction_sha256: hash(readFileSync(join(out, 'prediction.json'))), ...(operation ? { operation_id: operation } : {}),
    provenance: 'generated', physical_validation: false, canonical_receipt: false,
    node_version: process.version, usd_python: python, compiler_sha256: hash(readFileSync(join(repo, 'src/utils/usd-compiler.ts'))),
    worker_sha256: hash(readFileSync(self)), reader_sha256: hash(readFileSync(join(repo, 'scripts/usd-intent-readback.py'))),
    source_revision: 'unavailable', dirty_source: 'unavailable',
    cue_schema_sha256: hash(readFileSync(join(repo, 'schemas/usd.cue'))), timeout_ms: timeout };
  const cancelled = (reason?: string) => {
    if (reason?.startsWith('cancelled:')) { result.status = 'cancelled'; result.cancelled_signal = reason.slice(10); throw Error(reason); }
  };
  try {
    const revision = await run('git', ['rev-parse', 'HEAD'], Math.min(timeout, 3000));
    cancelled(revision.reason);
    if (revision.code === 0 && !revision.reason && /^[0-9a-f]{40}$/.test(revision.stdout.trim())) result.source_revision = revision.stdout.trim();
    const dirty = await run('git', ['status', '--porcelain', '--untracked-files=all', '--', 'scripts/usd-intent.mts', 'scripts/usd-intent-readback.py', 'src/utils/usd-compiler.ts', 'schemas/usd.cue'], Math.min(timeout, 3000));
    cancelled(dirty.reason);
    if (dirty.code === 0 && !dirty.reason) result.dirty_source = !!dirty.stdout.trim();
    const compiled = await run(process.execPath, ['--experimental-strip-types', self, '--compile-worker', join(out, 'request.json'), out], timeout);
    json(join(out, 'compiler.log.json'), compiled);
    cancelled(compiled.reason);
    if (compiled.code !== 0 || compiled.reason) throw Error(`Compiler failed: ${compiled.reason ?? compiled.stderr}`);
    const stage = join(out, `${scene.name}.usda`);
    const reader = await run(python, [join(repo, 'scripts/usd-intent-readback.py'), stage], timeout);
    json(join(out, 'reader.log.json'), reader);
    cancelled(reader.reason);
    if (reader.code !== 0 || reader.reason) throw Error(`Native readback failed: ${reader.reason ?? reader.stderr}`);
    const readback = JSON.parse(reader.stdout); json(join(out, 'readback.json'), readback);
    const metrics = compareReadback(prediction, readback); json(join(out, 'metrics.json'), metrics);
    result.status = 'succeeded'; result.stage_sha256 = hash(readFileSync(stage));
  } catch (error) { result.error = error instanceof Error ? error.message : String(error); }
  result.files = readdirSync(out).sort().filter(f => statSync(join(out, f)).isFile()).map(path => {
    const bytes = readFileSync(join(out, path)); return { path, bytes: bytes.length, sha256: hash(bytes) };
  });
  json(join(out, 'result.json'), result);
  return { ...result, directory: out };
}

async function main(args: string[]) {
  if (args[0] === '--compile-worker') {
    if (args.length !== 3) throw Error('Invalid compiler worker invocation');
    const scene = validateBox(JSON.parse(readFileSync(args[1], 'utf8')));
    const result = compileUsdStage(scene, args[2]);
    process.stdout.write(JSON.stringify(result)); if (!result.ok) process.exitCode = 1; return;
  }
  if (args.includes('--help')) { console.log('node --experimental-strip-types scripts/usd-intent.mts --input scene.intent --out NEW_DIRECTORY --usd-python /absolute/python [--timeout-ms 30000] [--operation-id HOST_ID]'); return; }
  const options: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 2) {
    if (!['--input', '--out', '--usd-python', '--timeout-ms', '--operation-id'].includes(args[i]) || !args[i + 1] || options[args[i]]) throw Error('Invalid or repeated CLI option; use --help');
    options[args[i]] = args[i + 1];
  }
  if (!options['--input'] || !options['--out'] || !options['--usd-python']) throw Error('Required: --input --out --usd-python');
  const result = await execute(options['--input'], options['--out'], options['--usd-python'], Number(options['--timeout-ms'] ?? 30000), options['--operation-id']);
  console.log(JSON.stringify(result, null, 2)); if (result.status !== 'succeeded') process.exitCode = 1;
}
if (process.argv[1] && resolve(process.argv[1]) === self) main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode = 2; });
