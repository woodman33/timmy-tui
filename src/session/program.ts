// Is a program there to be started (round R22)? Looked up the way `env` will look it up; nothing is started.
import { accessSync, constants, statSync } from 'node:fs';
import { delimiter, isAbsolute, join, resolve } from 'node:path';

const runnable = (file: string): boolean => {
  try { accessSync(file, constants.X_OK); return statSync(file).isFile(); } catch { return false; }
};

/** A command is searched on PATH; a word with a slash is a path, taken from `cwd` when it is not absolute. */
export function programFound(cmd: string, env: NodeJS.ProcessEnv = process.env, cwd: string = process.cwd()): boolean {
  if (!cmd) return false;
  if (cmd.includes('/')) return runnable(isAbsolute(cmd) ? cmd : resolve(cwd, cmd));
  return (env.PATH ?? '').split(delimiter).filter(Boolean).some((dir) => runnable(join(dir, cmd)));
}
