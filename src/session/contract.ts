// The session contract (round R22). The spec is src/session/session.cue; this file mirrors it, and
// tests/session-contract.test.ts fails when the two drift apart.
//
// A session is one long-lived program (a harness, a shell, any CLI) that stays open between Timmy commands:
// open it once, then send to it, read it, wait on it, interrupt it and close it. Timmy's run contract
// (src/runtime) stays what it is: one task per call. Fleets and swarms stay too. Sessions are the piece they lacked.
import { planHashOf } from '../utils/approvals.js';

export const SESSION_SCHEMA = 'timmy.session/1' as const;
/** `via` on every session receipt. */
export const SESSION_VIA = 'timmy-session@1';
/** Exit code of a refusal (an approval missing or wrong, an agent on a person's session, a limit reached). */
export const SESSION_REFUSED_EXIT = 20;

export const ENGINES = ['tmux', 'zellij', 'rmux', 'hc', 'acp', 'acpx', 'cloudroom', 'pi-durable'] as const;
export type EngineId = (typeof ENGINES)[number];

export const CAPABILITIES = [
  'send', 'keys', 'read', 'wait_quiet', 'wait_match', 'wait_exit', 'wait_status',
  'interrupt', 'attach', 'status', 'structured_events', 'approvals', 'resume', 'children',
] as const;
export type Capability = (typeof CAPABILITIES)[number];

export const MODES = ['read_only', 'write'] as const;
export type SessionMode = (typeof MODES)[number];

export const STATES = ['open', 'ended', 'closed', 'lost'] as const;
export type SessionState = (typeof STATES)[number];

export interface EngineInfo {
  id: EngineId;
  label: string;
  /** false: named in the contract only; nothing in this build starts it */
  implemented: boolean;
  /** what it really does; empty for a named-only engine */
  capabilities: Capability[];
  about: string;
}

export const ENGINE_INFO: readonly EngineInfo[] = [
  {
    id: 'tmux', label: 'tmux', implemented: true,
    capabilities: ['send', 'keys', 'read', 'wait_quiet', 'wait_match', 'wait_exit', 'interrupt', 'attach'],
    about: "any program in a terminal on a tmux server of its own, one server per session, never the operator's. It has no status: tmux cannot know what a program is doing, only whether it still runs and whether its screen is quiet. It cannot enforce read_only",
  },
  { id: 'zellij', label: 'zellij', implemented: false, capabilities: [], about: "named only. Timmy's lane monitor already starts lanes on zellij (TIMMY_MULTIPLEXER=zellij); it is not yet behind this contract" },
  { id: 'rmux', label: 'rmux', implemented: false, capabilities: [], about: "named only. Timmy's lane monitor already starts lanes on rmux (TIMMY_MULTIPLEXER=rmux); it is not yet behind this contract" },
  { id: 'hc', label: 'herdr-core', implemented: false, capabilities: [], about: 'named only. Durable terminals over JSON-RPC, with status as the program itself reports it, and parent and child sessions' },
  { id: 'acp', label: 'Agent Client Protocol (SDK)', implemented: false, capabilities: [], about: 'named only. Structured turns, tool calls and permission requests from any harness that speaks the protocol' },
  { id: 'acpx', label: 'Agent Client Protocol (acpx)', implemented: false, capabilities: [], about: 'named only. The same protocol through the acpx command-line client, the way Timmy uses mcpc for MCP' },
  { id: 'cloudroom', label: 'Cloudroom Core', implemented: false, capabilities: [], about: "named only. Timmy's Cloudroom adapter (src/fleet/cloudroom): a session in a sandbox; it is not yet behind this contract" },
  { id: 'pi-durable', label: 'Pi on Durable Objects', implemented: false, capabilities: [], about: 'named only. An agent loop that survives restarts at the edge; anything on this machine still needs a local engine behind a tunnel' },
];

export const engineInfo = (id: string): EngineInfo | undefined => ENGINE_INFO.find((e) => e.id === id);

/** A named endpoint and the model id it knows. Keys are never part of a route. */
export interface ModelRoute { endpoint: string; model: string }

/** What an approval is bound to. */
export interface SessionPlan {
  schema: typeof SESSION_SCHEMA;
  engine: EngineId;
  /** a harness id from the table, or null for a program given as argv */
  harness: string | null;
  /** the argv that is started, as given: never a shell string */
  program: string[];
  /** relative to the project root; '.' is the root */
  cwd: string;
  mode: SessionMode;
  route: ModelRoute | null;
  /** how long an agent may drive it */
  ttl_minutes: number;
  /** how many times an agent may send; 0 = no limit (a person's own session) */
  max_sends: number;
  /** whether callers on Timmy's MCP may use it at all */
  agents: boolean;
  /**
   * Round R24, slice 4: the program was given one task (a note's Branch). `program` then holds the one-task form with its
   * `{task}` word in place; this is the task's size and hash. The text itself goes to the program when it starts and is in
   * no plan, record or receipt.
   */
  task?: { sha256: string; chars: number };
}

/** The most characters a task has (one argv word; the engine's own limit is 4096). */
export const TASK_MAX = 4000;

export const sessionPlanHash = (plan: SessionPlan): string => planHashOf(plan);

export interface SessionRecord {
  schema: typeof SESSION_SCHEMA;
  id: string;
  plan: SessionPlan;
  plan_hash: string;
  opened_at: string;
  opened_by: 'person' | 'agent';
  state: SessionState;
  /** sends made by agents (a person's sends are sealed but not counted against max_sends) */
  sends: number;
  /** how the engine finds it again (for tmux: its own socket name) */
  engine_ref: Record<string, string>;
  /** the program's exit status, once the engine saw it end */
  exit_status?: number | null;
  closed_at?: string;
  /** short ids of the receipts that opened and closed it */
  receipts: { open: string; close?: string };
}

export const SESSION_ID = /^s_[a-z0-9]{8,24}$/;
export const HARNESS_ID = /^[a-z][a-z0-9-]{0,31}$/;

export const TTL_DEFAULT_PERSON = 240;
export const TTL_DEFAULT_AGENT = 60;
export const TTL_MAX = 1440;
export const SENDS_DEFAULT_AGENT = 50;
export const SENDS_MAX = 10000;

/** A word as a person reads it before approving: plain when it is plain, otherwise quoted with every control character,
 * escape sequence and odd space written out, so nothing in a plan can hide or redraw the line it is on. */
export const shown = (word: string): string =>
  /^[A-Za-z0-9_@%+=:,./-]+$/.test(word) ? word : JSON.stringify(word).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
