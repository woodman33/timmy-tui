/**
 * Round R20 (the arsenal order, 2026-12-01): the tools Timmy already routes, ships with or names that no other registry
 * lists, as two more registries for the integration catalog (src/capabilities/catalog.ts):
 *
 *   arsenal    this file: a program a Timmy command already launches (/agent's Claude Code, Codex and Qwen Code; timmy mcp's
 *              mcpc, mcpsnoop, mcp-probe and apisnip; the lane multiplexers; the agent's own tools), a package Timmy ships
 *              with (tldraw, Rive, cmcp), an export Timmy writes (Remotion, a site for Instatic and Paper, an asciinema
 *              cast), a service an existing module reads (Clerk, Tailscale, Trigger.dev, Composio, Daytona), and the
 *              names that are on the roster but that nothing in this Timmy runs (kept visible as listed only)
 *   runtimes   src/runtime/profiles.ts: the harness profiles `timmy runtimes list` prints that no other registry names
 *
 * The same rules as every catalog entry. Each fact is read from a file, the PATH, a setting's presence or this project's
 * receipts; nothing is run and nothing is contacted. A key is reported as set or not, never shown; a path is never shown.
 * A tool is callable only when a module in this tree starts one of its operations: a name with no such module is
 * metadata only, whatever is installed. Every `adapter` below is a file in this tree and every `how` is a command that
 * file implements (tests/arsenal.test.ts checks the files; the commands were read from them, not exercised by this page).
 *
 * What is deliberately absent: anything another registry already lists (the lanes, the native engines, the providers, the
 * vision adapters), private machines and addresses, and roster names whose program or route is not recorded in this tree.
 */
import { AGENTS, agentBin, type AgentName } from '../code-agents/index.js';
import { identityConfig } from '../companion/identity/config.js';
import { MCPC_PIN, resolveMcpc } from '../mcp/mcpc.js';
import { createDefaultRuntimeRegistry } from '../runtime/profiles.js';
import { TLDRAW_VERSION } from '../studio/config.js';
import { OPEN_DESIGN_MCP } from '../utils/mcpstdio.js';
import type { CatalogEntry, CatalogFact, CatalogKind, CatalogOperation, OperationWhere } from './catalog.js';
import type { PurposeId } from './purpose.js';

type Env = Record<string, string | undefined>;

export const ARSENAL_FILE = 'src/capabilities/arsenal.ts';
export const RUNTIMES_FILE = 'src/runtime/profiles.ts';
const WHICH = 'whichOnPath (src/capabilities/live.ts)';
const PACKAGED = 'packagedPath (src/utils/asset-dirs.ts)';

/** What the arsenal may read: the environment's names, the PATH, files, this Timmy's own package, this project's receipts. */
export interface ArsenalContext {
  env: Env;
  /** the user's home folder (an interpreter under it is found, never shown) */
  home: string;
  /** where a program is on the PATH, or null; nothing is run */
  which: (program: string) => string | null;
  /** whether a file or folder is on this computer (an application's helper, an interpreter a variable names) */
  exists: (path: string) => boolean;
  /** whether a file is inside this Timmy's own package (a script, a document) */
  packaged: (rel: string) => boolean;
  /** the version of a package Timmy ships with, read from its package.json, or null */
  version: (pkg: string) => string | null;
  /** this project's receipts on the runs stream (read lazily; a store elsewhere is not read) */
  chain: () => Array<{ via?: string; status?: string; hash?: string }>;
}

interface Found { ok: boolean | null; words: string; source: string }
type Finder = (c: ArsenalContext) => Found;

export interface ArsenalTool {
  id: string;
  name: string;
  kind: CatalogKind;
  purpose: PurposeId;
  /** one plain line: what it is for in Timmy */
  what: string;
  /** how Timmy can tell it is here */
  find: Finder;
  /** whether its key, setting or sign-in is set (the default: none of Timmy's is needed) */
  configured?: Finder;
  /** the file in this tree that starts it; absent: listed only */
  adapter?: string;
  /** what the adapter does with it, in a few words (shown beside the file) */
  adapterNote?: string;
  operations?: CatalogOperation[];
  /** how to get it, or why nothing runs it: shown while it is not callable */
  setup?: string;
  /** a callable fact the general rule cannot give (a hosted server reached through another tool's sessions) */
  callable?: Finder;
  /** a receipt reading the general rule cannot give */
  verified?: Finder;
  /** the same tool as another registry names it */
  alsoIn?: { registry: 'runtimes'; id: string; file: string };
}

const set = (v: string | undefined): boolean => typeof v === 'string' && v.trim() !== '';

// ── finders (each reads; none runs) ─────────────────────────────────────────────────────────────────────────────────────

