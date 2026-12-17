/**
 * Round R23 (the operator's order of 2026-12-09: the chat "controlling the many harnesses"): the chat agent's session
 * tools. A session is one long-lived program (a harness, a shell) the session service holds (src/session/service.ts,
 * round R22); these tools are that service called as an AGENT, so every rule is the service's own and nothing is
 * decided here:
 *
 *   - the agent sees and uses only sessions a person opened to agents (the Master page's + with "agents may use it",
 *     or `timmy session open --allow-agents`), for that plan's minutes and up to that plan's sends;
 *   - it cannot open one: that takes a person, or an approval a person minted for the exact plan on Timmy's MCP
 *     (timmy_session_open), so a model's own words never start a program;
 *   - round R24 (slice 2): it may ASK for one (session_propose). The service checks the plan and keeps it; the Master page
 *     shows it as a node a person opens or dismisses. The tool has no code path that starts a program: it waits for what
 *     the person does and answers that. Only a harness of Timmy's table can be asked for, never a program by its words;
 *   - every send, and every refusal, is sealed by the service with the hash and size of what was typed, never the text.
 *
 * NEEDS YOU (src/repl/approvals.ts): session_list and session_wait return facts and nothing of a screen (the wait takes no
 * pattern, so it cannot be asked what a screen says), so they do not ask; session_propose starts nothing and sends nothing
 * (the person's own press on the plan's node is the decision), so it does not ask either;
 * session_read sends a terminal's screen to the model and session_send types into a running program, so each asks, and a
 * person may allow it for the rest of the session.
 */
import { tool } from '@openrouter/sdk/lib/tool.js';
import { z } from 'zod/v4';
import { SENDS_MAX, TTL_MAX } from '../session/contract.js';
import { sessionKeyLookup } from '../setup/home-keys.js';
import { PLAN_NOTE_MAX, listSessions, proposeSession, readSession, sendToSession, waitForPlan, waitSession, type Said } from '../session/service.js';

export interface SessionToolOptions {
  root: () => string;
  /** where the service seals instead of the project's store (tests) */
  storeDir?: string;
  /** the service's options instead of its own (a test's engine, clock and sleep) */
  service?: Pick<import('../session/service.js').SessionOpts, 'engine' | 'env' | 'keys' | 'now' | 'sleep'>;
}

/** How long session_propose waits for the person when it is not told (seconds), and the most it may be told. */
export const PROPOSE_WAIT_S = 90;
export const PROPOSE_WAIT_MAX_S = 120;

/** The most of a screen a tool hands the model. */
export const SCREEN_CHARS_MAX = 12_000;

const answer = z.record(z.string(), z.unknown());
const HOW_TO_OPEN = 'A person opens a session to agents on the Master page (+, with "agents may use it"), or with `timmy session open --allow-agents …` in a terminal. An agent cannot open one from the chat: it can ask for a harness session with session_propose, and the person opens or dismisses that plan on the Master page.';
const said = (r: Said): Record<string, unknown> => ({ ...r.json, words: r.lines.join('\n').slice(0, 2000) });

