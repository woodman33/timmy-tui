import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// The same portable worker directory is used by a source checkout and an installed build.
export function kitFile(name: 'kit.mjs' | 'mcp.mjs'): string {
  for (const parent of ['../../', '../../../']) {
    const file = fileURLToPath(new URL(parent + 'workers/agent-kit/' + name, import.meta.url));
    if (existsSync(file)) return file;
  }
  throw new Error('The Timmy Agent Kit worker is missing from this installation.');
}