const onPath = (...programs: string[]): Finder => (c) => {
  const hit = programs.find((p) => c.which(p));
  return hit
    ? { ok: true, words: `${hit} is on this computer’s PATH (nothing was run)`, source: WHICH }
    : { ok: false, words: `${programs.join(' or ')} is not on this computer’s PATH`, source: WHICH };
};
const bundled = (pkg: string): Finder => (c) => {
  const v = c.version(pkg);
  return v
    ? { ok: true, words: `${pkg} ${v} ships with this Timmy`, source: PACKAGED }
    : { ok: false, words: `${pkg} is not in this Timmy’s own node_modules`, source: PACKAGED };
};
const builtIn = (what: string): Finder => () => ({ ok: true, words: `part of Timmy: ${what}`, source: ARSENAL_FILE });
const inBuild = (...files: string[]): Finder => (c) => {
  const missing = files.filter((f) => !c.packaged(f));
  return missing.length
    ? { ok: false, words: `not in this build: ${missing.join(', ')}`, source: PACKAGED }
    : { ok: true, words: `in this build: ${files.join(', ')}`, source: PACKAGED };
};
const hosted: Finder = () => ({ ok: null, words: 'a hosted service: nothing to install', source: ARSENAL_FILE });
const notChecked = (why: string): Finder => () => ({ ok: null, words: `not checked: ${why}`, source: ARSENAL_FILE });
/** An interpreter or checkout an environment variable names: found when the variable is set and its path is here. */
const namedBy = (name: string, what: string): Finder => (c) => {
  const v = c.env[name];
  if (!set(v)) return { ok: false, words: `${name} is not set`, source: ARSENAL_FILE };
  return c.exists(v!.trim())
    ? { ok: true, words: `${what} that ${name} names is here (its path is not shown; nothing was run)`, source: ARSENAL_FILE }
    : { ok: false, words: `${name} is set, but nothing is at the path it names`, source: ARSENAL_FILE };
};

const noKey: Finder = () => ({ ok: true, words: 'no key or sign-in of Timmy’s is needed', source: ARSENAL_FILE });
const ownSignIn = (words: string): Finder => () => ({ ok: null, words, source: ARSENAL_FILE });
const keySet = (...names: string[]): Finder => (c) => {
  const have = names.filter((n) => set(c.env[n]));
  return have.length
    ? { ok: true, words: `set: ${have.join(', ')} (values never shown)`, source: ARSENAL_FILE }
    : { ok: false, words: `not set: ${names.join(' or ')}`, source: ARSENAL_FILE };
};

const op = (id: string, label: string, where: OperationWhere[], how: string): CatalogOperation => ({ id, label, where, how });
const T: OperationWhere[] = ['terminal'];
const CHAT: OperationWhere[] = ['page', 'terminal'];

// ── /agent's code agents (src/code-agents/index.ts) that no other registry names ────────────────────────────────────────

const AGENT_SETUP: Record<'claude' | 'codex' | 'qwen', string> = {
  claude: 'brew install --cask claude-code',
  codex: 'brew install --cask codex (or npm install -g @openai/codex)',
  qwen: 'brew install qwen-code (or npm install -g @qwen-code/qwen-code)',
};
const agentFound = (name: AgentName): Finder => (c) => {
  const info = AGENTS[name];
  const override = set(c.env[info.binEnv]);
  // exactly what /agent would run: its override, else the program by its own name on the PATH
  const bin = agentBin(name, c.env, c.which);
  if (!bin) return { ok: false, words: `${info.bin} is not on this computer’s PATH`, source: WHICH };
  return { ok: true, words: override ? `the program ${info.binEnv} names (its path is not shown; nothing was run)` : `${info.bin} is on this computer’s PATH (nothing was run)`, source: override ? ARSENAL_FILE : WHICH };
};
const agentTool = (name: 'claude' | 'codex' | 'qwen', what: string, configured: Finder, operations: CatalogOperation[], alsoIn?: ArsenalTool['alsoIn']): ArsenalTool => ({
  id: name, name: AGENTS[name].title, kind: 'harness', purpose: 'agents', what, find: agentFound(name), configured,
  adapter: 'src/code-agents/index.ts', adapterNote: 'a job on a copy of the project, through /agent',
  operations, setup: AGENT_SETUP[name], ...(alsoIn ? { alsoIn } : {}),
});

// ── the registry ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The Cloudflare API MCP server's address, as Cloudflare's documentation gives it (developers.cloudflare.com, MCP servers for Cloudflare). */
export const CLOUDFLARE_MCP_URL = 'https://mcp.cloudflare.com/mcp';
/** src/recipes/index.ts PYTHON_SETUP, kept in step by tests/arsenal.test.ts (that module is not imported here: it starts jobs). */
export const CADQUERY_SETUP = 'set TIMMY_CADQUERY_PYTHON to the absolute path of a Python with CadQuery and Open3D';

const mcpcFound: Finder = (c) => {
  const { launcher, pinned } = resolveMcpc(c.env as NodeJS.ProcessEnv);
  // an override may be a path: it is looked for where it says, and never shown
  const here = launcher[0].includes('/') ? c.exists(launcher[0]) : Boolean(c.which(launcher[0]));
  if (pinned) {
    return here
      ? { ok: true, words: `npx is on PATH: it fetches @apify/mcpc@${MCPC_PIN} on first use (nothing was fetched or run to read this)`, source: WHICH }
      : { ok: false, words: 'npx is not on this computer’s PATH', source: WHICH };
  }
  return here
    ? { ok: true, words: 'the launcher TIMMY_MCPC (or WIRE_MCPC) names is here (its command is not shown; nothing was run)', source: 'resolveMcpc (src/mcp/mcpc.ts)' }
    : { ok: false, words: 'the launcher TIMMY_MCPC (or WIRE_MCPC) names was not found', source: 'resolveMcpc (src/mcp/mcpc.ts)' };
};
const mcpcVerified: Finder = (c) => {
  let ok = 0; let all = 0; let newest = '';
  try { for (const r of c.chain()) { if (typeof r.via === 'string' && r.via.startsWith('mcpc@')) { all += 1; if (r.status === 'ok') { ok += 1; newest = r.hash ?? newest; } } } } catch { /* no chain here */ }
  if (ok) return { ok: true, words: `${ok} ok call${ok === 1 ? '' : 's'} sealed through mcpc in this project${newest ? ` (newest ${newest.replace(/^sha256[:_]/, '').slice(0, 8)})` : ''}`, source: 'readChain (src/utils/receipts.ts)' };
  return { ok: all ? false : null, words: all ? `${all} call${all === 1 ? '' : 's'} sealed through mcpc in this project, none ok` : 'no mcpc call is sealed in this project’s receipts (a call sealed in another store is not read here)', source: 'readChain (src/utils/receipts.ts)' };
};

