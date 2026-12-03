import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateBox, predictBox, compareReadback, execute } from '../scripts/usd-intent.mts';
import { compileUsda } from '../src/utils/usd-compiler.ts';

const scene = { schema_version: 'usd/0.1', name: 'box', meters_per_unit: 0.001, up_axis: 'Z', prims: [{ id: 'Box', kind: 'cube', size: [140, 80, 30] }] };
test('strict request refuses zero, nonfinite, wrong-length, unknown and unsafe dimensions before output', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'timmy-usd-unit-')), input = join(dir, 'bad.intent'), out = join(dir, 'result');
  const invalid = { ...scene, prims: [{ ...scene.prims[0], size: [0, 80, 30] }] };
  writeFileSync(input, JSON.stringify(invalid));
  await assert.rejects(execute(input, out, '/missing/python')); assert.equal(existsSync(out), false);
  for (const size of [[-1, 80, 30], [1, 2], [1, 2, NaN], [1, 2, Infinity]]) assert.throws(() => validateBox({ ...scene, prims: [{ ...scene.prims[0], size }] }));
  for (const extra of [{ rotate: [0, 0, 0] }, { material: {} }, { op: 'difference' }, { children: [] }, { color: [1, 0, 0] }]) assert.throws(() => validateBox({ ...scene, prims: [{ ...scene.prims[0], ...extra }] }));
  assert.throws(() => validateBox({ ...scene, name: '../escape' }));
  assert.throws(() => validateBox({ ...scene, prims: [{ ...scene.prims[0], id: 'x"{}' }] }));
});
test('existing compiler deterministically emits valid restricted input', () => {
  const s = validateBox(scene); assert.equal(compileUsda(s), compileUsda(structuredClone(s)));
  assert.match(compileUsda(s), /def Cube "Box"/); assert.match(compileUsda(s), /metersPerUnit = 0.001/);
});
test('prediction uses translation and unit conversion; altered native dimensions fail', () => {
  const s = validateBox({ ...scene, prims: [{ ...scene.prims[0], translate: [10, 20, 30] }] }), p = predictBox(s);
  const r = { reader: 'OpenUSD pxr', prim_type: 'Cube', prim_path: p.prim_path, cube_size: 1, meters_per_unit: .001, up_axis: 'Z', dimensions: [...p.dimensions], center: [...p.center], bounds: p.bounds };
  const checked = compareReadback(p, r); assert.equal(checked.physical_validation, false); assert.ok(Math.abs(checked.volume_m3 - .000336) < 1e-15);
  assert.throws(() => compareReadback(p, { ...r, dimensions: [180, 80, 30] }), /differs: dimensions/);
  assert.throws(() => compareReadback(p, { ...r, meters_per_unit: 1 }), /units/);
  assert.throws(() => compareReadback(p, { ...r, prim_path: '/Elsewhere/Box' }), /primitive/);
});
test('existing output is refused without overwriting files', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'timmy-usd-existing-')), input = join(dir, 'box.intent'); writeFileSync(input, JSON.stringify(scene));
  await assert.rejects(execute(input, dir, '/missing/python'), /EEXIST/);
  assert.equal(existsSync(join(dir, 'request.json')), false);
});
test('tiny geometry uses dimension-relative tolerance and rejects tenfold native tampering', () => {
  const s = validateBox({ ...scene, prims: [{ ...scene.prims[0], size: [1e-8, 1e-8, 1e-8] }] }), p = predictBox(s);
  const r = { reader: 'OpenUSD pxr', prim_type: 'Cube', prim_path: p.prim_path, cube_size: 1, meters_per_unit: .001, up_axis: 'Z', dimensions: [...p.dimensions], center: [...p.center], bounds: p.bounds };
  assert.ok(p.tolerance.dimension_absolute[0] < 1e-14);
  assert.doesNotThrow(() => compareReadback(p, r));
  assert.throws(() => compareReadback(p, { ...r, dimensions: [1e-7, 1e-7, 1e-7] }), /dimensions/);
  assert.throws(() => compareReadback(p, { ...r, bounds: { min: [-5e-8, -5e-8, -5e-8], max: [5e-8, 5e-8, 5e-8] } }), /minimum, maximum/);
});
