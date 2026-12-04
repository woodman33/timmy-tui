import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runPi, readPi } from './index.mjs';

test(
  'Pi executes the catalog tool inside workerd and reopens its transcript',
  { timeout: 90000 },
  async (t) => {
    const stateDir = await mkdtemp(join(tmpdir(), 'timmy-pi-do-'));
    t.after(() => rm(stateDir, { recursive: true, force: true }));
    const job = {
      case: 'rive',
      model: 'fixture',
      catalog: { tools: ['rive_verify'] },
    };
    let competingRead;
    const result = await runPi(job, {
      stateDir,
      onRunId(id) {
        competingRead = assert.rejects(readPi(id, { stateDir }), /locked/);
      },
    });
    await competingRead;
    assert.equal(result.toolCalls, 1);
    assert.deepEqual(JSON.parse(result.output), job);
    assert.deepEqual(await readPi(result.runId, { stateDir }), result);
    await assert.rejects(readPi('../outside', { stateDir }), /Invalid/);
  },
);