export const ARSENAL: readonly ArsenalTool[] = [
  // ── agents and harnesses ──
  agentTool('claude', 'Anthropic’s coding agent, run as a Timmy job on a copy of the project.',
    ownSignIn('its own sign-in is not checked here; a run is on your account and waits for --paid'),
    [op('agent', 'Run a task on a copy of the project', T, '/agent claude --paid <task> in the REPL (a job, on your account: it costs money)')]),
  agentTool('codex', 'OpenAI’s coding agent, run as a Timmy job: on your account, or on this machine’s Ollama.',
    ownSignIn('its own sign-in is not checked here; a run is on your account and waits for --paid'),
    [op('agent', 'Run a task on a copy of the project', T, '/agent codex --paid <task> in the REPL (a job, on your account: it costs money)'),
      op('agent-local', 'Run it on this machine’s Ollama', T, '/agent codex --local <task> (needs TIMMY_AGENT_MODEL: src/code-agents/codex-local.ts)')]),
  agentTool('qwen', 'Qwen’s coding agent, run as a Timmy job on a local model.',
    ownSignIn('its model endpoint is not checked here: /agent says what is missing before anything starts'),
    [op('agent', 'Run a task on a copy of the project', ['control-room', 'terminal'], 'Control Room, or /agent qwen <task> in the REPL (a job; free on a local endpoint)')],
    { registry: 'runtimes', id: 'qwen-code', file: RUNTIMES_FILE }),

  // ── MCP, CLI and APIs ──
  {
    id: 'mcpc', name: 'mcpc (any MCP server as shell commands)', kind: 'mcp', purpose: 'mcp',
    what: 'A shell MCP client: connect to a server once, then list and call its tools as commands. Each call is sealed as a receipt, and refused when the server’s tool list no longer matches the one Timmy pinned on first sight.',
    find: mcpcFound, adapter: 'src/mcp/mcpc.ts', adapterNote: 'launches mcpc, pins each session’s tool list (src/mcp/tool-pin.ts) and seals each call',
    operations: [
      op('connect', 'Connect to a server and name the session (its tool list is pinned on first sight)', T, 'timmy mcp connect <server|config.json:entry> <@session>'),
      op('tools', 'List a session’s tools (a list that no longer matches its pin is not shown)', T, 'timmy mcp tools <@session>'),
      op('call', 'Call a tool (sealed as a receipt: hashes only; refused when the list changed, or the tool is held)', T, 'timmy mcp call <@session> <tool> [arg:=value ...]'),
      op('grep', 'Search tools across sessions', T, 'timmy mcp grep <pattern>'),
      op('pin', 'Review a session’s pinned tool list against the live one, and accept a change with your approval', T, 'timmy mcp pin <@session> [--accept <token>] [--json]'),
      op('allow', 'Release a held tool (one whose name says it runs code, or one you hold) with your approval', T, 'timmy mcp allow <@session> <tool> [<token>]'),
      op('hold', 'Hold a tool yourself', T, 'timmy mcp hold <@session> <tool>'),
    ],
    setup: 'install Node’s npx (mcpc is fetched by it), or point TIMMY_MCPC at another launcher',
    verified: mcpcVerified,
  },
  {
    id: 'cloudflare-mcp', name: 'Cloudflare connector (API MCP server)', kind: 'mcp', purpose: 'mcp',
    what: 'Cloudflare’s own hosted MCP server: what is deployed on an account, read through its API after Cloudflare’s sign-in.',
    find: hosted, configured: ownSignIn('Cloudflare’s sign-in happens in mcpc’s own session; it is not read here'),
    adapter: 'src/mcp/mcpc.ts', adapterNote: 'reached as an mcpc session',
    operations: [
      op('connect', 'Connect it once (Cloudflare’s sign-in opens in your browser)', T, `timmy mcp connect ${CLOUDFLARE_MCP_URL} @cloudflare`),
      op('tools', 'List its tools', T, 'timmy mcp tools @cloudflare'),
      op('call', 'Call one (sealed as a receipt)', T, 'timmy mcp call @cloudflare <tool> [arg:=value ...]'),
    ],
    setup: `connect it once: timmy mcp connect ${CLOUDFLARE_MCP_URL} @cloudflare (not exercised by this page)`,
    callable: (c) => (mcpcFound(c).ok
      ? { ok: null, words: 'not known on this page: it can be called once `timmy mcp sessions` lists a session for it', source: ARSENAL_FILE }
      : { ok: false, words: 'mcpc’s launcher is not on this computer’s PATH', source: WHICH }),
  },
  {
    id: 'mcpsnoop', name: 'mcpsnoop (MCP traffic)', kind: 'mcp', purpose: 'mcp',
    what: 'Watches an MCP session’s traffic: requests, results, latency and hung calls. It inspects; it never acts.',
    find: onPath('mcpsnoop'), adapter: 'scripts/timmy-mcp.ts', adapterNote: 'hands the terminal to it',
    operations: [op('inspect', 'Watch a session’s traffic', T, 'timmy mcp inspect [args]')],
    setup: 'brew install mcpsnoop',
  },
  {
    id: 'mcp-probe', name: 'mcp-probe (protocol debugger)', kind: 'mcp', purpose: 'mcp',
    what: 'Steps a live MCP session: handshakes, tool calls and results. It inspects; it never acts.',
    find: onPath('mcp-probe', 'mcp-cli'), adapter: 'scripts/timmy-mcp.ts', adapterNote: 'hands the terminal to it',
    operations: [op('probe', 'Step a live session', T, 'timmy mcp probe [args]')],
    setup: 'install mcp-probe (cargo’s mcp-cli is used when it is the one on PATH)',
  },
  {
    id: 'apisnip', name: 'apisnip (OpenAPI trimmer)', kind: 'tool', purpose: 'mcp',
    what: 'Trims an OpenAPI document to the operations you serve. Interactive: it has no headless mode, so no route ingests through it.',
    find: onPath('apisnip'), adapter: 'scripts/timmy-mcp.ts', adapterNote: 'hands the terminal to it',
    operations: [op('snip', 'Trim a spec by hand', T, 'timmy mcp snip [args]')],
    setup: 'cargo install apisnip',
  },
  {
    id: 'cmcp', name: 'cmcp bridge (client-side tool execution)', kind: 'mcp', purpose: 'mcp',
    what: 'An MCP server whose tool calls are executed on the client side, by passing each one to Timmy’s own MCP server.',
    find: bundled('@mcpc-tech/cmcp'), adapter: 'src/mcp/cmcp-bridge.ts', adapterNote: 'a stdio server in front of src/mcp/server.ts',
    operations: [op('serve', 'Serve the bridge over stdio', T, 'npm run cmcp, in a source checkout')],
  },
  {
    id: 'composio', name: 'Composio', kind: 'connector', purpose: 'mcp',
    what: 'A hosted hub of app connections. This Timmy lists the connections; the rest is not built.',
    find: hosted, configured: keySet('COMPOSIO_API_KEY'), adapter: 'src/agent/tools.ts', adapterNote: 'the agent’s manage_composio_integrations tool',
    operations: [op('manage_composio_integrations', 'List its connections', CHAT, 'a Chat turn: the agent’s manage_composio_integrations tool')],
    setup: 'set COMPOSIO_API_KEY',
  },
  {
    id: 'clyanything', name: 'CLI-Anything (clyanything)', kind: 'tool', purpose: 'mcp',
    what: 'Turns a web surface into a command line. Named as an ingest mode Timmy does not have (src/mcp/inspector.ts).',
    find: onPath('clyanything'), setup: 'no Timmy route runs it, installed or not',
  },
  {
    id: 'bindpuppet', name: 'bindpuppet', kind: 'tool', purpose: 'mcp',
    what: 'The reverse of cmcp among the MCP and CLI routes. Named in src/forge/stubs.ts as a route the forge does not use.',
    find: notChecked('its program name is not recorded in this tree'), setup: 'no Timmy route runs it',
  },

  // ── design, motion and video ──
  {
    id: 'tldraw', name: 'tldraw SDK (the Workspace canvas)', kind: 'tool', purpose: 'media',
    what: 'The canvas under Workspace and the app’s boards, at one pinned version.',
    find: (c) => { const v = c.version('tldraw'); return v ? { ok: true, words: `tldraw ${v} ships with this Timmy${v === TLDRAW_VERSION ? '' : ` (the pinned version is ${TLDRAW_VERSION})`}`, source: PACKAGED } : { ok: false, words: 'tldraw is not in this Timmy’s own node_modules', source: PACKAGED }; },
    configured: (c) => (set(c.env.TLDRAW_LICENSE_KEY)
      ? { ok: true, words: 'TLDRAW_LICENSE_KEY is set for this project’s scope (never shown; the SDK’s own readout is on the Canvas card)', source: 'studioConfig (src/studio/config.ts)' }
      : { ok: null, words: 'TLDRAW_LICENSE_KEY is not set for this project’s scope: the canvas still runs, and the SDK says so in its own words', source: 'studioConfig (src/studio/config.ts)' }),
    adapter: 'src/studio/config.ts', adapterNote: 'the pinned version and the license setting; the page itself is the app’s Workspace',
    operations: [op('open', 'Open the Workspace canvas', ['page'], 'Workspace in the menu')],
  },
  {
    id: 'rive', name: 'Rive runtime', kind: 'tool', purpose: 'media',
    what: 'Draws the app’s animated faces from its .riv file: the agent’s activity, a provider’s connection, an action’s state.',
    find: bundled('@rive-app/canvas'), adapter: 'src/companion/client/rive-bindings.js', adapterNote: 'the faces, fed by the backend’s own events',
    operations: [op('faces', 'Show the agent’s activity and each provider’s state', ['page'], 'Chat and Models & accounts: a face shows only what the backend’s events say')],
  },
  {
    id: 'open-design', name: 'Open Design (MCP)', kind: 'mcp', purpose: 'media',
    what: 'Runs a queued design generation through the Open Design application’s own MCP server, headless.',
    find: (c) => (c.exists(OPEN_DESIGN_MCP.command)
      ? { ok: true, words: 'its helper is here (OD_MCP_COMMAND, or the Applications folder; its path is not shown; nothing was run)', source: 'OPEN_DESIGN_MCP (src/utils/mcpstdio.ts)' }
      : { ok: false, words: 'not found: the Open Design application (or set OD_MCP_COMMAND)', source: 'OPEN_DESIGN_MCP (src/utils/mcpstdio.ts)' }),
    adapter: 'src/utils/designrunner.ts', adapterNote: 'a stdio MCP session with the application',
    operations: [op('list', 'List the queued design generations', T, 'timmy design list'), op('run', 'Run one', T, 'timmy design run <id>')],
    setup: 'install the Open Design application, or set OD_MCP_COMMAND',
  },
  {
    id: 'remotion', name: 'Remotion (scaffold export)', kind: 'tool', purpose: 'media',
    what: 'Exports a Slate project as a Remotion composition scaffold. Timmy writes the files; rendering them is Remotion’s own step.',
    find: builtIn('the export writes the scaffold; Remotion itself is not run'), adapter: 'src/utils/slash-commands.ts', adapterNote: '/remotion',
    operations: [op('export', 'Export a Slate project as a Remotion scaffold', T, '/remotion <project> in the REPL')],
  },
  {
    id: 'site-export', name: 'Site export (for Instatic and Paper)', kind: 'tool', purpose: 'media',
    what: 'Renders a Slate project into an HTML site folder that Instatic or Paper opens for production.',
    find: builtIn('the export writes the site folder; neither application is run'), adapter: 'src/utils/projects.ts', adapterNote: '/publish',
    operations: [op('publish', 'Render a Slate project into an HTML site', T, '/publish <project> in the REPL')],
  },
  {
    id: 'otio', name: 'OpenTimelineIO (timeline emit)', kind: 'tool', purpose: 'media',
    what: 'Assembles generation receipts into an OpenTimelineIO timeline, after CUE checks the spec.',
    find: (c) => {
      const named = c.env.TIMMY_OTIO_PYTHON;
      const python = set(named) ? c.exists(named!.trim()) : c.exists(`${c.home}/.local/share/uv/tools/opentimelineio/bin/python`);
      const cue = Boolean(c.which('cue'));
      if (python && cue) return { ok: true, words: `its Python is here (${set(named) ? 'TIMMY_OTIO_PYTHON' : 'uv’s tools folder'}; its path is not shown) and cue is on PATH; nothing was run`, source: 'otioPython (src/forge/timeline.ts)' };
      return { ok: false, words: [python ? '' : 'no Python with OpenTimelineIO was found (TIMMY_OTIO_PYTHON, or uv’s tools folder)', cue ? '' : 'cue is not on PATH'].filter(Boolean).join('; '), source: 'otioPython (src/forge/timeline.ts)' };
    },
    adapter: 'src/forge/timeline.ts', adapterNote: 'timeline emit',
    operations: [op('emit', 'Emit a timeline from generation receipts', T, 'timmy timeline emit')],
    setup: 'uv tool install opentimelineio (or set TIMMY_OTIO_PYTHON), and install cue',
  },
  {
    id: 'demo-cast', name: 'Demo recorder (asciinema cast)', kind: 'tool', purpose: 'media',
    what: 'Records the scripted demo on placeholder data as an asciinema cast; agg makes its GIF and ffmpeg its MP4.',
    find: builtIn('Timmy writes the cast itself; the GIF needs agg and the MP4 needs ffmpeg'), adapter: 'src/demo/cast.ts', adapterNote: 'a scripted, replayable session',
    operations: [op('demo', 'Record the scripted demo', T, 'timmy demo, in a source checkout')],
  },

  // ── vision and spatial, and 3D ──
  {
    id: 'spline-hana', name: 'Spline and Hana (saved MCP envelopes)', kind: 'vision', purpose: 'vision',
    what: 'Reads bounded spatial facts from an envelope already saved from Spline’s or Hana’s MCP. It does not drive either application.',
    find: builtIn('the reader is Timmy’s; neither application is contacted'), adapter: 'src/vision/spatial/model-cli.ts', adapterNote: 'timmy vision spatial models',
    operations: [op('context', 'Read spatial facts from a saved envelope', T, 'timmy vision spatial models context <source> --kind spline|hana')],
  },
  {
    id: 'cadquery-recipe', name: 'CadQuery recipe (enclosure tray)', kind: 'tool', purpose: 'make3d',
    what: 'Builds the parametric tray in CadQuery as a durable job, reads the STEP and STL back, and copies the verified exports into the project.',
    find: namedBy('TIMMY_CADQUERY_PYTHON', 'the Python'), adapter: 'src/recipes/index.ts', adapterNote: '/recipe and the agent’s run_recipe',
    operations: [op('recipe', 'Build the tray and read it back', CHAT, '/recipe in the REPL, or the agent’s run_recipe in a Chat turn')],
    setup: CADQUERY_SETUP,
  },
  {
    id: 'build123d', name: 'build123d', kind: 'tool', purpose: 'make3d',
    what: 'A Python CAD library. 3D Model Studio is handed STUDIO_BUILD123D_PYTHON when it is set; no Timmy command runs build123d itself.',
    find: notChecked('a Python package: its interpreter is the mini app’s to find'),
    configured: (c) => (set(c.env.STUDIO_BUILD123D_PYTHON) ? { ok: true, words: 'set: STUDIO_BUILD123D_PYTHON (its path is not shown)', source: 'src/companion/miniapps/registry.ts' } : { ok: false, words: 'not set: STUDIO_BUILD123D_PYTHON', source: 'src/companion/miniapps/registry.ts' }),
    setup: 'no Timmy command runs it',
  },
  { id: 'plasticity', name: 'Plasticity', kind: 'native', purpose: 'make3d', what: 'A direct-modelling CAD application. On the roster; nothing in this Timmy drives it.', find: notChecked('no finder for it is recorded in this tree'), setup: 'no Timmy route drives it' },
  { id: 'omma', name: 'Omma', kind: 'tool', purpose: 'make3d', what: 'A generator for first-draft 3D and sites. On the roster; nothing in this Timmy reaches it.', find: notChecked('no finder for it is recorded in this tree'), setup: 'no Timmy route reaches it' },

  // ── workflows, terminal and runners ──
  {
    id: 'tmux', name: 'tmux (lane panes)', kind: 'tool', purpose: 'run',
    what: 'Holds each lane’s program in a pane, on a tmux server of Timmy’s own, started only when you ask.',
    find: onPath('tmux'), adapter: 'src/utils/dispatch.ts', adapterNote: 'the lane multiplexer',
    operations: [op('lanes', 'Start the lanes in panes', T, 'timmy watch --lanes'), op('dispatch', 'Dispatch a task into a lane', T, '/lanes dispatch <lane> in the REPL')],
    setup: 'brew install tmux',
  },
  {
    id: 'zellij', name: 'zellij (lane panes)', kind: 'tool', purpose: 'run',
    what: 'The same lane panes, held by zellij instead of tmux.',
    find: onPath('zellij'), adapter: 'src/agent/core.ts', adapterNote: 'ZellijManager',
    operations: [op('lanes', 'Start the lanes in zellij panes', T, 'TIMMY_MULTIPLEXER=zellij timmy watch --lanes')],
    setup: 'install zellij',
  },
  {
    id: 'carbonyl', name: 'carbonyl (browser in a pane)', kind: 'tool', purpose: 'run',
    what: 'A real browser drawn inside a terminal pane, for a page beside the lanes.',
    find: onPath('carbonyl'), adapter: 'src/agent/core.ts', adapterNote: 'addBrowserPane',
    operations: [op('browse', 'Open a page in a pane', T, 'the terminal UI’s Browse panel; /publish opens its site in one')],
    setup: 'install carbonyl so it is on PATH',
  },
  {
    id: 'agent-browser', name: 'agent-browser (drives Chrome)', kind: 'tool', purpose: 'run',
    what: 'Lets the agent open a Chrome session, read a snapshot, click and take a screenshot.',
    find: onPath('agent-browser'), adapter: 'src/agent/tools.ts', adapterNote: 'the agent’s browser tools',
    operations: [op('browser_launch_cdp', 'Drive a browser from a Chat turn', CHAT, 'a Chat turn: browser_launch_cdp, browser_get_snapshot, browser_click_element, browser_take_screenshot')],
    setup: 'brew install agent-browser, then agent-browser install',
  },
  {
    id: 'oha', name: 'oha (load test)', kind: 'tool', purpose: 'run',
    what: 'Sends a burst of requests at an address and reports the latencies. The agent asks before it starts.',
    find: onPath('oha'), adapter: 'src/agent/tools.ts', adapterNote: 'the agent’s stress_test_endpoint tool',
    operations: [op('stress_test_endpoint', 'Load-test an address from a Chat turn', CHAT, 'a Chat turn: stress_test_endpoint (it asks first)')],
    setup: 'brew install oha',
  },
  {
    id: 'trigger', name: 'Trigger.dev jobs', kind: 'tool', purpose: 'run',
    what: 'Starts a background job on Trigger.dev from a Chat turn.',
    find: hosted, configured: keySet('TRIGGER_SECRET_KEY'), adapter: 'src/agent/tools.ts', adapterNote: 'the agent’s trigger_background_workflow tool',
    operations: [op('trigger_background_workflow', 'Start a background job', CHAT, 'a Chat turn: trigger_background_workflow')],
    setup: 'set TRIGGER_SECRET_KEY',
  },
  {
    id: 'daytona', name: 'Daytona workspaces', kind: 'tool', purpose: 'run',
    what: 'Runs a shell command in a Daytona workspace instead of on this machine. Without its key the same tool runs here, and says so.',
    find: hosted, configured: keySet('DAYTONA_API_KEY'), adapter: 'src/agent/tools.ts', adapterNote: 'the agent’s run_in_daytona_workspace tool',
    operations: [op('run_in_daytona_workspace', 'Run a command in a workspace', CHAT, 'a Chat turn: run_in_daytona_workspace (it asks first)')],
    setup: 'set DAYTONA_API_KEY',
  },
  {
    id: 'jbone', name: 'jbone (a few words to a plan)', kind: 'tool', purpose: 'run',
    what: 'Matches a short phrase against the plan templates and, once you confirm, arms the dispatch.',
    find: builtIn('the resolver is Timmy’s own'), adapter: 'src/jbone/resolver.ts', adapterNote: 'timmy do',
    operations: [op('do', 'Resolve a phrase to a plan', T, 'timmy do "<phrase>"')],
  },
  { id: 'jbang', name: 'JBang', kind: 'tool', purpose: 'run', what: 'Runs Java sources as scripts. On the roster; no Timmy command runs it.', find: onPath('jbang'), setup: 'no Timmy command runs it' },

  // ── cloud, data and services ──
  {
    id: 'clerk', name: 'Clerk (account sign-in)', kind: 'provider', purpose: 'cloud',
    what: 'Timmy’s identity provider: who is signed in, with each session verified by the companion.',
    find: hosted,
    configured: (c) => { const cfg = identityConfig(c.env); return cfg.configured ? { ok: true, words: 'its publishable key and a verifier are set (values never shown)', source: 'identityConfig (src/companion/identity/config.ts)' } : { ok: false, words: `missing ${cfg.needs.join(', ')}`, source: 'identityConfig (src/companion/identity/config.ts)' }; },
    adapter: 'src/companion/identity/config.ts', adapterNote: 'read by the companion’s GET /api/identity',
    operations: [op('sign-in', 'Sign in to this Timmy', ['page'], 'the app’s account screen')],
    setup: 'set CLERK_PUBLISHABLE_KEY and CLERK_JWT_KEY (or CLERK_SECRET_KEY)',
  },
  {
    id: 'tailscale', name: 'Tailscale (tailnet peers)', kind: 'tool', purpose: 'cloud',
    what: 'Lists the peers your tailnet reports, read only, for Timmy Connect.',
    find: onPath('tailscale'), adapter: 'src/connect/exec.ts', adapterNote: 'Timmy Connect',
    operations: [op('tailnet', 'List the tailnet’s peers', T, 'timmy connect tailnet (read only; adds nothing)')],
    setup: 'install Tailscale so tailscale is on PATH',
  },
  {
    id: 'wrangler', name: 'Wrangler (Cloudflare Workers CLI)', kind: 'tool', purpose: 'cloud',
    what: 'Runs, deploys and tails a Worker. The checkout’s cf:* package scripts fetch it with npx; no Timmy command runs it.',
    find: (c) => (c.which('wrangler') ? { ok: true, words: 'wrangler is on this computer’s PATH (nothing was run)', source: WHICH } : { ok: false, words: 'wrangler is not on this computer’s PATH (the package scripts fetch it with npx)', source: WHICH }),
    setup: 'no Timmy command runs it: npm run cf:dev, cf:deploy and cf:tail in a source checkout do, and deploying is the operator’s step',
  },
  { id: 'cloudflared', name: 'cloudflared (Cloudflare Tunnel)', kind: 'tool', purpose: 'cloud', what: 'Opens a tunnel from Cloudflare to a local address. On the roster; no Timmy command runs it.', find: onPath('cloudflared'), setup: 'no Timmy command runs it' },
  {
    id: 'agentpass', name: 'AgentPass', kind: 'tool', purpose: 'cloud',
    what: 'A service that lives outside this repository. The terminal’s tools ladder finds its checkout; no Timmy command calls it.',
    find: namedBy('AGENTPASS_REPO_PATH', 'the checkout'), setup: 'set AGENTPASS_REPO_PATH to its checkout; no Timmy command calls it',
  },
  {
    id: 'taskforge', name: 'TaskForge', kind: 'tool', purpose: 'cloud',
    what: 'A service that lives outside this repository. The terminal’s tools ladder checks that its address answers; no Timmy command calls it.',
    find: hosted, configured: keySet('TASKFORGE_API_URL'), setup: 'set TASKFORGE_API_URL to its API; no Timmy command calls it',
  },
  { id: 'airtable', name: 'Airtable', kind: 'provider', purpose: 'cloud', what: 'Named for the Video Breakdown app’s data and notes. The hosted copy keeps it off: no key reaches the app.', find: hosted, configured: ownSignIn('the app’s own sign-in; not read here'), setup: 'no Timmy command reaches it' },

  // @private-begin commerce: what Timmy sells, and the tools it sells with (the public source lists none)
  // ── commerce and email ──
  {
    id: 'timmy-pro', name: 'Timmy Pro (license service)', kind: 'tool', purpose: 'commerce',
    what: 'The paid tier: a Stripe subscription that issues a signed license the terminal verifies offline.',
    find: inBuild('scripts/pro/stripe-setup.mjs', 'scripts/pro/gen-license-keys.mjs', 'docs/PRO.md'),
    setup: 'not in this build: it is on the feat/pro-cli branch (scripts/pro/stripe-setup.mjs, scripts/pro/gen-license-keys.mjs, and docs/PRO.md with a seven-step test-mode walkthrough that costs nothing)',
  },
  { id: 'stripe-cli', name: 'Stripe CLI', kind: 'tool', purpose: 'commerce', what: 'Stripe’s command line, in test mode: Timmy Pro’s walkthrough uses it to rehearse a purchase without money.', find: onPath('stripe'), setup: 'no Timmy command runs it at this revision' },
  {
    id: 'loops', name: 'Loops (email)', kind: 'provider', purpose: 'commerce',
    what: 'Transactional and marketing email, with its own command line. Named for the license-key email; nothing in this Timmy sends through it.',
    find: onPath('loops'),
    configured: (c) => (set(c.env.LOOPS_API_KEY) ? { ok: true, words: 'set: LOOPS_API_KEY (never shown)', source: ARSENAL_FILE } : { ok: null, words: 'LOOPS_API_KEY is not set here; a key kept by `loops auth login` is not read', source: ARSENAL_FILE }),
    setup: 'no Timmy command sends through it (to install its CLI: brew install loops-so/tap/loops)',
  },
  { id: 'whop', name: 'Whop', kind: 'provider', purpose: 'commerce', what: 'A storefront for digital products. Named as an extra door to buy; the Pro service takes Stripe only.', find: hosted, configured: ownSignIn('its own account; not read here'), setup: 'no Timmy command reaches it' },
  { id: 'gumroad', name: 'Gumroad', kind: 'provider', purpose: 'commerce', what: 'A storefront for digital products. Named as an extra door to buy; the Pro service takes Stripe only.', find: hosted, configured: ownSignIn('its own account; not read here'), setup: 'no Timmy command reaches it' },
  // @private-end
];