export function createSessionTools(o: SessionToolOptions) {
  // (round R26) what the agent asks for is checked against the saved keys too: a route whose key was saved on the Models
  // page is not refused as having none (the person still opens it, and the program still gets its route's variables only)
  const opts = () => ({ by: 'agent' as const, ...(o.storeDir ? { storeDir: o.storeDir } : {}), ...(sessionKeyLookup(o.service ?? {}, o.root()) as { keys?: NodeJS.ProcessEnv }), ...(o.service ?? {}) });

  const list = tool({
    name: 'session_list',
    description: "List the harness sessions in the operator's active project that agents may use: long-lived terminal programs (a coding agent such as opencode, pi, hermes or rig, or a shell) a person opened and shared. Each has an id, what runs in it, its model route when one was set, its state (open, ended, closed, lost) and how many sends are left. Sessions a person kept for themselves are counted, not listed.",
    inputSchema: z.object({}),
    outputSchema: answer,
    execute: async () => {
      const r = listSessions(o.root(), opts(), false);
      const all = (r.json.sessions as Array<Record<string, unknown>> | undefined) ?? [];
      const mine = all.filter((s) => s.agents === true);
      return { ok: true, sessions: mine, person_only: all.length - mine.length, how_to_open: HOW_TO_OPEN };
    },
  });

  const read = tool({
    name: 'session_read',
    description: 'Read the screen of a session agents may use: its last lines, as the terminal shows them. The operator is asked first, because the screen is sent to the model. tmux cannot say what the program is doing; read the screen to see.',
    inputSchema: z.object({
      id: z.string().describe('The session id (s_…) from session_list'),
      lines: z.number().int().min(1).max(200).optional().describe('How many of the last lines (default 60)'),
    }),
    outputSchema: answer,
    execute: async ({ id, lines }: { id: string; lines?: number }) => {
      const r = readSession(id, lines ?? 60, o.root(), opts());
      if (r.code !== 0) return said(r);
      const screen = String(r.json.screen ?? '');
      return { ...r.json, screen: screen.length > SCREEN_CHARS_MAX ? screen.slice(-SCREEN_CHARS_MAX) : screen, ...(screen.length > SCREEN_CHARS_MAX ? { truncated: true } : {}) };
    },
  });

  const send = tool({
    name: 'session_send',
    description: 'Type text into a session agents may use, then press Enter (set enter to false to type without it). The operator is asked first. This is how a task is given to the harness in that session; read its screen afterwards to see what it did. Each send counts against the sends the person approved.',
    inputSchema: z.object({
      id: z.string().describe('The session id (s_…) from session_list'),
      text: z.string().min(1).max(16_000).describe('The text to type, exactly'),
      enter: z.boolean().optional().describe('Press Enter after the text (default true)'),
    }),
    outputSchema: answer,
    execute: async ({ id, text, enter }: { id: string; text: string; enter?: boolean }) => said(sendToSession(id, text, enter !== false, o.root(), opts())),
  });

  // No pattern here (the CLI's and the MCP's wait have one): whether a pattern shows is a fact about the screen's text, and
  // the screen is what a person is asked before the model reads. This answers timing only.
  const wait = tool({
    name: 'session_wait',
    description: 'Wait on a session agents may use until its screen has been quiet for a while or its program ends, whichever was asked comes first (at most 60 seconds). Answers which happened and nothing of the screen: read it with session_read.',
    inputSchema: z.object({
      id: z.string().describe('The session id (s_…) from session_list'),
      quiet_ms: z.number().int().min(100).max(60_000).optional().describe('Milliseconds with no change on the screen (default 1500 when exit is not asked)'),
      exit: z.boolean().optional().describe('Wait for the program to end'),
      timeout_s: z.number().int().min(1).max(60).optional().describe('Give up after this many seconds (default 30)'),
    }),
    outputSchema: answer,
    execute: async ({ id, quiet_ms, exit, timeout_s }: { id: string; quiet_ms?: number; exit?: boolean; timeout_s?: number }) =>
      said(await waitSession(id, { ...(quiet_ms !== undefined ? { quietMs: quiet_ms } : {}), ...(exit ? { exit: true } : {}), timeoutS: timeout_s ?? 30 }, o.root(), opts())),
  });

  // Asks, never opens: proposeSession keeps the plan, and this waits for what a person does with it (planOutcome reads the
  // project's own records). A harness id only: a program by its words is a person's to give (the Master page's + -- …).
  const propose = tool({
    name: 'session_propose',
    description: `Ask the operator to open a harness session for you: a coding agent of Timmy's table (for example opencode, pi, hermes, rig, qwen, kimi), in a terminal of its own, that you may then use with session_send, session_wait and session_read. Nothing starts when you call this: the plan appears as a node on the operator's Master page, and only their own press opens it. The call waits for that (up to ${PROPOSE_WAIT_MAX_S} seconds) and answers in state: opened (with the session id), dismissed, or waiting; opened is true only when a session is open. Check session_list first: use a session that is already open to you instead of asking for another. Ask for the fewest minutes and sends the task needs.`,
    inputSchema: z.object({
      harness: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/).describe('The harness id, for example pi or opencode (session_list names how sessions are opened; the Master page lists the harnesses of this build)'),
      route: z.string().max(260).optional().describe('The model route the harness should use, as <endpoint>:<model> (for example ollama:qwen3). Leave it out to let the harness use its own model settings'),
      minutes: z.number().int().min(1).max(TTL_MAX).optional().describe('How many minutes you may drive it (default 60)'),
      sends: z.number().int().min(1).max(SENDS_MAX).optional().describe('How many times you may type into it (default 50)'),
      why: z.string().max(PLAN_NOTE_MAX).optional().describe('One short line the operator reads beside the plan: what you want it for'),
      wait_s: z.number().int().min(0).max(PROPOSE_WAIT_MAX_S).optional().describe(`How long to wait for the operator, in seconds (default ${PROPOSE_WAIT_S}; 0 asks and returns at once)`),
    }),
    outputSchema: answer,
    execute: async ({ harness, route, minutes, sends, why, wait_s }: { harness: string; route?: string; minutes?: number; sends?: number; why?: string; wait_s?: number }) => {
      const asked = proposeSession({ harness, ...(route ? { route } : {}), ...(minutes !== undefined ? { ttl: minutes } : {}), ...(sends !== undefined ? { maxSends: sends } : {}), ...(why ? { note: why } : {}) }, o.root(), opts());
      if (asked.code !== 0) return said(asked);
      const hash = String(asked.json.plan_hash);
      const since = Date.parse(String(asked.json.asked_at));
      const out = await waitForPlan(hash, since, wait_s ?? PROPOSE_WAIT_S, o.root(), opts());
      const plan = { plan_hash: hash, harness, ...(route ? { route } : {}) };
      // (ok: the ASK was made and answered. Whether a session is open is `opened`: a person's no is an answer, not a failed call,
      // and the surfaces that say how a call ended read `ok`.)
      if (out.state === 'opened') return { ok: true, opened: true, state: 'opened', id: out.id, ...plan, words: `The operator opened it: session ${out.id}. Give it its task with session_send, then session_wait and session_read.` };
      if (out.state === 'dismissed') return { ok: true, opened: false, state: 'dismissed', ...plan, words: 'The operator dismissed the plan: nothing was started. Do not ask for the same session again in this turn; say what you would have used it for, or go on without it.' };
      return { ok: true, opened: false, state: 'waiting', ...plan, words: 'Nobody has opened it yet: nothing was started. The plan stays on the Master page for a day. Tell the operator it waits there (the node has Open and Dismiss); after they open it, session_list shows the session.' };
    },
  });

  return [list, read, send, wait, propose];
}

/** The names, for the surfaces that list the agent's tools. */
export const SESSION_TOOL_NAMES = ['session_list', 'session_read', 'session_send', 'session_wait', 'session_propose'] as const;
