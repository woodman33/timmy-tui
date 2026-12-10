// The harnesses a session can start by name (round R22).
//
// Nothing is invented here: the coding agents come from Timmy's own lane table (src/agent/lanes.ts), so a
// harness added there appears here, and one entry (rig) was read from its repository. A program that is not
// in the table is still startable: give its argv after `--`.
//
// Round R23 (the master-screen order): two more of Timmy's own tables are read the same way, so the harnesses the
// operator names can be opened by name. /agent's code agents (src/code-agents: Qwen Code, Claude Code, Codex) and the
// runtime profiles that are started as a program (src/runtime/profiles.ts: Kimi Code, Kilo Code, Cursor, Crush). Each
// entry is the program name that table already records; whether the program is on this machine is what
// `timmy session harnesses` and the Master page say per entry, and none of them was started by this round.
//
// Round R24, slice 4 (the operator's order of 2026-12-09: a note forks into a subagent node run by rig or Pydantic AI's
// deep agent): an entry may also say how the program takes ONE task and ends (`task`). The lane table already records that
// form for its agents (`task: 'pi -p "{task}"'`), so it is read from there; rig's is its README's (`rig -p`), and
// Pydantic AI's deep agent (the pydantic-deep package, read and run once in a sandbox on the library's own test model) is
// a new entry with its own (`pydantic-deep run`). A harness with no such form is opened and typed into, as before.
import { LANE_RUNNERS } from '../agent/lanes.js';
import { AGENTS } from '../code-agents/index.js';
import { createDefaultRuntimeRegistry } from '../runtime/profiles.js';

/** The one word of a one-task argv that stands for the task. It is replaced when the program starts, and only there. */
export const TASK_WORD = '{task}';

export interface HarnessProfile {
  id: string;
  label: string;
  /** the argv that opens it for a person or an agent to type into */
  program: string[];
  /**
   * The argv that gives it one task and lets it end, when one of Timmy's tables or the program's own documentation names
   * it: exactly one word is `{task}`. Absent for a program that is only opened and typed into.
   */
  task?: string[];
  /** where this entry came from: one of Timmy's own tables, or a repository that was read */
  evidence: 'lane-table' | 'code-agents' | 'runtime-profile' | 'repository';
  about: string;
}

/** The lane table's coding agents (its engines and API lanes are not sessions to type into). */
const AGENT_LANES = ['opencode', 'hermes', 'pi', 'jcode', 'minds', 'aichat', 'deepagents', 'openhands'] as const;

const READ_FROM_REPOSITORY: HarnessProfile[] = [
  {
    id: 'rig', label: 'rig', program: ['rig'], task: ['rig', '-p', TASK_WORD], evidence: 'repository',
    about: 'the rig coding agent (0xPlaygrounds/rig 0.47, MIT): `rig` opens it, `rig -p` answers one prompt, and `rig acp` serves the Agent Client Protocol once its plugin is turned on',
  },
  {
    id: 'pydantic-deep', label: 'Pydantic Deep Agents', program: ['pydantic-deep', 'tui'], task: ['pydantic-deep', 'run', TASK_WORD], evidence: 'repository',
    about: 'Pydantic AI\'s deep agent (vstorm-co/pydantic-deepagents, the pydantic-deep package 0.4.2, MIT): `pydantic-deep tui` opens it, `pydantic-deep run "<task>"` runs one task with no person and prints the result; its model, its tools and its subagents are its own configuration (.pydantic-deep/, which it writes in the folder it runs in)',
  },
];

/**
 * A lane's one-task template as an argv, when it is the program, plain words, then the task in quotes
 * (`pi -p "{task}"`): anything else (a shell script, a pipe, a variable) is not an argv and gives none.
 */
export function laneTaskArgv(template: string | undefined, cmd: string): string[] | undefined {
  const m = /^([A-Za-z0-9_.\/-]+)((?: [A-Za-z0-9_.\/=-]+)*) "\{task\}"$/.exec(String(template ?? ''));
  if (!m || m[1] !== cmd) return undefined;
  return [m[1]!, ...m[2]!.split(' ').filter(Boolean), TASK_WORD];
}

/** /agent's code agents that are terminal programs of their own (OpenCode is a lane already; OpenHands there runs through docker). */
const CODE_AGENTS = ['qwen', 'claude', 'codex'] as const;

/** The runtime profiles started as a program that no table above names: the profile's id, then the id a session uses. */
const RUNTIME_PROFILES: ReadonlyArray<readonly [profile: string, id: string]> = [
  ['kimi-code', 'kimi'], ['kilo-code', 'kilo'], ['cursor-local', 'cursor'], ['crush', 'crush'],
];

export function harnessProfiles(): HarnessProfile[] {
  const out: HarnessProfile[] = [];
  const add = (h: HarnessProfile): void => { if (!out.some((x) => x.id === h.id)) out.push(h); };
  for (const id of AGENT_LANES) {
    const lane = LANE_RUNNERS[id];
    if (!lane || typeof lane.cmd !== 'string' || !lane.cmd) continue;
    const task = laneTaskArgv(lane.task, lane.cmd);
    add({ id, label: lane.label || id, program: [lane.cmd], ...(task ? { task } : {}), evidence: 'lane-table', about: lane.blurb ?? '' });
  }
  for (const id of CODE_AGENTS) {
    const a = AGENTS[id];
    if (!a || !a.bin) continue;
    add({ id, label: a.title, program: [a.bin], evidence: 'code-agents', about: `the program /agent ${id} starts for one task (src/code-agents); here it opens for a person or an agent to type into` });
  }
  let profiles: Array<{ id: string; displayName?: string; command?: string; transport?: string; maturity?: string }> = [];
  try { profiles = createDefaultRuntimeRegistry().list(); } catch { profiles = []; }
  for (const [profile, id] of RUNTIME_PROFILES) {
    const d = profiles.find((x) => x.id === profile);
    if (!d || d.transport !== 'spawn' || typeof d.command !== 'string' || !d.command) continue;
    add({ id, label: d.displayName || id, program: [d.command], evidence: 'runtime-profile', about: `a runtime profile of Timmy's (timmy runtimes list: ${profile}, ${d.maturity ?? 'profile'}): the program name is that profile's` });
  }
  for (const h of READ_FROM_REPOSITORY) add(h);
  return out;
}

export const harnessProfile = (id: string): HarnessProfile | undefined => harnessProfiles().find((h) => h.id === id);