// ── entries ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

const F = (f: Found): CatalogFact => ({ ok: f.ok, words: f.words, source: f.source });
const NOT_LIVE: CatalogFact = { ok: null, words: 'not observed on this surface: the arsenal reads files, the PATH and settings; it lists nothing live', source: ARSENAL_FILE };

function entryOf(t: ArsenalTool, c: ArsenalContext): CatalogEntry & { purpose: PurposeId; what: string } {
  const installed = t.find(c);
  const configured = (t.configured ?? noKey)(c);
  const operations = t.operations ?? [];
  const routed = Boolean(t.adapter) && operations.length > 0;
  const adapter = t.adapter ? `${t.adapter}${t.adapterNote ? ` (${t.adapterNote})` : ''}` : null;
  // a local program needs to be here; a hosted service needs its key; neither may be known to be missing
  const usable = routed && installed.ok !== false && configured.ok !== false && (installed.ok === true || configured.ok === true);
  const callable: Found = t.callable ? t.callable(c)
    : usable ? { ok: true, words: `through ${adapter}: ${operations.map((o) => `${o.label} (${o.how})`).join('; ')}`, source: ARSENAL_FILE }
      : { ok: false, words: !routed ? 'listed only: no module in this Timmy starts it' : installed.ok === false ? `not installed: ${installed.words}` : `not configured: ${configured.words}`, source: ARSENAL_FILE };
  const sources: CatalogEntry['sources'] = [{ registry: 'arsenal', id: t.id, file: ARSENAL_FILE }];
  if (t.alsoIn) sources.push(t.alsoIn);
  return {
    id: `arsenal:${t.id}`, name: t.name, kind: t.kind, purpose: t.purpose, what: t.what, sources,
    operations: routed ? operations : [],
    adapter: routed ? adapter : null,
    ...(routed ? {} : { metadataOnly: true }),
    setup: callable.ok === true ? null : !routed ? t.setup ?? 'no module in this Timmy starts it' : installed.ok === false ? t.setup ?? installed.words : configured.ok === false ? t.setup ?? configured.words : t.setup ?? null,
    states: {
      researched: { ok: true, words: `named in ${ARSENAL_FILE}`, source: ARSENAL_FILE },
      installed: F(installed), configured: F(configured), discovered: NOT_LIVE, callable: F(callable),
      verified: t.verified ? F(t.verified(c)) : { ok: null, words: 'not matched to receipts on this surface: a run of it is in Runs & receipts', source: ARSENAL_FILE },
    },
  };
}

