/**
 * Round R23 (the operator's order of 2026-12-09: the chat "controlling the many harnesses"): the chat agent's session
 * tools. A session is one long-lived program (a harness, a shell) the session service holds (src/session/service.ts,
 * round R22); these four tools are that service called as an AGENT, so every rule is the service's own and nothing is
 * decided here:
 *
 *   - the agent sees and uses only sessions a person opened to agents (the Master page's + with "agents may use it",
 *     or `timmy session open --allow-agents`), for that plan's minutes and up to that plan's sends;
 *   - it cannot open one: that takes a person, or an approval a person minted for the exact plan on Timmy's MCP
 *     (timmy_session_open), so a model's own words never start a program;
 *   - every send, and every refusal, is sealed by the service with the hash and size of what was typed, never the text.
 *
 * NEEDS YOU (src/repl/approvals.ts): session_list and session_wait return facts and nothing of a screen (the wait takes no
 * pattern, so it cannot be asked what a screen says), so they do not ask;
 * session_read sends a terminal's screen to the model and session_send types into a running program, so each asks, and a
 * person may allow it for the rest of the session.
 */
import { tool } from '@openrouter/sdk/lib/tool.js';
import { z } from 'zod/v4';
import { listSessions, readSession, sendToSession, waitSession, type Said } from '../session/service.js';

export interface SessionToolOptions {
  root: () => string;
  /** where the service seals instead of the project's store (tests) */
  storeDir?: string;
}

/** The most of a screen a tool hands the model. */
export const SCREEN_CHARS_MAX = 12_000;

const answer = z.record(z.string(), z.unknown());
const HOW_TO_OPEN = 'A person opens a session to agents on the Master page (+, with "agents may use it"), or with `timmy session open --allow-agents …` in a terminal. An agent cannot open one from the chat.';
const said = (r: Said): Record<string, unknown> => ({ ...r.json, words: r.lines.join('\n').slice(0, 2000) });

export function createSessionTools(o: SessionToolOptions) {
  const opts = () => ({ by: 'agent' as const, ...(o.storeDir ? { storeDir: o.storeDir } : {}) });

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

  return [list, read, send, wait];
}

/** The names, for the surfaces that list the agent's tools. */
export const SESSION_TOOL_NAMES = ['session_list', 'session_read', 'session_send', 'session_wait'] as const;
