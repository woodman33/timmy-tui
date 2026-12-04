import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';

// Machine-local executable and checkout paths; the pack never persists provider credentials.
export function loadKitConfig() {
  const file = join(
    process.env.XDG_CONFIG_HOME || join(homedir(), '.config'),
    'timmy',
    'agent-kit.json',
  );
  if (!existsSync(file)) return;
  const config = JSON.parse(readFileSync(file, 'utf8'));
  if (config.localModel && !process.env.TIMMY_KIT_LOCAL_MODEL)
    process.env.TIMMY_KIT_LOCAL_MODEL = config.localModel;
  const entries = {
    python: 'TIMMY_KIT_PYTHON',
    oapiRepo: 'TIMMY_OAPI_REPO',
    sherlock: 'TIMMY_SHERLOCK_BIN',
  };
  for (const [name, key] of Object.entries(entries)) {
    if (config[name] !== undefined && !process.env[key]) {
      if (typeof config[name] !== 'string' || !isAbsolute(config[name]))
        throw new Error('Expected an absolute path for ' + name);
      process.env[key] = config[name];
    }
  }
}
