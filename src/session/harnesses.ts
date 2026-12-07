// The harnesses a session can start by name (round R22).
//
// Nothing is invented here: the coding agents come from Timmy's own lane table (src/agent/lanes.ts), so a
// harness added there appears here, and one entry (rig) was read from its repository. A program that is not
// in the table is still startable: give its argv after `--`.
import { LANE_RUNNERS } from '../agent/lanes.js';

export interface HarnessProfile {
  id: string;
  label: string;
  /** the argv that opens it for a person or an agent to type into */
  program: string[];
  /** where this entry came from: Timmy's lane table, or a repository that was read */
  evidence: 'lane-table' | 'repository';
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

export function harnessProfiles(): HarnessProfile[] {
  const fromLanes: HarnessProfile[] = [];
  for (const id of AGENT_LANES) {
    const lane = LANE_RUNNERS[id];
    if (!lane || typeof lane.cmd !== 'string' || !lane.cmd) continue;
    fromLanes.push({ id, label: lane.label || id, program: [lane.cmd], evidence: 'lane-table', about: lane.blurb ?? '' });
  }
  return [...fromLanes, ...READ_FROM_REPOSITORY];
}

export const harnessProfile = (id: string): HarnessProfile | undefined => harnessProfiles().find((h) => h.id === id);