/** The arsenal's entries, each fact from its own reading. Nothing is run or contacted. */
export function arsenalEntries(c: ArsenalContext): CatalogEntry[] {
  return ARSENAL.map((t) => entryOf(t, c));
}

/** The runtime profiles another catalog entry already stands for (the lane, the code agent or the model it is). */
export const RUNTIMES_COVERED: Readonly<Record<string, string>> = {
  pi: 'inventory:lane:pi', openhands: 'inventory:lane:openhands', opencode: 'inventory:lane:opencode',
  'hermes-agent': 'inventory:lane:hermes', 'qwen-code': 'arsenal:qwen', 'openrouter-agents': 'inventory:model:openrouter',
};

/** The harness profiles `timmy runtimes list` prints that no other entry stands for. The command lists and checks; it runs no task. */
export function runtimeEntries(c: ArsenalContext): CatalogEntry[] {
  return createDefaultRuntimeRegistry().list().filter((d) => !RUNTIMES_COVERED[d.id]).map((d) => {
    const program = d.transport === 'spawn' && d.command ? d.command : null;
    const here = program ? Boolean(c.which(program)) : null;
    const why = `a ${d.maturity} profile: \`timmy runtimes\` lists and checks it; no Timmy command runs a task through it`;
    const entry: CatalogEntry & { purpose: PurposeId; what: string } = {
      id: `runtimes:${d.id}`, name: d.displayName, kind: 'harness', purpose: 'agents',
      what: `A ${d.maturity} ${d.transport === 'spawn' ? 'command-line' : d.transport} harness profile. Timmy can check whether it is ready; it does not run a task through it yet.`,
      sources: [{ registry: 'runtimes', id: d.id, file: RUNTIMES_FILE }],
      operations: [], adapter: null, metadataOnly: true,
      setup: '`timmy runtimes doctor` checks whether it is ready (read only); no Timmy command runs a task through it',
      states: {
        researched: { ok: true, words: `named in ${RUNTIMES_FILE}`, source: RUNTIMES_FILE },
        installed: program
          ? { ok: here, words: here ? `${program} is on this computer’s PATH (nothing was run)` : `${program} is not on this computer’s PATH`, source: WHICH }
          : { ok: null, words: `a ${d.transport} profile: nothing to find on this computer`, source: RUNTIMES_FILE },
        configured: { ok: null, words: 'its own sign-in is not checked here', source: RUNTIMES_FILE },
        discovered: { ok: null, words: 'not observed on this surface: `timmy runtimes doctor` is the check', source: RUNTIMES_FILE },
        callable: { ok: false, words: why, source: RUNTIMES_FILE },
        verified: { ok: null, words: 'no run of it exists to match: nothing runs a task through it', source: RUNTIMES_FILE },
      },
    };
    return entry;
  });
}
