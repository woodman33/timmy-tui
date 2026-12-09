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
import { LANE_RUNNERS } from '../agent/lanes.js';
import { AGENTS } from '../code-agents/index.js';
import { createDefaultRuntimeRegistry } from '../runtime/profiles.js';

export interface HarnessProfile {
  id: string;
  label: string;
  /** the argv that opens it for a person or an agent to type into */
  program: string[];
  /** where this entry came from: one of Timmy's own tables, or a repository that was read */
  evidence: 'lane-table' | 'code-agents' | 'runtime-profile' | 'repository';
  about: string;
}

/** The lane table's coding agents (its engines and API lanes are not sessions to type into). */
const AGENT_LANES = ['opencode', 'hermes', 'pi', 'jcode', 'minds', 'aichat', 'deepagents', 'openhands'] as const;

const READ_FROM_REPOSITORY: HarnessProfile[] = [
  {
    id: 'rig', label: 'rig', program: ['rig'], evidence: 'repository',
    about: 'the rig coding agent (0xPlaygrounds/rig 0.47, MIT): `rig` opens it, `rig -p` answers one prompt, and `rig acp` serves the Agent Client Protocol once its plugin is turned on',
  },
];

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
    add({ id, label: lane.label || id, program: [lane.cmd], evidence: 'lane-table', about: lane.blurb ?? '' });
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
