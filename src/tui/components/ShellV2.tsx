import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Text, useInput } from 'ink';
import { spawn, spawnSync } from 'child_process';
import { readdirSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { homedir } from 'os';
import qr from 'qrcode-terminal';
import { shellOnKey, initialShell, TABS, type ShellState } from '../shell-mode.js';
import { ShellFooter, WhichKeyOverlay, LIVE } from './ShellChrome.js';
import { theme } from '../theme.js';
import { receiptEvidence, runEvidence, evidenceLook, type EvidenceState } from '../evidence.js';
import { evidenceGlyph } from '../ui/Evidence.js';
import { readChain, verifyChain, appendReceipt, hashOf, measuredCostUsd, declaredUnknownCostUsd, formatCostUsd, type Receipt } from '../../utils/receipts.js';
import { subscribe } from '../../bus/index.js';
import { listLanes } from '../../utils/dispatch.js';
import { listModelsSync, readNotes, notesPath, type ModelEntry } from '../../models/registry.js';
import { readPolicy, setModel, ADAPTERS } from '../../harness/policy.js';
import { loadConfig } from '../../utils/config.js';
import { dropRoot, SHIPPED_RULES } from '../../drop/index.js';
import { listEscrows, lockEscrow, cancelEscrow, type Escrow } from '../../utils/escrow-engine.js';
import { journeyRows, journeyDoneCount } from '../journey.js';
import { typedLines, runIdOf } from '../chain-views.js';
import * as warroom from '../../harness/warroom.js';
import * as w2 from '../../harness/warroom2.js';
import * as un from '../../harness/uinext.js';
import * as ck from '../../harness/cockpit.js';
import { fitStackAdaptive, capRows, moreLine, foldedLine, wrapText, type StackSpec } from '../utils/rows.js';
import { CommanderClient, edgeToken, type CommanderEvent } from '../../harness/commander.js';
import { Card } from '../ui/Card.js';
import { useAgent } from '../hooks/useAgent.js';
import { useCompanionSync } from '../hooks/useCompanionSync.js';
// R4 (H84): the pairing card shows the browser companion's address with its token (and with --lan its network QR code).
import { companionPairing } from '../../companion/qr.js';
import type { Agent } from '../../agent/core.js';
import { laneOptions } from '../../agent/lane-server.js';
import { NO_MODEL_KEY, providerStatusWords } from '../provider-status.js';
import { siblingProjects, siblingProjectsWords, type SiblingProjects } from '../sibling-projects.js';
import { IntegrationStatus } from './IntegrationStatus.js';
import { integrationCatalog } from '../../vision/integrations/registry.js';
import { VisualToolsPanel, type VisualToolRunState } from './VisualToolsPanel.js';
import { runVisualTool, visualToolsAvailability, visualToolExamples, visualToolsSetup, type VisualOperation } from '../../utils/visual-tools.js';
import { probeDockerServerVersion } from '../../utils/docker-server.js';
import { keyAt, lastFrame, parseMouse } from '../mouse.js';
// R4 (H98): the chat route in the top line, the companion's port when it is not the one asked for, the monitor's /setup and /studio
import { chatRoute } from '../../setup/questions.js';
import { askedCompanionPort, companionPortNote, companionPortShort } from '../../setup/companion-port.js';
import { MONITOR_SETUP_WORDS, MONITOR_STUDIO_WORDS } from '../../setup/surfaces.js';
// R4 (H103): the monitor's chat goes through the one chat session (src/agent/chat-session.ts): the route the setup chose, or
// the refusal and nothing sent; its tools behind the NEEDS YOU box; its commands never sent (src/tui/monitor-chat.ts)
import { chatRouteNow, type RouteNow } from '../../agent/chat-route.js';
import type { ChatSession } from '../../contracts/chat-session.js';
import type { ApprovalRequest, Decision } from '../../repl/approvals.js';
import { readActiveProject } from '../../project/index.js';
import { modelKeySource } from '../../utils/model-key.js';
import { MODEL_TEST, MONITOR_UNKNOWN_WORDS, drawerRows, drawerStatus, flashRows, monitorSlash, needsYouRows, turnFlash, type Tone } from '../monitor-chat.js';

// TUI REDESIGN (spec §01/§02/§03) — IA collapse: nine tabs become four.
// HOME · RUN · CHAIN · LIBRARY. HOME is the journey ladder: seven steps read
// from the chain, next unsealed = the only orange, STATUS from bus/chain
// (off = dim, never red), rails = LATEST PROOF + ACTIVITY (refusals red only),
// header cluster from the bus (chain head, bus liveness, drops, active model).
const COMPANION_PORT = (): number => Number(process.env.TIMMY_LOGS_PORT ?? 4310);

interface BusRow { line: string; refused: boolean; sealed: boolean }

const stamp = (ts: string): string => {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};
const ago = (ts: string): string => {
  const s = Math.max(0, Math.round((Date.now() - new Date(ts).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  return `${Math.floor(s / 3600)}h ago`;
};
// FIX 3 (director): a hash prefix is 8 hex chars everywhere; genesis keeps its name.
const prevLabel8 = (p: string): string => (p.startsWith('genesis') ? 'genesis' : p.slice(7, 15));

// SPEC §08: in CHAT the screen underneath stays visible but dimmed. ink 7 has
// no container-level dim, so pane CONTENT swaps to a muted palette for the
// duration of the CHAT render (Card borders keep their structure colors).
const DIM: typeof theme = {
  ...theme,
  seal: theme.textMuted, warn: theme.textMuted, danger: theme.textMuted,
  textPrimary: theme.textMuted, textSecondary: theme.textMuted,
  // C1a: interaction is white now, so the CHAT underlay must dim it too —
  // every non-ground token recedes to grey-3, focus borders to the line grey
  accent: theme.textMuted, lineFocus: theme.line, structure: theme.textMuted,
  refuse: theme.textMuted, predict: theme.textMuted, generated: theme.textMuted, sealDim: theme.textMuted,
};
let PAL: typeof theme = theme;
/**
 * R4 (H103): the chat drawer's and the NEEDS YOU box's colours, from the law's tokens: a refusal or a failure red (refusals
 * red only), what is read (the title, the answer, the line typed, the box's question) white, the rest the secondary grey.
 */
const toneColor = (tone: Tone): string =>
  tone === 'error' ? theme.danger
    : tone === 'title' || tone === 'needs' || tone === 'input' || tone === 'ai' ? theme.textPrimary
      : tone === 'keys' || tone === 'blank' ? theme.textMuted : theme.textSecondary;

// C1b-2: the state chooses the colour — this is the ONLY projection of an
// evidence state onto a palette (PAL in the panes, theme in the header)
const evColor = (ev: EvidenceState | 'refused', pal: typeof theme = PAL): string =>
  ev === 'refused' ? pal.refuse : ev === 'checked' ? pal.seal : ev === 'inferred' ? pal.generated : ev === 'stale' ? pal.predict : pal.structure;
// warroom-v2-c4m8 picker domains — the swarm schema's enums, in schema order
const TOPOLOGIES = ['fanout', 'fusion', 'relay', 'coordinator', 'tournament', 'council', 'crew', 'closed'];
const BUDGETS = [0, 0.1, 0.2, 0.25, 0.3, 0.4, 0.5, 1];
const JUDGES = ['local', 'edge', 'frontier'];
const POLICIES = ['open', 'tailnet', 'closed'];

// SPEC §01/§02 — the sovereign chat drawer. Without a live agent (direct
// ShellV2 renders in tests) a noop agent keeps the hook contract intact.
// R4 (H87): `/model test`, the chat drawer's one explicit model check (one small request; with no key, nothing is sent):
// MODEL_TEST, now in src/tui/monitor-chat.ts with the monitor's other commands.

const NOOP_AGENT = {
  on: () => undefined, off: () => undefined, send: async () => null,
  getModel: () => null, clearHistory: () => undefined, setModel: () => undefined,
  conversation: { getHistory: () => [] }, totalCost: 0,
} as unknown as Agent;

export function ShellV2({ width = 120, agent, config, companionSync = true, intro }: { width?: number; agent?: Agent; config?: unknown; companionSync?: boolean; intro?: string }) {
  const [lazyAgent, setLazyAgent] = useState<Agent | undefined>(undefined);
  const effectiveAgent = agent ?? lazyAgent;
  const firstChatText = useRef<string | null>(null);
  // R4 (H87): one agent per monitor. It loads on the first chat send, or at once when the monitor was asked for the lanes
  // (`timmy watch --lanes`): the agent is what runs them (src/agent/lane-server.ts).
  const agentStarting = useRef(false);
  const startLazyAgent = (): void => {
    if (agentStarting.current || !config) return;
    agentStarting.current = true;
    // R4 (H103): the chat session's module loads beside the agent's, so the first message does not wait for it
    void import('../../agent/chat-session.js').catch(() => undefined);
    void import('../../agent/core.js').then(m => setLazyAgent(m.createAgent(config as never, laneOptions(config))));
  };
  useEffect(() => {
    if (!agent && laneOptions(config).multiplexer !== 'none') startLazyAgent();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const chat = useAgent(effectiveAgent ?? NOOP_AGENT);
  // Standalone shells own their mirror; the full App owns its run metadata
  // and opts its nested shell out to avoid duplicate broadcasts/listeners.
  useCompanionSync({ agent: effectiveAgent ?? NOOP_AGENT, messages: chat.mirrorHistory, enabled: companionSync && Boolean(effectiveAgent) });
  // R4 (H103, D1): the chat's route, from the setup (src/agent/chat-route.ts): read again every 2 s (the poll below), and
  // before every message. A key: the agent's, the monitor's config's, or one the setup stored since the monitor started.
  const [routeTick, setRouteTick] = useState(0);
  const keyFound = (): boolean => {
    if (effectiveAgent ? effectiveAgent.hasModelKey?.() !== false : Boolean((config as { apiKey?: string } | undefined)?.apiKey)) return true;
    try { return modelKeySource() !== null; } catch { return false; }
  };
  const routeNow = (model: string): RouteNow | null => {
    try {
      const now = chatRouteNow({ env: process.env, key: keyFound(), openRouterModel: model, short: true, surface: 'monitor' });
      // the monitor's own way to the fix: its /setup says where the setup asks (the REPL's /model and /setup chat are not here)
      return { ...now, state: { ...now.state, words: now.state.words.replace(/ · \/(model|setup chat)$/, ' · /setup') } };
    } catch { return null; }
  };
  // R4 (H103): the one chat session (src/agent/chat-session.ts), on this monitor's own agent (which also runs its lanes),
  // for the active project; opened again when another surface has chosen another project, or the monitor's agent is another
  const sessionRef = useRef<{ root: string; agent: Agent; session: ChatSession } | null>(null);
  const sessionFor = async (ag: Agent): Promise<ChatSession> => {
    const p = readActiveProject();
    if (sessionRef.current?.root === p.root && sessionRef.current.agent === ag) return sessionRef.current.session;
    const m = await import('../../agent/chat-session.js');
    const session = await m.openChatSession({ project: { name: p.name, root: p.root }, surface: 'monitor' }, { agent: ag, ...(config ? { config: config as { apiKey?: string; model?: string } } : {}) });
    sessionRef.current = { root: p.root, agent: ag, session };
    return session;
  };
  // R4 (H103, D1d): NEEDS YOU in the monitor: a tool that needs a person waits for its answer in the box below (y once, a this
  // session, n, Esc or Enter deny), as the REPL asks; nothing it asks runs unanswered
  const needsRef = useRef<{ req: ApprovalRequest; resolve: (d: Decision) => void; at: number } | null>(null);
  const [needsYou, setNeedsYou] = useState<ApprovalRequest | null>(null);
  const askInMonitor = (req: ApprovalRequest): Promise<Decision> => new Promise<Decision>((resolve) => {
    needsRef.current = { req, resolve, at: Date.now() };
    setNeedsYou(req);
  });
  // what the last message got instead of a turn, or beside it: a refusal, a failure, the fallback that answered, a storyboard
  const [chatNotes, setChatNotes] = useState<string[]>([]);
  const chatBusy = useRef(false);
  const sendChat = async (ag: Agent, text: string): Promise<void> => {
    if (chatBusy.current) { setFlash('A chat turn is running: this message was not sent. Send it again when that turn ends.'); return; }
    chatBusy.current = true;
    setChatNotes([]);
    try {
      const session = await sessionFor(ag);
      const before = session.route();
      if (before.ready) setFlash(`chat → ${before.words.replace(/^chat: /, '')}`);
      const r = await session.send(text, { onText: () => undefined, askPerson: askInMonitor });
      setChatNotes(r.lines ?? []);
      setFlash(turnFlash(r));
    } catch (err) {
      setFlash(`The chat could not start: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}. Nothing was sent to any model.`);
    } finally {
      chatBusy.current = false;
      setRouteTick((t) => t + 1);
    }
  };
  // R4 (H87): the explicit check, when the operator types `/model test` in the chat: never at start. R4 (H103): on the local
  // route it asks that Ollama about the model (its /api/show: nothing is generated); on OpenRouter's, one small request.
  const runModelCheck = async (ag: Agent | null): Promise<void> => {
    const now = routeNow(ag?.getModel?.() ?? '');
    if (now?.route.kind === 'local') {
      const r = now.route;
      if (!now.state.ready || !r.model || 'error' in r.at) {
        setFlash(`Model check: ${(now.state.refusal?.[0] ?? 'the local route is not ready.').replace(/^Error:\s*/, '')} Nothing was sent.`);
        return;
      }
      setFlash(`Checking the model: one request to ${r.at.host}'s /api/show (nothing is generated)…`);
      const { showModel } = await import('../../agent/local-chat.js');
      try {
        const shown = await showModel(r.at, r.model, undefined, 5000);
        const tools = shown.capabilities === null ? 'Ollama does not say whether it takes tool calls' : shown.capabilities.includes('tools') ? 'it takes tool calls' : 'it takes no tool calls';
        setFlash(`Model check: Ollama at ${r.at.host} has ${r.model}${shown.remote ? `, cloud-backed (${shown.remote})` : ''}; ${tools}. Nothing was generated.`);
      } catch (err) {
        setFlash(`Model check failed: ${err instanceof Error ? err.message.split('\n').join(' ') : String(err)}`);
      }
      return;
    }
    if (!ag) return;
    setFlash(ag.hasModelKey?.() === false ? NO_MODEL_KEY : 'Checking the model: one small request to OpenRouter…');
    const r = await ag.testModelHealth(ag.getModel());
    // OpenRouter did not answer and the probe found this computer's Ollama: that is not an answer, and says so
    const fellBack = r.ok && !r.provider && /; Ollama fallback ready$/.test(r.error ?? '');
    setFlash(fellBack ? `Model check: ${(r.error ?? '').replace(/; Ollama fallback ready$/, '')}; this computer's Ollama is reachable, the last-resort fallback.`
      : r.ok ? `Model check: ${r.provider ?? 'OpenRouter'} answered${typeof r.latency === 'number' ? ` in ${r.latency} ms` : ''}.` : `Model check failed: ${r.error ?? 'no answer'}.`);
  };
  // R4 (H103, D1e): /storyboard <idea>, as src/utils/slash-commands.ts makes it (its preview on 127.0.0.1:4273 only), in this
  // monitor's folder. No model is asked: the storyboard's own hook only says what its preview server could not do.
  const runStoryboard = async (text: string): Promise<void> => {
    setFlash('Storyboard: writing its files, then its preview on 127.0.0.1…');
    try {
      const { handleSlashCommand } = await import('../../utils/slash-commands.js');
      const said = (m?: { content?: unknown }): string => String(m?.content ?? '').replace(/^\s*⚙️?\s*\*\*\[SYSTEM\]\*\*\s*/u, '');
      const reporter = { emit: (event: string, m?: { content?: unknown }) => { if (event === 'message:user') { const t = said(m); setChatNotes((n) => [...n, t]); setFlash(t); } } };
      const out = String(handleSlashCommand(text, reporter, {}) ?? '');
      // the monitor opens no browser pane: its line says so (the shared words assume one when carbonyl is installed)
      const lines = out.split('\n').filter(Boolean).map((l) => (/^•\s*lane:/.test(l) ? '• lane:        none here (the monitor opens no browser pane): open the preview in a browser on this computer' : l));
      setChatNotes(lines);
      const preview = lines.find((l) => /^•\s*preview:/.test(l))?.replace(/^•\s*preview:\s*/, '');
      setFlash(preview ? `Storyboard written under ${process.cwd()}/studio: preview ${preview}. No model was asked.` : lines[0] ?? 'Storyboard: nothing came back.');
    } catch (err) {
      setFlash(`Storyboard failed: ${err instanceof Error ? err.message : String(err)}. No model was asked.`);
    }
  };
  useEffect(() => {
    if (!effectiveAgent || firstChatText.current === null) return;
    const text = firstChatText.current;
    firstChatText.current = null;
    // useAgent and companion listeners attach before a lazy agent's first send.
    if (text === MODEL_TEST) void runModelCheck(effectiveAgent);
    else void sendChat(effectiveAgent, text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveAgent, chat.send]);
  const [s, setS] = useState<ShellState>(initialShell);
  const sRef = React.useRef<ShellState>(s);
  // BOOT (opentui-u4e9): the chain head is read SYNCHRONOUSLY so the very
  // first frame is the header WITH the chain head; panes assemble one tick later.
  const [boot] = useState(() => {
    try {
      const all = readChain('runs');
      const v = verifyChain('runs');
      return { ok: v.ok, count: v.count, head: String(all[all.length - 1]?.hash ?? ''), recs: all };
    } catch { return { ok: false, count: 0, head: '', recs: [] as Receipt[] }; }
  });
  const [chain, setChain] = useState<{ ok: boolean; count: number }>({ ok: boot.ok, count: boot.count });
  const [recs, setRecs] = useState<Receipt[]>(boot.recs);
  const [head, setHead] = useState(boot.head);
  const [assembled, setAssembled] = useState(false);
  useEffect(() => {
    const t = setImmediate(() => setAssembled(true));
    return () => clearImmediate(t);
  }, []);
  const [busLive, setBusLive] = useState(false);
  const [activity, setActivity] = useState<BusRow[]>([]);
  const [docker, setDocker] = useState<boolean | null>(null);
  // R4 (H98): the first line after a setup: what it chose (src/tui/shell-entry.tsx monitorStart)
  const [flash, setFlash] = useState(intro ?? '');
  // R4 (H98): the companion's port when it is not the one asked for (--companion-port, TIMMY_COMPANION_PORT, else 3001), and
  // whether its pairing card draws a QR code (only with --lan; otherwise it shows the address)
  const [companionNote, setCompanionNote] = useState<{ full: string; short: string } | null>(null);
  const [companionQr, setCompanionQr] = useState(false);
  useEffect(() => {
    const asked = askedCompanionPort(process.argv.slice(2), process.env);
    const look = (): boolean => {
      const srv = (global as any).companionServer as { port?: number; url?: string; lanUrls?: string[]; host?: string } | undefined;
      if (!srv) return false;
      const full = companionPortNote(asked, srv.port);
      setCompanionNote(full ? { full, short: companionPortShort(asked, srv.port)! } : null);
      setCompanionQr(Boolean(companionPairing(srv)?.qr));
      return true;
    };
    if (look()) return;
    // the bundled fast path starts the companion after the first frame
    let tries = 0;
    const t = setInterval(() => { if (look() || ++tries > 60) clearInterval(t); }, 500);
    return () => clearInterval(t);
  }, []);
  const [visualToolsOpen, setVisualToolsOpen] = useState(false);
  const [visualRun, setVisualRun] = useState<VisualToolRunState>({ status: 'idle' });
  const [visualResults, setVisualResults] = useState<Partial<Record<VisualOperation, VisualToolRunState>>>({});
  const visualBusy = useRef(false);
  const [visualAvailability, setVisualAvailability] = useState(() => visualToolsAvailability());
  const runVisual = async (id: VisualOperation, path?: string) => {
    if (visualBusy.current) return;
    visualBusy.current = true;
    setVisualRun({ toolId: id, status: 'running', summary: 'Local operation started.' });
    // Yield a frame before bounded local work. Native fitting runs in the adapter process;
    // parsing a bounded PLY is still synchronous and is not advertised as a durable job.
    await new Promise<void>(resolve => setImmediate(resolve));
    try { const result = await runVisualTool(id, path); setVisualRun(result); setVisualResults(previous => ({ ...previous, [id]: result })); }
    catch {
      const result: VisualToolRunState = { toolId: id, status: 'failed', summary: 'Local operation failed; no success claimed.' };
      setVisualRun(result);
      setVisualResults(previous => ({ ...previous, [id]: result }));
    }
    finally { visualBusy.current = false; }
  };
  const [qrText, setQrText] = useState('');
  const [pairLines, setPairLines] = useState<string[]>([]);
  const [statusLines, setStatusLines] = useState<string[]>([]);
  // warroom-t3b1: commander (durable Cloudflare agent) + war room state
  const [profile, setProfile] = useState<warroom.WarProfile>(() => warroom.defaultProfile());
  const [cmdEvents, setCmdEvents] = useState<CommanderEvent[]>([]);
  const [commanderOnline, setCommanderOnline] = useState(false);
  const ccRef = useRef<CommanderClient | null>(null);
  // chat turns handed to the durable commander, keyed by ws command id
  const pendingChat = useRef<Map<string, string>>(new Map());
  // warroom-v2-c4m8: SWARM sub-tab pickers + ENGINE ROOM / BULKHEADS / SKILLS
  const [swarmOn, setSwarmOn] = useState(false);
  // ui-cockpit-k7m3: the HANDS board is private overlay data (.timmy/private/
  // cockpit/board.json, mode 700). null on a fresh install → no HANDS sub-tab.
  const [board, setBoard] = useState<ck.Board | null>(() => ck.loadBoard());
  const [swPick, setSwPick] = useState({ preset: 0, topology: 0, size: 0, budget: 0, judge: 0, policy: 0 });
  const [focusHarness, setFocusHarness] = useState('jcode');
  const [war2, setWar2] = useState<{ presets: w2.SwarmPreset[]; runs: w2.SwarmRun[]; nodes: w2.NodeStat[]; sbx: w2.SbxRun[]; ports: Record<string, string>; abilities: w2.AbilityRow[]; projects: w2.ProjectRow[] }>({ presets: [], runs: [], nodes: [], sbx: [], ports: {}, abilities: [], projects: [] });
  const selectedSwarm = useRef<string | undefined>(undefined);
  const swarmRoom = process.env.TIMMY_COMMANDER_ROOM ?? 'war-room';
  // chain-views-e6p2: [o] cross-links a swarm.run with its members + airgap
  const [chainLink, setChainLink] = useState<string | null>(null);
  // ui-next: the Signal game state (null when no checkpoint exists)
  const signalSt = un.signalState();
  const [demoSel, setDemoSel] = useState(0);
  const demoRows = useMemo(() => un.demosRows(recs), [recs]);
  const [warPanes, setWarPanes] = useState<warroom.WarPane[]>([]);
  const [spend, setSpend] = useState(0);
  const [spendUnknown, setSpendUnknown] = useState(0);
  const [handoff, setHandoff] = useState<{ harness: string; model: string } | null>(null);
  const [escrows, setEscrows] = useState<Escrow[]>([]);
  // SPEC §04 W4: the LIVE pane ticks from bus events, never from a poll.
  const [laneLive, setLaneLive] = useState<Record<string, { ticks: number; last: string; lifecycle: string; at: string }>>({});
  // SPEC §05: the VERIFY strip glows ONLY after a real verify — either one run
  // this session ([v]) or one already on the chain covering the current head.
  const [verified, setVerified] = useState<null | { ok: boolean; count: number; epochs: number; head: string; at: string; via: string }>(null);

  // status glyphs + ladder facts from the chain verify + bus subscribe (never a poll)
  useEffect(() => {
    const refresh = () => {
      try {
        const v = verifyChain('runs');
        const all = readChain('runs');
        setChain({ ok: v.ok, count: v.count });
        setRecs(all);
        setHead(String(all[all.length - 1]?.hash ?? ''));
        setEscrows(listEscrows());
        // C1b-2: the one verify fact — the last verify receipt names the head it
        // covered; receipts up to that head are checked, later ones constructed,
        // and the strip goes stale once anything follows the verify
        const lv = [...all].reverse().find(r => r.kind === 'verify');
        const named = lv ? /head ([0-9a-f]{8})/.exec(String(lv.subject))?.[1] : undefined;
        const coveredIdx = named ? all.findIndex(r => String(r.hash).slice(7, 15) === named) : -1;
        if (lv && named && coveredIdx >= 0) {
          setVerified({ ok: lv.status !== 'failed', count: coveredIdx + 1, epochs: v.segments.length, head: named, at: String(lv.ts), via: String(lv.id) });
        }
      } catch { /* none yet */ }
    };
    refresh();
    const h = subscribe(ev => {
      setBusLive(true);
      const e = ev as unknown as { kind?: string; subject?: string; hash?: string; status?: string; ts?: string; payload?: Record<string, unknown> };
      if (String(e.kind ?? '').startsWith('dispatch.')) {
        const p = (e.payload ?? {}) as Record<string, unknown>;
        const ids = String(p.harness ?? '').split(',').map(x => x.trim()).filter(Boolean);
        const life = String(p.status ?? '');
        if (ids.length) {
          setLaneLive(prev => {
            const next = { ...prev };
            for (const ln of ids) {
              const cur = next[ln] ?? { ticks: 0, last: '', lifecycle: '', at: '' };
              next[ln] = { ticks: cur.ticks + 1, last: String(e.kind), lifecycle: life, at: String(e.ts ?? new Date().toISOString()) };
            }
            return next;
          });
        }
      }
      if (e.hash) {
        // a receipt line: sealed row; denied = REFUSED, failed = FAILED (both
        // red per the approved statusColor map; the words stay distinct)
        const refused = e.status === 'denied' || e.status === 'failed';
        const word = e.status === 'denied' ? 'REFUSED' : e.status === 'failed' ? 'FAILED ' : 'sealed ';
        setActivity(a => [{ line: `${String(e.subject ?? e.kind ?? '').slice(0, 22).padEnd(22)} ${word} ${String(e.hash).slice(7, 15)}`, refused, sealed: !refused }, ...a].slice(0, 12));
      } else if (e.kind && e.kind !== 'receipt.sealed') {
        setActivity(a => [{ line: `${e.kind} ${JSON.stringify(e.payload ?? {}).slice(0, 40)}`, refused: false, sealed: false }, ...a].slice(0, 12));
      }
      if (e.kind === 'receipt.sealed' || e.hash) refresh();
    }, { tail: 12 });
    const cc = new CommanderClient(profile.commander.ws, e => {
      // a think reply IS the chat turn: seal chat.turn citing the commander
      const rep = e as CommanderEvent & { type?: string; cmd?: string; id?: string; ok?: boolean; answer?: string; usd?: number; error?: string };
      if (rep.type === 'commander.reply' && rep.cmd === 'think') {
        const asked = pendingChat.current.get(String(rep.id)) ?? '';
        pendingChat.current.delete(String(rep.id));
        if (rep.ok) {
          appendReceipt('runs', {
            kind: 'chat', subject: `chat.turn · commander`, policy: 'human-gated', status: 'ok',
            // R4 (H103): the cost the commander reported, else unknown (never an invented 0)
            ...(typeof rep.usd === 'number' && Number.isFinite(rep.usd) ? { cost_usd: rep.usd } : { cost_measured: false }),
            model_resolved: String(profile.commander.model),
            sources: [{ role: 'user', text: asked }, { role: 'answer', text: String(rep.answer ?? '').slice(0, 400) }],
          });
          refresh();
        } else {
          setFlash(`commander think refused: ${rep.error ?? 'unknown'}`);
        }
        return;
      }
      setCmdEvents(prev => [e, ...prev].slice(0, 40));
      if (e.model) setProfile(pr => ({ ...pr, commander: { ...pr.commander, model: e.model as string } }));
      if (e.spend !== undefined) setSpend(Number(e.spend));
      const h = (e as { harness?: string }).harness;
      if (h) setProfile(pr => warroom.setActivity(pr, h, e.kind === 'thinking' ? 'thinking' : e.kind === 'responding' ? 'responding' : 'idle'));
    });
    cc.connect();
    ccRef.current = cc;
    let tick = 0;
    const poll = setInterval(() => {
      tick += 1;
      setCommanderOnline(cc.online);
      // R4 (H103): the chat's route is read again (a setup in another terminal shows at once in the top line)
      setRouteTick((t) => t + 1);
      setWarPanes(warroom.panes());
      try {
        const chainNow = readChain('runs');
        const day = new Date().toISOString().slice(0, 10);
        const dayRecs = chainNow.filter(r => String(r.ts).slice(0, 10) === day);
        // evidence-rule accounting: declared-unknown placeholders are counted, never summed
        setSpend(dayRecs.reduce((n, r) => n + measuredCostUsd(r), 0));
        setSpendUnknown(dayRecs.reduce((n, r) => n + declaredUnknownCostUsd(r), 0));
        // warroom-v2 readers over Claude Code's artifacts: runs + node stats
        // refresh every tick; the static shelves load once; docker every 5th
        setWar2(prev => ({
          presets: prev.presets.length ? prev.presets : w2.swarmPresets(),
          runs: w2.swarmRuns(chainNow.filter(r => String(r.subject).includes('swarm.airgap'))),
          nodes: w2.nodeStats(chainNow),
          sbx: prev.sbx.length ? prev.sbx : w2.sbxRuns(),
          ports: tick % 5 === 1 ? w2.dockerPorts() : prev.ports,
          abilities: prev.abilities.length ? prev.abilities : w2.abilities(),
          projects: prev.projects.length ? prev.projects : w2.projects(),
        }));
      } catch { /* chain unreadable */ }
    }, 2000);
    return () => { h.stop(); clearInterval(poll); cc.close(); ccRef.current = null; };
  }, []);

  // docker is a capability, not a danger: off renders dim □, never red
  useEffect(() => {
    setDocker(probeDockerServerVersion() !== null);
  }, []);

  // R1 (2026-10-08): opening the monitor only reads. It used to seed a default model policy and
  // seal model.policy on first open, a write and a receipt the person never asked for; the policy
  // is set from the MODELS picker or `timmy model set`, and the header below no longer needs it.

  useInput((input, key) => {
    // C-11: Ctrl+C ends the monitor with 130 (cancelled), in every mode and overlay; the terminal
    // session (cli.tsx) gives the screen back on exit.
    if (key.ctrl && input === 'c') process.exit(130);
    // R4 (H103, D1d): the NEEDS YOU box owns the keys while it waits: y allows once, a for this session (when offered), n,
    // Esc or Enter deny. Keys in its first 300 ms are type-ahead and do nothing; a paste is never an answer: it denies.
    const pending = needsRef.current;
    if (pending) {
      const pasted = input.length > 1 && !key.return;
      if (!pasted && Date.now() - pending.at < 300) return;
      const k = key.return ? 'enter' : key.escape ? 'escape' : input.toLowerCase();
      const decision: Decision | null = pasted ? 'deny' : k === 'y' ? 'once' : k === 'a' && pending.req.session !== false ? 'session' : k === 'n' || k === 'escape' || k === 'enter' ? 'deny' : null;
      if (!decision) return;
      needsRef.current = null;
      setNeedsYou(null);
      pending.resolve(decision);
      setFlash(decision === 'deny' ? `${pending.req.tool}: denied, so it did not run.` : `${pending.req.tool}: allowed ${decision === 'once' ? 'once' : 'for this session'}.`);
      return;
    }
    if (visualToolsOpen) return;
    // Arrow events navigate HANDS; they are never printable text in a buffer.
    const state = sRef.current;
    const typing = state.mode === 'INSERT' || state.mode === 'CHAT' || state.overlay === 'refuse' || state.overlay === 'note';
    // Fourth order, step 2: a click presses the key it lands on (a tab's digit, a hint's key); the wheel
    // moves like the arrows. While text is being typed, only Enter, Esc and Tab clicks count: a click on
    // a one-letter hint must not type that letter.
    const mouse = parseMouse(input);
    let clicked: string | null = null;
    if (mouse) {
      if (!mouse.press) return;
      clicked = mouse.button === 64 ? 'up' : mouse.button === 65 ? 'down' : mouse.button === 0 ? keyAt(lastFrame(), mouse.x, mouse.y) : null;
      if (!clicked || (typing && (clicked === 'up' || clicked === 'down' || clicked.length === 1))) return;
    }
    const arrow = key.upArrow || key.downArrow || key.leftArrow || key.rightArrow;
    if (arrow && typing) return;
    // ui-cockpit-k7m3: arrows reach the reducer as names so the HANDS grid
    // cursor can use them; everything else keeps its raw input char
    const k = clicked ?? (key.return ? 'Enter' : key.escape ? 'Esc' : key.tab ? 'Tab'
      : key.backspace || key.delete ? 'backspace'
        : key.upArrow ? 'up' : key.downArrow ? 'down' : key.leftArrow ? 'left' : key.rightArrow ? 'right'
        : input);
    // CHAT Enter ships the buffer: capture before the reducer clears it
    const chatText = sRef.current.mode === 'CHAT' ? sRef.current.input : '';
    // a ref advanced synchronously: pasted/programmatic chunks can arrive in
    // one tick, and the reducer must see the state after the previous chunk,
    // not the last rendered one (otherwise paste drops keys).
    const step = shellOnKey(sRef.current, k);
    sRef.current = step.state;
    setS(step.state);
    for (const a of step.actions) {
      if (a === 'open-visual-tools') { setVisualAvailability(visualToolsAvailability()); setVisualToolsOpen(true); }
      if (a === 'demo-arm') setFlash(sRef.current.demoArmed ? 'demos armed — [ ] selects · Enter opens · Esc closes' : 'demos disarmed');
      if (a === 'demo-next' || a === 'demo-prev') {
        const count = demoRows.length || 1;
        setDemoSel(value => ((value + (a === 'demo-next' ? 1 : -1)) % count + count) % count);
      }
      if (a === 'demo-open') {
        const row = demoRows[Math.min(demoSel, Math.max(0, demoRows.length - 1))];
        if (row) void un.openDemo(row).then(result => setFlash(result.note));
        else setFlash('no demo families recorded');
      }

      if (a === 'verify-now') {
        const v = verifyChain('runs');
        setChain({ ok: v.ok, count: v.count });
        const h8 = head.slice(7, 15) || '—';
        // a real verify seals, so the glow is evidence, not a repaint
        const rec = appendReceipt('runs', { kind: 'verify', subject: `chain.verify · ${v.ok ? 'ok' : 'BROKEN'} · head ${h8}`, policy: 'human-gated', status: v.ok ? 'ok' : 'failed' });
        setVerified({ ok: v.ok, count: v.count, epochs: v.segments.length, head: h8, at: rec.ts, via: String(rec.id) });
        setFlash(v.ok ? `chain ok · ${v.count} receipts · head ${h8}` : `chain BROKEN at ${String(v.brokenAt ?? '?')}`);
      }
      if (a === 'open-crosslink' && selectedRec && !runIdOf(selectedRec)) {
        const url = `http://localhost:${COMPANION_PORT()}/?receipt=${selectedRec.hash}`;
        const c = spawn('open', [url], { stdio: 'ignore', detached: true });
        c.unref();
        setFlash(`cross-linked ${selectedRec.hash.slice(7, 15)} → ${url}`);
      }
      if (a === 'copy-hash' && selectedRec) {
        spawnSync('pbcopy', { input: selectedRec.hash, timeout: 2000 });
        setFlash(`copied ${selectedRec.hash.slice(0, 16)}`);
      }
      // SPEC §04: escrow verbs — approve locks, refuse cancels WITH a reason;
      // both refresh the pending set so the pane disappears when resolved.
      if (a === 'escrow-approve' && pendingEscrows[0]) {
        const r = lockEscrow(pendingEscrows[0].escrow_id);
        setEscrows(listEscrows());
        setFlash(r.ok ? `escrow ${pendingEscrows[0].escrow_id.slice(0, 12)} locked` : `approve failed: ${r.note ?? '?'}`);
      }
      if (a.startsWith('escrow-refuse::') && pendingEscrows[0]) {
        const reason = a.slice('escrow-refuse::'.length);
        const r = cancelEscrow(pendingEscrows[0].escrow_id, reason);
        setEscrows(listEscrows());
        setFlash(r.ok ? `escrow refused · ${reason}` : `refuse failed: ${r.note ?? '?'}`);
      }
      if (a === 'refuse-needs-reason') setFlash('refusal needs a reason — [r] again');
      // FIX 3 (warroom fixes): on the CHAT tab Enter means send — enter CHAT
      // mode (the keymap owns the hint; the footer never says otherwise)
      if (a === 'open' && sRef.current.tab === 'CHAT') {
        const nxt = { ...sRef.current, mode: 'CHAT' as const };
        sRef.current = nxt;
        setS(nxt);
      }
      // warroom-v2-c4m8: SWARM sub-tab — pickers cycle the schema enums,
      // launch composes a spec and hands it to lanes/swarm/swarm.mjs, [X]
      // kills the whole swarm through the governor's kill file
      if (a === 'swarm-toggle') setSwarmOn(v => !v);
      // ui-cockpit-k7m3: HANDS sub-tab — re-read the private board on toggle;
      // without one, [h] points at the import verb instead of rendering
      if (a === 'hands-toggle') {
        const b = ck.loadBoard();
        setBoard(b);
        if (!b) setFlash('no cockpit board — timmy cockpit board import <ROUNDS.md>');
      }
      if (a === 'sw-preset-next' || a === 'sw-preset-prev') {
        setSwPick(p => {
          const n = war2.presets.length || 1;
          const preset = (((p.preset + (a === 'sw-preset-next' ? 1 : -1)) % n) + n) % n;
          const pr = war2.presets[preset];
          if (!pr) return p;
          const idx = (v: string | number, arr: (string | number)[]): number => Math.max(0, arr.indexOf(v as never));
          return { preset, topology: idx(pr.topology, TOPOLOGIES), size: Math.max(0, pr.size - 1), budget: idx(pr.budget.usd, BUDGETS), judge: idx(pr.judge.tier, JUDGES), policy: idx(pr.policy, POLICIES) };
        });
      }
      if (a === 'sw-topology') setSwPick(p => ({ ...p, topology: (p.topology + 1) % TOPOLOGIES.length }));
      if (a === 'sw-size') setSwPick(p => ({ ...p, size: (p.size + 1) % Math.max(1, war2.presets[p.preset]?.members.length ?? 1) }));
      if (a === 'sw-budget') setSwPick(p => ({ ...p, budget: (p.budget + 1) % BUDGETS.length }));
      if (a === 'sw-judge') setSwPick(p => ({ ...p, judge: (p.judge + 1) % JUDGES.length }));
      if (a === 'sw-policy') setSwPick(p => ({ ...p, policy: (p.policy + 1) % POLICIES.length }));
      if (a === 'sw-focus') setFocusHarness(f => { const ids = profile.harnesses.map(x => x.id); return ids[(ids.indexOf(f) + 1) % ids.length] ?? f; });
      if (a === 'sw-launch') {
        const pr = war2.presets[swPick.preset];
        if (!pr) setFlash('no swarm presets — lanes/swarm/presets is empty');
        else {
          const res = w2.launchSwarm(pr, {
            topology: TOPOLOGIES[swPick.topology], size: swPick.size + 1,
            budgetUsd: BUDGETS[swPick.budget], judgeTier: JUDGES[swPick.judge], policy: POLICIES[swPick.policy],
          }, sRef.current.input.trim() || `war room probe · ${pr.name}`, swarmRoom);
          if (res.ok) selectedSwarm.current = res.runIdHint;
          setFlash(res.ok ? `swarm ${pr.name} launched · worker started` : `swarm launch failed: ${res.note ?? 'unknown'}`);
          const nxt = { ...sRef.current, input: '' };
          sRef.current = nxt;
          setS(nxt);
        }
      }
      if (a === 'cmd-kill') {
        if (swarmOn) {
          const r = w2.killSwarm(swarmRoom, selectedSwarm.current);
          setFlash(r.ok ? `cancellation requested · ${r.panes} pane(s) closed` : r.note ?? 'governor kill failed — see .timmy/runs');
        } else {
          warroom.killWar();
          setFlash('kill switch — war room session down');
        }
      }
      // chain-views-e6p2: [o] on CHAIN cross-links a swarm.run ↔ its members
      if (a === 'open-crosslink' && sRef.current.tab === 'CHAIN') {
        const rec = filtered[Math.min(sRef.current.selected, Math.max(0, filtered.length - 1))] ?? null;
        if (chainLink) {
          const nxt = { ...sRef.current, selected: 0 };
          sRef.current = nxt;
          setS(nxt);
          setChainLink(null);
        } else {
          const rid = rec ? runIdOf(rec) : null;
          if (rid) {
            const nxt = { ...sRef.current, selected: 0 };
            sRef.current = nxt;
            setS(nxt);
            setChainLink(rid);
          }
        }
      }
      // SPEC §04: Enter on a sealed run jumps to its receipts in CHAIN
      if (a === 'open' && sRef.current.tab === 'RUN') {
        const row = runRows.rows[Math.min(sRef.current.selected, Math.max(0, runRows.rows.length - 1))];
        if (row && row.state === 'sealed') {
          const nxt = { ...sRef.current, tab: 'CHAIN' as const, filter: row.group[0] ? String(row.group[0].hash).slice(7, 15) : row.lane };
          sRef.current = nxt;
          setS(nxt);
        }
      }
      // FIX 1: [n] new run picks from the fleet and dispatches a real run
      if (a === 'new-run-now') {
        const lane = lanes[Math.min(sRef.current.pick, lanes.length - 1)]?.id;
        if (lane) {
          const c = spawn('npx', ['tsx', 'src/cli.ts', 'do', `${lane} smoke run`, '--yes'], { stdio: 'ignore', detached: true });
          c.unref();
          setFlash(`dispatching ${lane} smoke run (--yes)`);
        }
      }
      // SPEC §06 picker writes: policy default, per-harness scope, pin, note
      if (a === 'open' && sRef.current.tab === 'LIBRARY' && selModel) {
        setModel(selModel.id, null);
        setModelsTick(t => t + 1);
        setFlash(`policy model → ${selModel.id}`);
      }
      if (a === 'harness-set-now' && selModel) {
        const h = ADAPTERS[Math.min(sRef.current.pick, ADAPTERS.length - 1)]?.name;
        if (h) { setModel(selModel.id, `harness:${h}`); setModelsTick(t => t + 1); setFlash(`${h} → ${selModel.id} (harness.policy)`); }
      }
      if (a === 'pin-now' && selModel) {
        const notes = readNotes();
        const cur = Boolean(notes[selModel.id]?.pinned);
        writeFileSync(notesPath(), JSON.stringify({ ...notes, [selModel.id]: { ...notes[selModel.id], pinned: !cur } }, null, 2));
        setModelsTick(t => t + 1);
        setFlash(`${selModel.id} ${cur ? 'unpinned' : 'pinned'}`);
      }
      if (a.startsWith('note-save::') && selModel) {
        const text = a.slice('note-save::'.length);
        const notes = readNotes();
        writeFileSync(notesPath(), JSON.stringify({ ...notes, [selModel.id]: { ...notes[selModel.id], notes: text } }, null, 2));
        setModelsTick(t => t + 1);
        setFlash(`note saved for ${selModel.id}`);
      }
      // SPEC §08: each chat exchange seals as chat.turn citing model + cost.
      // The agent's own legacy writes reach the bus through the eventbus shim.
      if (a === 'chat-send' && chatText.trim()) {
        // warroom fixes: with the durable commander connected AND an operator
        // token present, the turn runs THERE (think over the ws); the reply
        // seals chat.turn. Without a token the sovereign local path runs.
        const text0 = chatText.trim();
        // R4 (H103, D1e): a command (a line that starts with /) never reaches a model. The monitor runs /setup and /studio
        // (R4 H98: where each happens, in words), /model test and /storyboard <idea>; any other is the REPL's, and says so.
        const slash = monitorSlash(text0);
        // a command's answer is said in the drawer, whole, and on the flash line
        const answer = (words: string): void => { setChatNotes([words]); setFlash(words); };
        if (slash === 'setup') { answer(MONITOR_SETUP_WORDS); return; }
        if (slash === 'studio') { answer(MONITOR_STUDIO_WORDS); return; }
        if (slash === 'model-test') {
          if (routeNow('')?.route.kind === 'local') void runModelCheck(effectiveAgent ?? null);
          else if (effectiveAgent) void runModelCheck(effectiveAgent);
          else if (config) { firstChatText.current = MODEL_TEST; startLazyAgent(); setFlash('Checking the model…'); }
          return;
        }
        if (slash === 'storyboard') { void runStoryboard(text0); return; }
        if (slash === 'unknown') { answer(MONITOR_UNKNOWN_WORDS); return; }
        const token = edgeToken();
        if (ccRef.current?.online && token) {
          const id = `chat-${Date.now().toString(36)}`;
          pendingChat.current.set(id, text0);
          setFlash(`chat → commander ${profile.commander.model}`);
          ccRef.current.send({ cmd: 'think', id, token, body: { task: text0, mode: 'generate' } });
          const nxt = { ...sRef.current, input: '' };
          sRef.current = nxt;
          setS(nxt);
          return;
        }
        if (ccRef.current?.online && !token) setFlash('commander online · no TIMMY_EDGE_TOKEN — local sovereign');
        // R4 (H103, D1a): the route the setup chose comes first. With none ready (no key and no local route, or the local route
        // without a model), the drawer says why and nothing is sent: no agent starts for it, no request goes to OpenRouter or
        // to an Ollama. Before, the text went to the agent anyway: an empty-key request to OpenRouter, then the last-resort
        // fallback (a local model nobody chose), while the drawer said nothing was sent.
        const now = routeNow(String(replModel));
        if (now && !now.state.ready) {
          setChatNotes(now.state.refusal ?? []);
          setFlash(`Not sent: ${(now.state.refusal?.[0] ?? 'the chat has no route to a model.').replace(/^Error:\s*/, '')}`);
          setRouteTick((t) => t + 1);
          return;
        }
        // BOOT: the agent graph lazy-loads on first chat send
        if (!effectiveAgent && config) {
          firstChatText.current = text0;
          startLazyAgent();
          setFlash('sovereign chat warming…');
          return;
        }
        // R4 (H103): the turn is the chat session's (src/agent/chat-session.ts): it seals the turn's receipt (chat.turn), with
        // the cost OpenRouter reported, unknown, or no charge on a local endpoint; never an invented 0
        if (effectiveAgent) void sendChat(effectiveAgent, text0);
        else setFlash('No chat here: this monitor was started without an agent configuration. Nothing was sent to any model.');
      }
      if (a === 'doctor-now') {
        const c = spawn('npx', ['tsx', 'scripts/timmy-doctor.ts'], { stdio: 'ignore', detached: true });
        c.unref();
        setFlash('doctor running — seals doctor.pass on completion');
      }
      if (a === 'seal-now') {
        appendReceipt('runs', { kind: 'seal', subject: 'owner.seal · via HOME [s]', policy: 'human-gated', status: 'ok' });
        setFlash('sealed an owner note onto the chain');
      }
      if (a === 'status-open') {
        void (async () => {
          const stmod = await import('../../utils/status.js');
          const rep = stmod.statusReport(stmod.ordersLogPath());
          const lines: string[] = [];
          for (const [actor, rows] of Object.entries(rep.actors)) {
            lines.push(`== ${actor} ==`);
            for (const r of rows.slice(-6)) lines.push(`${r.id} ${r.state} → ${r.title.slice(0, 44)}`);
          }
          if (rep.blockedOnWill.length) { lines.push('== blocked on will =='); for (const r of rep.blockedOnWill) lines.push(`${r.id} — ${r.next}`); }
          setStatusLines(lines);
        })();
      }
      if (a === 'open-qr') {
        // R4 (H84): the companion this process started (its token is shown only here, where the operator started it);
        // a QR code only for its network address (--lan). Without one here, the log companion's address as before.
        // R4 (H98): a QR code is drawn only for an address a phone can open (--lan), and the card says when the companion
        // took another port than the one asked for; with no companion here, it says so (no QR of this computer's address)
        const pair = companionPairing((global as any).companionServer);
        setPairLines(pair
          ? [...(companionNote ? [companionNote.full] : []), ...pair.lines]
          : ['No browser companion runs in this monitor (it was started with --no-companion).', 'Log companion: `timmy logs` prints and opens its address with its token.']);
        if (pair?.qr) qr.generate(pair.qr, { small: true }, t => setQrText(t));
        else setQrText('');
      }
    }
  });

  const narrow = width < 100; // degrade 120x32 -> 80x24 by dropping the right rail
  // 80x24 also starves VERTICALLY (wrapped chrome eats rows): compact mode
  // drops the card purpose lines so the ladder never clips.
  const compact = (process.stdout.rows ?? 32) <= 26;
  // ui-cockpit-k7m3 C5 POLISH — bounded rows everywhere: the body's row budget
  // (terminal rows minus header 2 · flash 1 · footer 1) is split across each
  // column's cards by the solver (src/tui/utils/rows.ts); every list renders at
  // most its cap and SAYS what it hides. P = purpose row · G = gap row.
  // BOOT: lane probes are cold spawnSync execs — never in the first render path
  const [lanes, setLanes] = useState<{ id: string; label: string; available: boolean; install?: string; model?: string }[]>([]);
  useEffect(() => { setLanes(listLanes()); }, []);
  const [modelsTick, setModelsTick] = useState(0);
  const models = useMemo(() => listModelsSync(), [modelsTick]);
  // The wizard, CLI and shell share the policy resolver, independently of receipts.
  const policy = useMemo(() => readPolicy(), [modelsTick]);
  const drops = useMemo(() => {
    try { return [...new Set([...readdirSync(dropRoot()).filter(f => !f.startsWith('.')), ...Object.keys(SHIPPED_RULES)])].length; }
    catch { return Object.keys(SHIPPED_RULES).length; }
  }, []);
  // R1: the header names the model the REPL last ran (its latest turn receipt), else the model the
  // REPL is set to run (OPENROUTER_MODEL or its settings). The model policy is a separate setting for
  // harness lanes; the status line names it as the policy and says when it is unset.
  const replModel = useMemo(() => {
    for (let i = recs.length - 1; i >= 0; i--) {
      const r = recs[i] as Receipt & { model_requested?: unknown };
      if (r.kind === 'turn' && String(r.subject).startsWith('repl') && r.model_requested) return String(r.model_requested);
    }
    try { return loadConfig().model || '—'; } catch { return '—'; }
  }, [recs]);
  // R4 (H103, D1a): the chat's route now (read again every 2 s and after each message): the top line and the drawer say it.
  // R4 (H98, journey-2): with the commander connected and an operator token present, chat-send sends the turn there.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  // R11 (H169, Phase 0 item 1): no model chosen ('—' above) is no model: the route says so and refuses, never a default
  const routeState = useMemo(() => routeNow(replModel === '—' ? '' : String(replModel)), [routeTick, replModel, effectiveAgent, config]);
  const commanderModel = commanderOnline && edgeToken() ? String(profile.commander.model) : null;
  const policyModel = policy.default ?? 'unset';
  const harness = lanes.find(l => l.available)?.id ?? '—';
  const fleet = lanes.filter(l => l.available).length;
  const last = recs[recs.length - 1] ?? null;
  const pendingEscrows = escrows.filter(e => e.state === 'armed');
  const allClear = journeyDoneCount(recs) === 7 && pendingEscrows.length === 0 && chain.ok && busLive;
  // R4 (H103, D7): the flash wraps (it was cut at the terminal's edge: /studio's and /setup's words lost their ends), and the
  // body gives it the rows it takes beyond its one: every tab's plan shrinks by them. HOME's left column does not shrink
  // (its journey and its STATUS card), so on HOME the flash takes the rows HOME leaves, and HOME gives up the gap between its
  // cards when the flash needs one more; a flash longer still ends with … (the drawer keeps a command's whole answer).
  const termRows = process.stdout.rows ?? 32;
  const homeRows = ((): number => {
    const steps = journeyRows(recs, { companionQr }).length;
    const journey = 2 + 1 + (compact ? 0 : 1) + 1 + (pendingEscrows.length > 0 ? 1 : 0) + steps + (journeyDoneCount(recs) >= steps ? 1 : 0);
    const status = 2 + 1 + (compact ? 0 : 1) + 1 + 2 + (companionNote ? 1 : 0) + (compact ? 1 : 3);
    return journey + 1 + status;
  })();
  const flashWanted = flash ? wrapText(flash, width).length : 0;
  const homeRoom = termRows - 3 - homeRows;
  const homeTight = s.tab === 'HOME' && !visualToolsOpen && flashWanted > Math.max(1, homeRoom);
  const flashLines = flashRows(flash, width, s.tab === 'HOME' && !visualToolsOpen ? Math.max(1, homeRoom + (homeTight ? 1 : 0)) : Math.max(3, Math.floor(termRows / 3)));
  const bodyRows = Math.max(10, termRows - 3 - Math.max(1, flashLines.length));
  // C1b-2: per-receipt coverage from the one verify fact — a receipt is checked
  // iff a receipted verify names a head at or after it; the chain's own state is
  // × broken · ● built · ✓ checked · ◌ stale (receipts appended since the verify)
  const coveredIdx = verified ? recs.findIndex(r => String(r.hash).slice(7, 15) === verified.head) : -1;
  const covered = (r: Receipt | null | undefined): boolean => Boolean(r) && verified?.ok === true && coveredIdx >= 0 && recs.indexOf(r as Receipt) <= coveredIdx;
  const sinceVerify = coveredIdx < 0 ? 0 : Math.max(0, recs.length - 1 - coveredIdx - (recs[coveredIdx + 1]?.kind === 'verify' ? 1 : 0));
  const chainEv: EvidenceState | 'refused' = !chain.ok ? 'refused' : !verified || coveredIdx < 0 ? 'constructed' : !verified.ok ? 'refused' : sinceVerify > 0 ? 'stale' : 'checked';
  // SPEC §04 + director FIX 1: LANES shows RUNS, not connectors. A run is a
  // dispatch sequence per lane (bus) or a receipt group (chain). Active runs
  // first, then the last 12 sealed/refused; idle connectors collapse to one
  // line. FIX 2: durations are real (receipt ms or ts delta). FIX 4: a hash
  // appears only on sealed/refused rows.
  const runRows = useMemo(() => {
    interface R { id: string; lane: string; state: 'running' | 'queued' | 'sealed' | 'REFUSED'; dur: string; hash: string; group: Receipt[]; ticks: number; endedAt: string }
    const fmtMs = (ms: number): string => ms < 1000 ? `${ms}ms` : ms < 60000 ? `${Math.round(ms / 1000)}s` : `${Math.floor(ms / 60000)}m${String(Math.round((ms % 60000) / 1000)).padStart(2, '0')}s`;
    // past runs: group run receipts by their second subject token (clip/lot/plan)
    const groups = new Map<string, Receipt[]>();
    for (const r of recs) {
      if (r.kind !== 'run' && r.kind !== 'verify') continue;
      if (r.status !== 'ok' && r.status !== 'failed' && r.status !== 'denied') continue;
      const parts = String(r.subject).split(' · ');
      const key = parts[1] ?? parts[0];
      groups.set(key, [...(groups.get(key) ?? []), r]);
    }
    const laneOf = (g: Receipt[]): string => {
      const subj = String(g[0].subject);
      return lanes.map(l => l.id).find(id => subj.includes(id)) ?? subj.split(' · ')[0].split(' ')[0];
    };
    const past: R[] = [...groups.entries()].map(([key, g]) => {
      const ts = g.map(r => new Date(r.ts).getTime());
      const delta = Math.max(0, Math.max(...ts) - Math.min(...ts));
      const ms = g.find(r => r.ms != null)?.ms;
      const refusedRec = g.find(r => r.status === 'denied' || r.status === 'failed');
      return {
        id: key, lane: laneOf(g),
        state: refusedRec ? 'REFUSED' as const : 'sealed' as const,
        dur: ms != null ? fmtMs(ms) : fmtMs(delta),
        hash: String((refusedRec ?? g[g.length - 1]).hash).slice(7, 15),
        group: g, ticks: 0, endedAt: new Date(Math.max(...ts)).toISOString(),
      };
    }).sort((a, b) => b.endedAt.localeCompare(a.endedAt));
    const active: R[] = Object.entries(laneLive)
      .filter(([, lv]) => lv.lifecycle !== 'done')
      .map(([lane, lv]) => {
        const running = lv.lifecycle === 'running' || lv.last === 'dispatch.container_started';
        const started = new Date(lv.at).getTime();
        return {
          id: `${lane}·live`, lane,
          state: running ? 'running' as const : 'queued' as const,
          dur: running ? fmtMs(Math.max(0, Date.now() - started)) : '--:--',
          hash: '', group: [], ticks: lv.ticks, endedAt: lv.at,
        };
      });
    return { rows: [...active, ...past.slice(0, 12)], idle: lanes.filter(l => !past.some(p => p.lane === l.id) && !laneLive[l.id]).length };
  }, [recs, lanes, laneLive]);
  const dropFeed = useMemo(() => {
    const out: { lane: string; file: string }[] = [];
    for (const id of Object.keys(SHIPPED_RULES)) {
      try {
        for (const f of readdirSync(join(dropRoot(), id))) out.push({ lane: id, file: f });
      } catch { /* lane dir absent = quiet */ }
    }
    return out;
  }, [recs]);
  const escrowRequester = pendingEscrows[0]
    ? (recs.find(r => r.plan_hash === pendingEscrows[0].plan_hash && !String(r.subject).startsWith('escrow'))?.id
      ?? recs.find(r => String(r.subject).includes(pendingEscrows[0].escrow_id))?.id ?? '—')
    : '—';
  // the receipt the CHAIN detail pane + [o]/[y] act on
  const filteredBase = useMemo(() => {
    const q = s.filter.trim().toLowerCase();
    if (!q) return recs;
    return recs.filter(r => {
      if (String(r.kind).toLowerCase().includes(q)) return true;
      if (String(r.subject).toLowerCase().includes(q)) return true;
      if (String(r.id).toLowerCase().includes(q)) return true;
      if (String(r.hash).toLowerCase().includes(q) || String(r.hash).slice(7).startsWith(q)) return true;
      return JSON.stringify(r).toLowerCase().includes(q); // any field value
    });
  }, [recs, s.filter]);
  const filtered = useMemo(() => (chainLink ? filteredBase.filter(r => runIdOf(r) === chainLink) : filteredBase), [filteredBase, chainLink]);
  const selectedRec = filtered[Math.min(s.selected, Math.max(0, filtered.length - 1))] ?? null;
  // SPEC §06 — MODELS picker: role-grouped, / fuzzy over id/role/notes,
  // pinned float to top (registry order), selection drives Enter/h/p/n.
  const modelsView = useMemo(() => {
    const q = s.filter.trim().toLowerCase();
    const ms = models.filter(m => !q
      || m.id.toLowerCase().includes(q)
      || String(m.role ?? '').toLowerCase().includes(q)
      || String(m.notes ?? '').toLowerCase().includes(q));
    const flat: { role?: string; m?: ModelEntry }[] = [];
    // pinned float to top: roles holding a pinned model sort first (§06)
    const roles = [...new Set(ms.map(m => m.role ?? 'general'))].sort((a, b) => {
      const pa = ms.some(m => (m.role ?? 'general') === a && m.pinned) ? 0 : 1;
      const pb = ms.some(m => (m.role ?? 'general') === b && m.pinned) ? 0 : 1;
      return pa - pb || a.localeCompare(b);
    });
    for (const r of roles) {
      flat.push({ role: r });
      for (const m of ms.filter(x => (x.role ?? 'general') === r)) flat.push({ m });
    }
    return flat;
  }, [models, s.filter]);
  const selectableModels = modelsView.filter(x => x.m).map(x => x.m as ModelEntry);
  // warroom-v2-c4m8: MODELS rows carry FIT + node — the node from node.*
  // receipts, the fit from lanes/swarm/fit.mjs (imported, cached)
  const modelFits = useMemo(() => {
    const m = new Map<string, { node: string; fit: string }>();
    for (const e of selectableModels) {
      const n = w2.nodeForModel(e.id, war2.nodes);
      if (!n) { m.set(e.id, { node: 'edge', fit: '—' }); continue; }
      const f = w2.modelFit(n.id, e.id);
      m.set(e.id, { node: n.id, fit: f === null ? '?' : f ? 'FIT' : 'NOFIT' });
    }
    return m;
  }, [selectableModels, war2.nodes]);
  const selModel = selectableModels[Math.min(s.selected, Math.max(0, selectableModels.length - 1))] ?? null;
  const boards = useMemo(() => {
    const ls = (p: string) => { try { return readdirSync(p).filter(f => !f.startsWith('.')); } catch { return [] as string[]; } };
    // companion/boards (claude's tldraw mission + blueprint boards) join the
    // local blueprints/ and jbone templates in the LIBRARY › BOARDS pane
    const cb = ls(join(process.cwd(), 'companion', 'boards'));
    return {
      templates: ls(join(process.cwd(), 'src', 'jbone', 'templates')).map(f => f.replace(/\.cue$/, '')),
      blueprints: [
        ...cb.filter(f => f.endsWith('.blueprint.json')).map(f => f.replace(/\.blueprint\.json$/, '')),
        ...ls(join(process.cwd(), 'blueprints')).map(f => f.replace(/\.yaml$/, '')),
      ],
      missions: [
        ...cb.filter(f => f.endsWith('.mission.json')).map(f => f.replace(/\.mission\.json$/, '')),
        ...ls(join(process.cwd(), '.timmy', 'missions')),
      ],
    };
  }, []);
  // R9 lead (item B, R7's "unexplained pty-keyboard failure"): the folders beside this one that hold a .timmy, for LIBRARY ›
  // BOARDS' PROJECTS line, read after the first frame, asynchronously and bounded (src/tui/sibling-projects.ts). This render
  // used to list the folder above the current one and check every entry itself, synchronously, with no bound: on a cold disk
  // cache, 33,568 entries in /tmp took 4.1 s, and the keyboard test's first screen stayed blank for 8 s.
  const [projects, setProjects] = useState<SiblingProjects | null>(null);
  useEffect(() => {
    let gone = false;
    void siblingProjects(dirname(process.cwd())).then((found) => { if (!gone) setProjects(found); });
    return () => { gone = true; };
  }, []);
  const costToday = useMemo(() => {
    const day = new Date().toISOString().slice(0, 10);
    return recs.filter(r => String(r.ts).slice(0, 10) === day).reduce((n, r) => n + measuredCostUsd(r), 0);
  }, [recs]);
  const costTodayUnknown = useMemo(() => {
    const day = new Date().toISOString().slice(0, 10);
    return recs.filter(r => String(r.ts).slice(0, 10) === day).reduce((n, r) => n + declaredUnknownCostUsd(r), 0);
  }, [recs]);

  // Use the same snapshot for both budgeting and rendering.
  const unreal = un.unrealRow(recs);
  const houdini = un.houdiniRow(recs);
  const strict = un.modelStrictness();
  const ollamaRows = modelRows(strict, war2.nodes);

  // C5 POLISH — row plans per column (pure; recomputed each render)
  const plans = (() => {
    const runSel = runRows.rows[Math.min(s.selected, Math.max(0, runRows.rows.length - 1))];
    const liveRunning = runSel ? (runSel.state === 'running' || runSel.state === 'queued') : false;
    const handSel = board ? board.hands[Math.min(s.handsRow, Math.max(0, board.hands.length - 1))] : undefined;
    const promptOpen = Boolean(s.handsOn && board && s.handsPrompt && handSel);
    const promptText = promptOpen && board && handSel ? board.prompts?.[handSel.name]?.[ck.ROUNDS[s.handsCol]] ?? '' : '';
    const innerW = (narrow ? width : 74) - 4;
    const promptRows = promptOpen ? (promptText ? wrapText(promptText, innerW).length : 1) : 0;
    const handRows = board ? board.hands.reduce((n, h) => n + 2, 0) : 0;
    // chrome yields before content: specs are built per compact flag and the
    // adaptive fit keeps whichever configuration hides the fewest rows
    const build = (cmp: boolean) => {
    const chrome = 4 + (cmp ? 0 : 1);
    // the tab's own card never folds (priority 6 beats ESCROW's 5)
    const runsS = { id: 'RUNS', fixed: chrome + 1, items: Math.max(1, runRows.rows.length), min: 2, priority: 6 };
    const dropsS = { id: 'DROPS', fixed: chrome, items: Math.max(1, Math.min(6, dropFeed.length)), min: 1, priority: 1 };
    const liveS = { id: 'LIVE', fixed: chrome + (runSel && !liveRunning ? 1 : 0), items: !runSel ? 1 : liveRunning ? 2 : Math.min(8, runSel.group.length), min: 1, priority: 2 };
    const escrowS = pendingEscrows[0] ? [{ id: 'ESCROW', fixed: chrome, items: 3, min: 3, priority: 5 }] : [];
    // MODELS rows = models + the role headers of models in view (the pane keeps
    // only headed roles), so the cap applies to rows; the tab's own card never folds
    const modelsS = { id: 'MODELS', fixed: chrome + 1 + (selModel?.notes ? 1 : 0), items: Math.max(1, modelsView.length), min: 4, priority: 6 };
    const demosS = { id: 'DEMOS', fixed: chrome, items: Math.max(1, demoRows.length * 2), min: 2, priority: s.demoArmed ? 7 : 1 };
    const boardsS = { id: 'BOARDS', fixed: chrome + 4, items: 0, min: 0, priority: 2 };
    // FLEET is the rail's roster: it keeps ten rows (both ● and ○ lanes stay in
    // view) before SKILLS and OLLAMA shrink around it
    const fleetS = { id: 'FLEET', fixed: chrome, items: Math.max(1, lanes.length), min: Math.min(10, Math.max(1, lanes.length)), priority: 3 };
    const ollamaS = { id: 'OLLAMA LOCAL/CLOUD', fixed: chrome, items: Math.max(1, ollamaRows.length), min: 1, priority: 2 };
    const signalS = signalSt ? [{ id: 'SIGNAL', fixed: chrome, items: 3, min: 1, priority: 3 }] : [];
    const skillsS = { id: 'SKILLS', fixed: chrome, items: Math.max(1, war2.projects.reduce((n, pj) => n + 1 + Math.max(1, Math.min(4, pj.skills.length)), 0)), min: 2, priority: 2 };
    // the commander pane is fixed, never covered — and never folded
    const cmdS = { id: 'COMMANDER', fixed: chrome + 4, items: Math.min(8, cmdEvents.length), min: 0, priority: 6 };
    const swarmS = swarmOn ? [{ id: 'SWARM', fixed: chrome + 1 + (war2.presets[swPick.preset] ? 3 : 0) + (war2.runs[0] ? 2 : 1) + 2, items: 0, min: 0, priority: 1 }] : [];
    const handsS = s.handsOn && board ? [{ id: 'HANDS', fixed: chrome + 1 + (promptOpen ? 2 : 0), items: handRows + promptRows, min: 3, priority: 4 }] : [];
    const harnessS = { id: 'HARNESS PANES', fixed: chrome + 3, items: Math.max(1, profile.harnesses.length), min: 3, priority: 3 };
    const engineS = { id: 'ENGINE ROOM', fixed: chrome, items: Math.max(1, war2.nodes.length) + (unreal.present ? 2 : 0) + (houdini.present ? 2 : 0), min: 1, priority: 1 };
    const bulkS = { id: 'BULKHEADS', fixed: chrome, items: Math.max(1, Math.min(5, (war2.runs[0]?.members ?? []).filter(m => m.sandbox && m.sandbox !== 'none').length + Math.min(4, war2.sbx.length))), min: 1, priority: 2 };
    return { runsS, dropsS, liveS, escrowS, modelsS, boardsS, demosS, fleetS, ollamaS, signalS, skillsS, cmdS, swarmS, handsS, harnessS, engineS, bulkS };
    };
    const fit = (pick: (sp: ReturnType<typeof build>) => StackSpec[], reserve = 0) => fitStackAdaptive(cmp => pick(build(cmp)), bodyRows - reserve);
    const chrome = 4 + (compact ? 0 : 1);
    return {
      run: narrow
        ? { left: fit(sp => [sp.runsS, sp.dropsS, sp.liveS, ...sp.escrowS]), rail: fit(() => []) }
        : { left: fit(sp => [sp.runsS, sp.dropsS]), rail: fit(sp => [...sp.signalS, sp.liveS, ...sp.escrowS]) },
      library: narrow
        ? { left: fit(sp => [sp.modelsS, sp.boardsS, sp.demosS], 1), rail: fit(() => []) }
        : { left: fit(sp => [sp.modelsS, sp.boardsS], 1), rail: fit(sp => [sp.demosS, sp.fleetS, sp.ollamaS, sp.skillsS]) },
      command: {
        left: fit(sp => [sp.cmdS, ...sp.swarmS, ...sp.handsS]),
        rail: fit(sp => [sp.harnessS, sp.engineS, sp.bulkS]),
      },
      innerW,
      chainWindow: Math.max(4, bodyRows - 5),
      chatTurns: Math.max(1, Math.floor((bodyRows - chrome - 1) / 3)),
      rainRows: Math.max(1, bodyRows - chrome),
      // HOME keeps its purpose lines in every mode (first-run HOME is untouched):
      // LATEST RECEIPT 7 rows + gap 1 + ACTIVITY chrome 5
      activityRows: Math.max(1, Math.min(10, bodyRows - 13)),
    };
  })();
  PAL = s.mode === 'CHAT' ? DIM : theme;
  return (
    // the root declares its width so frames lay out at the reference grid
    // even when the host stdout reports a different column count; keyed by tab
    // so a tab swap rewrites the WHOLE frame (ink's line-diff otherwise eats
    // the header + first card title on TTYs — PTY evidence, step 6)
    <Box flexDirection="column" width={width} key={`root:${s.tab}`}>
      <Box>
        {(() => {
          // FIX 1 (warroom fixes): header width budget — the brand never
          // wraps, tabs collapse to digits + active label when width demands,
          // segments drop right-to-left. cmdr+spend live on COMMAND line 2.
          const headModel = String(replModel).split('/').pop() ?? '';
          const chainSeg = `  chain ${evidenceGlyph(chainEv)} ${chain.count}${head ? ` · ${head.slice(7, 15)}` : ''}`;
          const busSeg = `  bus ${busLive ? LIVE.on : LIVE.off}`;
          const dropsSeg = `  drops ${drops}`;
          // FIX C (director): 7/7 + no pending escrow + chain ✓ + bus ● ⇒ the
          // orange slot stays empty and says so, in dim mono.
          // R4 (H98): the chat route in effect, never a paid model's name that will not be used (no key: says so). R4 (H103):
          // the setup's route (src/agent/chat-route.ts): the local one in its own words ("chat: local <model> · Ollama")
          const keyNow = keyFound();
          // R4 (H98, journey-2): with the commander connected and an operator token present, chat-send sends the turn there:
          // the top line names that route (the token is looked up only while the commander is connected)
          const chatSeg = `  ${commanderModel || !routeState ? chatRoute({ key: keyNow, model: headModel, short: true, commander: commanderModel }) : routeState.state.words}`;
          const clearSeg = allClear ? ['  nothing needs you'] : [];
          const tabFull = TABS.map((t, i) => (s.tab === t ? ` ${i + 1} ${t} ` : ` ${i + 1} ${t}`));
          const tabColl = TABS.map((t, i) => (s.tab === t ? ` ${i + 1} ${t} ` : ` ${i + 1}`));
          const fixed = 7;
          let tabs = tabFull;
          let segs = [chainSeg, busSeg, dropsSeg, ...clearSeg, chatSeg];
          const tot = (): number => fixed + tabs.join('').length + segs.join('').length;
          if (tot() > width) tabs = tabColl;
          // the chat route stays longest: the drops, then "nothing needs you", then the bus go first
          if (tot() > width) segs = [chainSeg, busSeg, ...clearSeg, chatSeg];
          if (tot() > width) segs = [chainSeg, busSeg, chatSeg];
          if (tot() > width) segs = [chainSeg, chatSeg];
          if (tot() > width) segs = [chainSeg];
          return (
            <>
              <Text bold color={theme.textPrimary}>TIMMY</Text>
              <Text color={theme.textMuted}>  </Text>
              {tabs.map((t, i) => (
                <Text key={TABS[i]} bold={s.tab === TABS[i]} color={s.tab === TABS[i] ? theme.textPrimary : theme.textMuted}>{t}</Text>
              ))}
              {segs.map((sg, i) => (
                <Text key={i} color={i === 0 ? evColor(chainEv, theme) : theme.textMuted} bold={i === 0 && chainEv === 'checked'}>{sg}</Text>
              ))}
            </>
          );
        })()}
      </Box>
      <Text color={theme.line}>{'─'.repeat(width)}</Text>
      {/* SPEC §08: in CHAT the screen underneath stays visible, dimmed (PAL) */}
      {visualToolsOpen ? <VisualToolsPanel active height={Math.max(14, Math.min(24, (process.stdout.rows || 30) - 5))}
        availability={visualAvailability} examplePaths={visualToolExamples()} setup={visualToolsSetup()} runState={visualRun} runStates={visualResults} onRun={runVisual}
        onBack={() => setVisualToolsOpen(false)}
        onOpenArtifact={path => { void import('open').then(m => m.default(path)).catch(() => setFlash('Could not open the retained artifact.')); }}
      /> : <Box flexGrow={1}>
        {/* keyed by tab: panes are stateless, and a fresh mount makes ink
            repaint the whole column — its line-diff drops the first line of a
            swapped column otherwise (PTY evidence, step 6 captures) */}
        {assembled && (<Box flexDirection="column" width={narrow ? width : 74} key={`L:${s.tab}`}>
          {s.tab === 'HOME' && (
            <HomePane
              recs={recs} chain={chain} busLive={busLive} docker={docker}
              fleet={fleet} costToday={costToday} costTodayUnknown={costTodayUnknown} model={policyModel} harness={harness} flash={flash}
              pendingEscrows={pendingEscrows} compact={compact} companionNote={companionNote?.short ?? null} companionQr={companionQr} tight={homeTight}
            />
          )}
          {s.tab === 'RUN' && (
            <RunsPane
              rows={runRows.rows} idle={runRows.idle} selected={Math.min(s.selected, Math.max(0, runRows.rows.length - 1))}
              feed={dropFeed} watched={Object.keys(SHIPPED_RULES)} compact={plans.run.left.compact}
              liveCollapsed={!runRows.rows.some(r => r.state === 'running')}
              maxRuns={plans.run.left.caps.RUNS} maxDrops={plans.run.left.caps.DROPS}
              dropsFolded={plans.run.left.folded.includes('DROPS')} gap={plans.run.left.gap}
            />
          )}
          {narrow && s.tab === 'RUN' && (
            <>
              <Box height={plans.run.left.gap} />
              <Stack gap={plans.run.left.gap}>
                {!plans.run.left.folded.includes('LIVE') && (
                  <LivePane row={runRows.rows[Math.min(s.selected, Math.max(0, runRows.rows.length - 1))]} recs={recs} covered={covered} compact={plans.run.left.compact} maxTail={plans.run.left.caps.LIVE} />
                )}
                {pendingEscrows[0] && !plans.run.left.folded.includes('ESCROW') && <EscrowPane escrow={pendingEscrows[0]} requester={escrowRequester} compact={plans.run.left.compact} />}
              </Stack>
            </>
          )}
          {s.tab === 'RUN' && <FoldedNote folded={plans.run.left.folded} />}
          {s.tab === 'CHAIN' && <ChainPane covered={covered} chainEv={chainEv} sinceVerify={sinceVerify} recs={recs} filtered={filtered} selected={Math.min(s.selected, Math.max(0, filtered.length - 1))} chain={chain} verified={verified} filter={s.filter} link={chainLink} window={plans.chainWindow} />}
          {s.tab === 'CHAT' && <ChatPane recs={recs} covered={covered} maxTurns={plans.chatTurns} compact={compact} />}
          {s.tab === 'COMMAND' && (
            <>
              <Stack gap={plans.command.left.gap}>
                <CommandPane profile={profile} online={commanderOnline} events={cmdEvents} spend={spend} spendUnknown={spendUnknown} handoff={handoff} maxEvents={plans.command.left.caps.COMMANDER} compact={plans.command.left.compact} />
                {swarmOn && !plans.command.left.folded.includes('SWARM') && (
                  <SwarmPane presets={war2.presets} runs={war2.runs} pick={swPick} focus={focusHarness} compact={plans.command.left.compact} />
                )}
                {s.handsOn && board && !plans.command.left.folded.includes('HANDS') && (
                  <HandsPane board={board} recs={recs} covered={covered} row={Math.min(s.handsRow, Math.max(0, board.hands.length - 1))} col={s.handsCol} showPrompt={s.handsPrompt} compact={plans.command.left.compact} maxRows={plans.command.left.caps.HANDS} innerWidth={plans.innerW} />
                )}
              </Stack>
              <FoldedNote folded={plans.command.left.folded} />
            </>
          )}
          {s.tab === 'LIBRARY' && (
            <>
              <Text color={theme.accent} wrap="truncate">[V] VISUAL TOOLS · camera / splats / motion / telemetry</Text>
              <Stack gap={plans.library.left.gap}>
                {!plans.library.left.folded.includes('MODELS') && <ModelsPane view={modelsView} selected={Math.min(s.selected, Math.max(0, selectableModels.length - 1))} sel={selModel} filter={s.filter} compact={plans.library.left.compact} fits={modelFits} maxRows={plans.library.left.caps.MODELS} />}
                {/* FIX 2: BOARDS + PROJECTS live under MODELS on the left */}
                {!plans.library.left.folded.includes('BOARDS') && <BoardsPane boards={boards} projects={projects} compact={plans.library.left.compact} />}
                {narrow && !plans.library.left.folded.includes('DEMOS') && <DemosPane rows={demoRows} sel={demoSel} armed={s.demoArmed} compact={plans.library.left.compact} maxRows={plans.library.left.caps.DEMOS} />}
              </Stack>
              <FoldedNote folded={plans.library.left.folded.map(name => name === 'DEMOS' ? 'DEMOS [D] browse' : name)} />
            </>
          )}
        </Box>)}
        {assembled && !narrow && s.tab === 'CHAT' && (
          <Box flexDirection="column" width={44} marginLeft={2} flexGrow={1} key={`R:${s.tab}`}>
            <LogRain events={activity} maxRows={plans.rainRows} compact={compact} />
          </Box>
        )}
        {assembled && !narrow && s.tab === 'COMMAND' && (
          <Box flexDirection="column" width={44} marginLeft={2} flexGrow={1} key={`R:${s.tab}`}>
            <Stack gap={plans.command.rail.gap}>
            {!plans.command.rail.folded.includes('HARNESS PANES') && <HarnessPanes profile={profile} panes={warPanes} lanes={lanes} recs={recs} compact={plans.command.rail.compact} maxRows={plans.command.rail.caps['HARNESS PANES']}
              menu={{
                harness: focusHarness,
                sandbox: war2.abilities.find(x => x.harness === focusHarness)?.isolation ? 'isolated' : 'none',
                policy: 'open',
                mcp: war2.abilities.find(x => x.harness === focusHarness)?.mcpMode ?? 'none',
                skills: war2.abilities.find(x => x.harness === focusHarness)?.skills.length ?? 0,
                plans: war2.projects[0]?.plans.length ?? 0,
                project: war2.projects[0]?.name ?? 'none',
                drop: war2.projects[0]?.drop.length ?? 0,
                model: String(profile.harnesses.find(x => x.id === focusHarness)?.model ?? profile.commander.model).split('/').pop() ?? '',
              }} />}
            {!plans.command.rail.folded.includes('ENGINE ROOM') && <EnginePane nodes={war2.nodes} unreal={unreal} houdini={houdini} compact={plans.command.rail.compact} maxRows={plans.command.rail.caps['ENGINE ROOM']} />}
            {!plans.command.rail.folded.includes('BULKHEADS') && <BulkheadsPane sbx={war2.sbx} ports={war2.ports} runs={war2.runs} compact={plans.command.rail.compact} maxRows={plans.command.rail.caps.BULKHEADS} />}
            </Stack>
            <FoldedNote folded={plans.command.rail.folded} />
          </Box>
        )}
        {assembled && !narrow && s.tab === 'HOME' && (
          <Box flexDirection="column" width={44} marginLeft={2} flexGrow={1} key={`R:${s.tab}`}>
            <Card title="LATEST RECEIPT" purpose="historical record · inspect its checks">
              {last ? (
                <>
                  <Text bold={covered(last)} color={covered(last) ? theme.seal : theme.structure}>{covered(last) ? '✓' : '●'} {last.hash.slice(0, 15)}</Text>
                  <Text color={theme.textMuted} wrap="truncate">{last.subject} · {stamp(last.ts)} · {ago(last.ts)}</Text>
                </>
              ) : (
                <Text color={theme.textMuted}>no receipts yet — run anything</Text>
              )}
            </Card>
            <Box height={1} />
            <Card title="ACTIVITY" purpose="refusals red only" flexGrow={1}>
              {activity.length === 0 ? (
                <Text color={theme.textMuted}>quiet so far</Text>
              ) : (
                activity.slice(0, plans.activityRows).map((row, i) => (
                  <Text key={i} wrap="truncate">
                    <Text color={row.refused ? theme.refuse : row.sealed ? theme.structure : theme.textMuted}>{row.refused ? '× ' : row.sealed ? '● ' : '· '}</Text>
                    <Text color={row.refused ? theme.danger : theme.textMuted}>{row.line}</Text>
                  </Text>
                ))
              )}
            </Card>
          </Box>
        )}
        {assembled && !narrow && s.tab === 'CHAIN' && (
          <Box flexDirection="column" width={44} marginLeft={2} flexGrow={1} key={`R:${s.tab}`}>
            <DetailPane rec={selectedRec} covered={covered} />
          </Box>
        )}
        {assembled && !narrow && s.tab === 'LIBRARY' && (
          /* FIX 2: FLEET owns the full-height right rail */
          <Box flexDirection="column" width={44} marginLeft={2} flexGrow={1} key={`R:${s.tab}`}>
            <Stack gap={plans.library.rail.gap}>
              {!plans.library.rail.folded.includes('DEMOS') && <DemosPane rows={demoRows} sel={demoSel} armed={s.demoArmed} compact={plans.library.rail.compact} maxRows={plans.library.rail.caps.DEMOS} />}
              {!plans.library.rail.folded.includes('FLEET') && <FleetPane lanes={lanes} policy={policy} compact={plans.library.rail.compact} maxRows={plans.library.rail.caps.FLEET} />}
              {!plans.library.rail.folded.includes('OLLAMA LOCAL/CLOUD') && <OllamaPane rows={ollamaRows} compact={plans.library.rail.compact} maxRows={plans.library.rail.caps['OLLAMA LOCAL/CLOUD']} />}
              {!plans.library.rail.folded.includes('SKILLS') && <SkillsTree projects={war2.projects} compact={plans.library.rail.compact} maxRows={plans.library.rail.caps.SKILLS} />}
            </Stack>
            <FoldedNote folded={plans.library.rail.folded.map(name => name === 'DEMOS' ? 'DEMOS [D] browse' : name)} />
          </Box>
        )}
        {assembled && !narrow && s.tab === 'RUN' && (
          <Box flexDirection="column" width={44} marginLeft={2} flexGrow={1} key={`R:${s.tab}`}>
            <Stack gap={plans.run.rail.gap}>
              {signalSt && !plans.run.rail.folded.includes('SIGNAL') && <SignalPane st={signalSt} compact={plans.run.rail.compact} maxRows={plans.run.rail.caps.SIGNAL} />}
              {!plans.run.rail.folded.includes('LIVE') && (
                <LivePane row={runRows.rows[Math.min(s.selected, Math.max(0, runRows.rows.length - 1))]} recs={recs} covered={covered} compact={plans.run.rail.compact} maxTail={plans.run.rail.caps.LIVE} />
              )}
              {pendingEscrows[0] && !plans.run.rail.folded.includes('ESCROW') && <EscrowPane escrow={pendingEscrows[0]} requester={escrowRequester} compact={plans.run.rail.compact} />}
            </Stack>
            <FoldedNote folded={plans.run.rail.folded} />
          </Box>
        )}
        {/* R4 (H98): as wide as the terminal, its lines wrapped: at left 20 its address (with the token) and its notes made
            the frame wider than a 100-column terminal, and the screen stream draws no frame wider than the terminal, so q
            showed nothing */}
        {s.overlay === 'qr' && (
          <Box position="absolute" top={2} left={1} width={Math.max(40, width - 2)} backgroundColor={theme.surfaceRaised} paddingX={1} flexDirection="column">
            <Text bold color={theme.textPrimary}>COMPANION PAIR</Text>
            {pairLines.map((l, i) => <Text key={`p${i}`} color={theme.textPrimary} wrap="wrap">{l}</Text>)}
            {qrText ? qrText.split('\n').map((l, i) => <Text key={i} color={theme.textPrimary}>{l}</Text>) : null}
            <Text color={theme.textMuted}>[Esc] close</Text>
          </Box>
        )}
        {s.overlay === 'sealconfirm' && (
          <Box position="absolute" top={2} left={20} backgroundColor={theme.surfaceRaised} paddingX={1} flexDirection="column">
            <Text bold color={theme.textPrimary}>SEAL — confirm</Text>
            <Text color={theme.textPrimary}>seal an owner note onto the chain?</Text>
            <Text color={theme.textMuted}>[Enter/s] seal  [Esc] cancel</Text>
          </Box>
        )}
        {s.overlay === 'status' && (
          <Box position="absolute" top={1} left={6} width={width - 12} backgroundColor={PAL.surfaceRaised} paddingX={1} flexDirection="column">
            <Text bold color={PAL.textPrimary}>ORDERS STATUS — [Esc] close</Text>
            {statusLines.slice(0, Math.max(3, bodyRows - 1)).map((l, i) => (
              <Text key={i} bold={l.startsWith('==')} color={l.startsWith('==') ? PAL.textPrimary : l.includes('blocked') ? PAL.warn : PAL.textSecondary} wrap="truncate">{l}</Text>
            ))}
          </Box>
        )}
        {s.overlay === 'refuse' && (
          <Box position="absolute" top={2} left={20} backgroundColor={theme.surfaceRaised} paddingX={1} flexDirection="column">
            <Text bold color={theme.danger}>REFUSE — reason required</Text>
            <Text color={theme.textPrimary}>{`> ${s.input}`}</Text>
            <Text color={theme.textMuted}>[Enter] refuse with reason  [Esc] abandon</Text>
          </Box>
        )}
        {s.overlay === 'newrun' && (
          <Box position="absolute" top={2} left={20} backgroundColor={theme.surfaceRaised} paddingX={1} flexDirection="column">
            <Text bold color={theme.textPrimary}>NEW RUN — pick a lane</Text>
            {lanes.map((l, i) => (
              <Text key={l.id} color={i === s.pick ? theme.textPrimary : l.available ? theme.textSecondary : theme.textMuted}>
                {`${i === s.pick ? '▶' : ' '} ${l.id}${l.available ? '' : '  (not configured)'}`}
              </Text>
            ))}
            <Text color={theme.textMuted}>[j/k] move  [Enter] dispatch  [Esc] back</Text>
          </Box>
        )}
        {s.overlay === 'harnesspick' && (
          <Box position="absolute" top={2} left={20} backgroundColor={theme.surfaceRaised} paddingX={1} flexDirection="column">
            <Text bold color={theme.textPrimary}>HARNESS — who gets this model?</Text>
            {ADAPTERS.map((ad, i) => (
              <Text key={ad.name} color={i === s.pick ? theme.textPrimary : theme.textSecondary}>
                {`${i === s.pick ? '▶' : ' '} ${ad.name}${ad.canOpenRouter() ? '  (openrouter-capable)' : ''}`}
              </Text>
            ))}
            <Text color={theme.textMuted}>[j/k] move  [Enter] write harness.policy  [Esc] back</Text>
          </Box>
        )}
        {s.overlay === 'note' && (
          <Box position="absolute" top={2} left={20} backgroundColor={theme.surfaceRaised} paddingX={1} flexDirection="column">
            <Text bold color={theme.textPrimary}>NOTE — {selModel?.id ?? '—'}</Text>
            <Text color={theme.textPrimary}>{`> ${s.input}`}</Text>
            <Text color={theme.textMuted}>[Enter] save  [Esc] cancel</Text>
          </Box>
        )}
        {/* SPEC §01/§02 — sovereign chat drawer: opaque which-key-style panel
            over the dimmed screen; CHAT mode owns every key but Esc */}
        {/* R4 (H103, D10): a full-width band, so no cell beside it keeps what was drawn under it (at left 10 and 20 columns
            narrower than the terminal, HOME's words showed on both sides of it). Its rows are wrapped, never cut: the
            route's status, the latest messages (a notice the agent gave, the last-resort fallback's included, in full), the
            answer streaming now, and what the last message got instead of a turn. */}
        {s.mode === 'CHAT' && (() => {
          const rows = drawerRows({
            width: Math.max(20, width - 4), max: Math.max(8, bodyRows - 2),
            title: `SOVEREIGN CHAT · ${commanderModel ? `${commanderModel.split('/').pop()} · commander` : routeState ? routeState.state.words.replace(/^chat: /, '') : (chat.model || policy.default || '—')}`,
            // R4 (H87): what is known of the provider: no key, not checked (and how), or what the operator's check found;
            // R4 (H103): on the local route, that route (or why it is not ready); with no route at all, why nothing is sent
            status: drawerStatus(commanderModel ? null : routeState, providerStatusWords({
              hasKey: keyFound(),
              status: chat.modelHealthStatus,
              error: (effectiveAgent as unknown as { lastHealthError?: string } | undefined)?.lastHealthError,
            })),
            messages: chat.messages.slice(-12), streaming: chat.isStreaming ? chat.streamingText : '', notes: chatNotes,
            error: chat.error ? String(chat.error.message) : null, input: s.input,
          });
          return (
            <Box position="absolute" top={2} left={0} width={width} backgroundColor={theme.surfaceRaised} paddingX={2} flexDirection="column">
              {rows.map((r, i) => <Text key={`d${i}`} bold={r.tone === 'title'} color={toneColor(r.tone)}>{r.text || ' '}</Text>)}
            </Box>
          );
        })()}
        {/* R4 (H103, D1d): NEEDS YOU, over everything while it waits: the monitor asks, as the REPL does */}
        {needsYou && (
          <Box position="absolute" top={0} left={0} width={width} backgroundColor={theme.surfaceRaised} paddingX={2} flexDirection="column">
            {needsYouRows(needsYou, Math.max(20, width - 4)).map((r, i) => <Text key={`n${i}`} bold={r.tone === 'needs'} color={toneColor(r.tone)}>{r.text || ' '}</Text>)}
          </Box>
        )}
      </Box>}
      {/* action feedback is global, not a HOME-only line: picker writes from
          LIBRARY/RUN must be visible where they happen. R4 (H103, D7): wrapped, whole words, never cut at the edge */}
      {flashLines.map((line, i) => <Text key={`flash${i}`} color={theme.textPrimary}>{line}</Text>)}
      {/* C5: the key sheet floats over the body (it used to flow below it and
          push the footer past the last row at 80x24) */}
      {s.overlay === 'whichkey' && (
        <Box position="absolute" top={2} left={0}><WhichKeyOverlay mode={s.mode} tab={s.tab} width={width} /></Box>
      )}
      {assembled && !visualToolsOpen && <ShellFooter mode={s.mode} tab={s.tab} chainOk={chain.ok} chainEvidence={chainEv} chainCount={chain.count} busLive={busLive} width={width} model={policy.default ?? undefined} qLabel={companionQr ? 'QR' : 'address'} />}
    </Box>
  );
}

// SPEC §03 — HOME: journey ladder (left, 62 cols) + STATUS strip; the right
// rail lives in ShellV2 (LATEST PROOF + ACTIVITY). Exactly one orange element:
// a pending escrow if one exists (money waiting beats a journey step), else
// the next unsealed step. FIX A: STATUS stretches so no blank band remains.
function HomePane(props: {
  recs: Receipt[]; chain: { ok: boolean; count: number }; busLive: boolean; docker: boolean | null;
  fleet: number; costToday: number; costTodayUnknown: number; model: string; harness: string; flash: string;
  pendingEscrows: Escrow[]; compact: boolean;
  /** R4 (H98): the companion took another port than the one asked for (src/setup/companion-port.ts) */
  companionNote?: string | null;
  /** R4 (H98): q draws a QR code (--lan); otherwise it shows the address */
  companionQr?: boolean;
  /** R4 (H103, D7): the flash needs the gap row between the cards (a long flash on a short terminal) */
  tight?: boolean;
}) {
  const [integrations] = useState(() => integrationCatalog());
  const rows = journeyRows(props.recs, { companionQr: props.companionQr === true });
  const done = rows.filter(r => r.state === 'done').length;
  const escrowOrange = props.pendingEscrows.length > 0;
  return (
    <Box flexDirection="column">
      <Card title="YOUR JOURNEY" purpose={props.compact ? undefined : props.recs.some(r => r.policy === 'human-gated')
        ? 'seven steps · the next unsealed step is the only bold' : 'no operator seal yet — [s] seals your first'}>
        {escrowOrange && (
          <Text bold color={PAL.warn} wrap="truncate">
            {`▶ escrow ${String(props.pendingEscrows[0].escrow_id).slice(0, 12)} · ceiling $${props.pendingEscrows[0].ceiling_usd} awaits lock`}
          </Text>
        )}
        {/* C1b-2: a done step is a CLAIM checked by its receipt (✓); a later step is declared (○, white mark) */}
        {rows.map(r => (
          r.state === 'done' ? (
            <Text key={r.step.id} wrap="truncate">
              <Text bold color={PAL.seal}>{`✓ ${r.step.verb.padEnd(10)}`}</Text>
              <Text color={PAL.textSecondary}>{r.hash.padEnd(12)}</Text>
              <Text color={PAL.textMuted}> {r.fact}</Text>
            </Text>
          ) : r.state === 'next' && !escrowOrange ? (
            <Text key={r.step.id} bold color={PAL.warn} wrap="truncate">{`▶ ${r.step.verb.padEnd(10)} ${r.fact}`}</Text>
          ) : (
            <Text key={r.step.id} wrap="truncate">
              <Text color={PAL.structure}>○ </Text>
              <Text color={PAL.textMuted}>{`${r.step.verb.padEnd(10)} ${r.fact}`}</Text>
            </Text>
          )
        ))}
        {done === rows.length && <Text color={PAL.seal}>journey complete · {done}/{rows.length} sealed</Text>}
      </Card>
      {props.tight ? null : <Box height={1} />}
      <Card title="STATUS" purpose={props.compact ? undefined : 'one line · off is hollow (□ ○), never red'} flexGrow={1}>
        <Text wrap="truncate">
          {/* R4 (H98): a lane program found on PATH has not been run: found (not checked), never "available" */}
          <Text color={PAL.textSecondary}>{`${props.fleet > 0 ? LIVE.on : LIVE.off} fleet · ${props.fleet} found (not checked)`}</Text>
          <Text color={PAL.textMuted}>{`  bus ${props.busLive ? 'activity seen' : 'quiet'}`}</Text>
          <Text color={PAL.textMuted}>{`  ${props.docker ? LIVE.on : LIVE.off} docker ${props.docker ? 'on' : 'off'}`}</Text>
        </Text>
        <Text color={PAL.textMuted} wrap="truncate">
          {`recorded cost $${props.costToday.toFixed(2)}${props.costTodayUnknown ? ` (+${props.costTodayUnknown} declared-unknown)` : ''} · model policy: ${props.model} · harness: ${props.harness}`}
        </Text>
        {props.companionNote ? <Text color={PAL.textPrimary} wrap="truncate">{`${props.companionNote} [q] its address`}</Text> : null}
        <IntegrationStatus entries={integrations} compact={props.compact} muted={PAL === DIM} />
      </Card>
    </Box>
  );
}

// SPEC §05 — CHAIN: receipts list (Telescope-style / filter over any field),
// status column from the chain (OK sealed · — unverified · FAIL refused), and
// the VERIFY strip: the only place "chain ok" is asserted, glowing only after
// a real verify. The fixed detail pane is the right rail (DetailPane).
function ChainPane(props: {
  covered: (r: Receipt) => boolean; chainEv: EvidenceState | 'refused'; sinceVerify: number;
  recs: Receipt[]; filtered: Receipt[]; selected: number; chain: { ok: boolean; count: number };
  verified: null | { ok: boolean; count: number; epochs: number; head: string; at: string; via: string };
  filter: string; link: string | null;
  /** C5: rows the plan allows the list (≤ 20); the window always holds the selection */
  window?: number;
}) {
  const { filtered, selected } = props;
  const win = Math.max(4, Math.min(20, props.window ?? 20));
  const start = Math.min(Math.max(0, selected - (win - 4)), Math.max(0, filtered.length - win));
  const windowRows = filtered.slice(start, start + win);
  const refusals = props.recs.filter(r => r.status === 'denied' || r.status === 'failed').length;
  return (
    <Box flexDirection="column">
      <Text color={PAL.textPrimary}>
        {`RECEIPTS  ${props.link ? `⊗ ${props.link.slice(0, 18)} · [o] unlink · ${filtered.length}` : props.filter ? `/ ${props.filter} · ${filtered.length}/${props.recs.length}` : `${props.recs.length} · [/] filter`}`}
      </Text>
      {windowRows.map((r, i) => {
        const idx = start + i;
        const sel = idx === selected;
        // C1b-2: the row carries ONE evidence state — checked (✓ seal) when a receipted verify
        // covers this receipt, constructed (●) when ok but not yet covered, declared (○) otherwise;
        // a refusal is the REFUSE accent (×), not an evidence state
        const ev = receiptEvidence(r, { verified: props.covered(r) });
        const st = `${evidenceGlyph(ev)}${r.status === 'ok' ? 'OK' : ev === 'refused' ? 'FAIL' : '—'}`;
        const col = evColor(ev);
        const look = ev === 'refused' ? null : evidenceLook(ev);
        // FIX 1 (director): column budget at 120x32 — status 4 · hash 8 ·
        // subject 43 (fills) · env-lock 14 = 72 of the 74-col column, leaving
        // gutter 2 before the DETAIL border (selection is white, no glyph).
        // FIX 3: hash prefix is exactly 8 chars everywhere.
        const statusCell = st.padEnd(5);
        const hashCell = String(r.hash).slice(7, 15);
        const subjectCell = String(r.subject).slice(0, 42).padEnd(42);
        const lockCell = (r.env_lock ? hashOf(r.env_lock as unknown as Record<string, unknown>).slice(7, 15) : '').padEnd(14);
        return (
          <Text key={r.id} wrap="truncate">
            <Text bold={look?.bold} color={col}>{statusCell}</Text>
            <Text color={sel ? PAL.textPrimary : PAL.textSecondary}>{` ${hashCell} ${subjectCell}`}</Text>
            <Text color={PAL.textMuted}>{lockCell}</Text>
          </Text>
        );
      })}
      {filtered.length > windowRows.length && (
        <Text color={PAL.textMuted} wrap="truncate">{moreLine(filtered.length - windowRows.length, 'receipts', '↑↓ scroll')}</Text>
      )}
      <Box height={1} />
      {props.verified ? (
        <>
          <Text bold={props.chainEv === 'checked'} color={evColor(props.chainEv)} wrap="truncate">
            {`${evidenceGlyph(props.chainEv)} chain ${props.chainEv === 'refused' ? 'BROKEN' : 'ok'} · ${props.verified.count} receipts · ${props.verified.epochs} epochs · head ${props.verified.head}${props.chainEv === 'stale' ? ` · ${props.sinceVerify} appended since` : ''}`}
          </Text>
          <Text color={PAL.textMuted} wrap="truncate">
            {`refusals ${refusals} · verified ${stamp(props.verified.at)} via ${props.verified.via.slice(0, 12)}`}
          </Text>
        </>
      ) : (
        <Text color={PAL.textMuted} wrap="truncate">{`— not verified · press [v] · refusals ${refusals}`}</Text>
      )}
    </Box>
  );
}

// SPEC §05 C2 — the detail pane is always visible; fixed fields in schema
// order: prev_hash → hash, kind, policy, ts, via, sources/env_lock, actions.
function DetailPane({ rec, covered }: { rec: Receipt | null; covered: (r: Receipt) => boolean }) {
  if (!rec) {
    return (
      <Card title="DETAIL" purpose="fixed fields · schema names" flexGrow={1}>
        <Text color={PAL.textMuted}>nothing selected</Text>
      </Card>
    );
  }
  const srcs = Array.isArray(rec.sources) ? rec.sources.length : 0;
  // C1b-2: the hash line carries the receipt's own evidence state, the same one its row shows
  const ev = receiptEvidence(rec, { verified: covered(rec) });
  const look = ev === 'refused' ? null : evidenceLook(ev);
  return (
    <Card title="DETAIL" purpose="fixed fields · schema names" flexGrow={1}>
      <Text bold={look?.bold} color={evColor(ev)} wrap="truncate">{`${evidenceGlyph(ev)} prev_hash ${prevLabel8(String(rec.prev_hash))} → hash ${rec.hash.slice(7, 15)}`}</Text>
      <Text color={PAL.textSecondary} wrap="truncate">kind     {rec.kind}</Text>
      <Text color={PAL.textSecondary} wrap="truncate">policy   {rec.policy}</Text>
      <Text color={PAL.textSecondary} wrap="truncate">ts       {stamp(rec.ts)}</Text>
      <Text color={PAL.textSecondary} wrap="truncate">via      {rec.via ?? rec.model_resolved ?? '—'}</Text>
      <Text color={PAL.textSecondary} wrap="truncate">
        {`sources  ${srcs} · env_lock ${rec.env_lock ? hashOf(rec.env_lock as unknown as Record<string, unknown>).slice(7, 15) : '—'}`}
      </Text>
      <Text color={PAL.textMuted} wrap="truncate">actions [v] verify [o] open [y] copy</Text>
      <Box height={1} />
      <Text color={PAL.textMuted} wrap="truncate">{rec.subject}</Text>
      {typedLines(rec).map((l, i) => (
        <Text key={i} color={l.startsWith('⊘') ? PAL.warn : PAL.textSecondary} wrap="truncate">{l}</Text>
      ))}
      {rec.status && rec.status !== 'ok' ? <Text color={PAL.danger} wrap="truncate">status   {rec.status}</Text> : null}
    </Card>
  );
}

// SPEC §04 + FIX 1 — RUN: the list shows RUNS (running orange w/ elapsed +
// progress · queued dim · sealed phosphor w/ duration + hash · REFUSED red
// w/ hash), idle connectors collapse to one line with [n] new run.
interface RunRow { id: string; lane: string; state: 'running' | 'queued' | 'sealed' | 'REFUSED'; dur: string; hash: string; group: Receipt[]; ticks: number; endedAt: string }
function RunsPane(props: {
  rows: RunRow[]; idle: number; selected: number; feed: { lane: string; file: string }[];
  watched: string[]; compact: boolean; liveCollapsed: boolean;
  /** C5: row caps from the plan; DROPS folds into the idle line when the plan says so */
  maxRuns?: number; maxDrops?: number; dropsFolded?: boolean; gap?: number;
}) {
  // a window of maxRuns rows that always holds the selection
  const cap = Math.max(1, props.maxRuns ?? props.rows.length);
  const start = Math.min(Math.max(0, props.selected - (cap - 1)), Math.max(0, props.rows.length - cap));
  const shownRuns = props.rows.slice(start, start + cap);
  const dropsShown = capRows(props.feed, Math.min(6, props.maxDrops ?? 6));
  return (
    <Box flexDirection="column">
      <Card title="RUNS" purpose={props.compact ? undefined : 'sealed ✓ · running ● · queued ○ · REFUSED ×'} overflow={moreLine(props.rows.length - shownRuns.length, 'runs', '↑↓ scroll')}>
        {props.rows.length === 0
          ? <Text color={PAL.textMuted}>no runs yet</Text>
          : shownRuns.map((r, i) => {
            const sel = start + i === props.selected;
            const ev = runEvidence(r.state);
            const col = evColor(ev);
            const look = ev === 'refused' ? null : evidenceLook(ev);
            const bar = r.state === 'running' ? ` ${'▮'.repeat(Math.min(4, r.ticks))}${'▯'.repeat(Math.max(0, 4 - Math.min(4, r.ticks)))}` : '';
            return (
              <Text key={r.id} wrap="truncate">
                <Text color={sel ? PAL.textPrimary : col}>{`${sel ? '▶' : ' '} ${r.lane.slice(0, 13).padEnd(14)}`}</Text>
                <Text bold={look?.bold} color={col}>{`${evidenceGlyph(ev)} ${r.state}`.padEnd(10)}</Text>
                <Text color={PAL.textMuted}>{r.dur.padEnd(7)}</Text>
                <Text color={col}>{r.state === 'running' ? bar : r.hash}</Text>
              </Text>
            );
          })}
        <Text color={PAL.textMuted} wrap="truncate">{`${props.idle} idle${props.dropsFolded ? ` · drops ${props.feed.length ? `${props.feed.length} waiting` : 'quiet'}` : ''} · [n] new run`}</Text>
      </Card>
      {!props.dropsFolded && (
        <>
          <Box height={props.gap ?? 1} />
          <Card title="DROPS" purpose={props.compact ? undefined : `watched: ${props.watched.join(' · ')}`} flexGrow={props.liveCollapsed ? 1 : undefined} overflow={moreLine(dropsShown.more, 'drops')}>
            {props.feed.length === 0
              ? <Text color={PAL.textMuted}>drops quiet — nothing waiting in intake</Text>
              : dropsShown.shown.map((f, i) => (
                <Text key={i} color={PAL.textMuted} wrap="truncate">{`↓ drop/${f.lane}/${f.file} · intake pending`}</Text>
              ))}
          </Card>
        </>
      )}
    </Box>
  );
}

// FIX 3 — LIVE: a running run shows the ticking bar; a sealed/refused run
// shows its sealed log tail (last 8 receipts) + env-lock; with nothing
// selected it collapses to one line so DROPS can grow.
function LivePane(props: { row: RunRow | undefined; recs: Receipt[]; covered: (r: Receipt) => boolean; compact: boolean; maxTail?: number }) {
  const row = props.row;
  if (!row) {
    return (
      <Card title="LIVE" purpose={props.compact ? undefined : 'bus-subscribed · never a poll'}>
        <Text color={PAL.textMuted}>nothing running · [n] new run</Text>
      </Card>
    );
  }
  if (row.state === 'running' || row.state === 'queued') {
    const stage = row.state === 'running' ? Math.min(8, 2 + row.ticks) : 2;
    const bar = '▮'.repeat(stage) + '▯'.repeat(8 - stage);
    const spin = '|/-\\'[row.ticks % 4];
    return (
      <Card title={`LIVE · ${row.lane}`} purpose={props.compact ? undefined : 'bus-subscribed · ticks from events, never a poll'} flexGrow={1}>
        <Text color={PAL.warn}>{`${spin} ${bar} ${row.dur}`}</Text>
        <Text color={PAL.textMuted} wrap="truncate">{`${row.ticks} bus events · ${row.state}`}</Text>
      </Card>
    );
  }
  const tail = row.group.slice(-Math.max(1, Math.min(8, props.maxTail ?? 8)));
  const lockRec = [...row.group].reverse().find(r => r.env_lock);
  const tools = lockRec?.env_lock
    ? Object.entries(lockRec.env_lock.tools).slice(0, 2).map(([n, t]) => `${n} ${String(t.sha256).slice(0, 8)}`)
    : [];
  return (
    <Card title={`LIVE · ${row.lane}`} purpose={props.compact ? undefined : 'sealed log tail + env-lock'} flexGrow={1} overflow={moreLine(row.group.length - tail.length, 'earlier receipts')}>
      {tail.map((r, i) => {
        const ev = receiptEvidence(r, { verified: props.covered(r) });
        const look = ev === 'refused' ? null : evidenceLook(ev);
        return (
          <Text key={i} wrap="truncate">
            <Text bold={look?.bold} color={evColor(ev)}>{evidenceGlyph(ev)}</Text>
            <Text color={ev === 'refused' ? PAL.danger : PAL.textSecondary}>
              {` ${stamp(r.ts)} ${ev === 'refused' ? `${r.status === 'denied' ? 'DEN' : 'FAIL'} ${String(r.subject).slice(0, 22)}` : String(r.subject).slice(0, 27)}`}
            </Text>
          </Text>
        );
      })}
      <Text color={PAL.textSecondary} wrap="truncate">{lockRec ? `env-lock ${tools.join(' · ')}` : 'env-lock —'}</Text>
    </Card>
  );
}

function EscrowPane({ escrow, requester, compact }: { escrow: Escrow; requester: string; compact?: boolean }) {
  return (
    <Card title="ESCROW · NEEDS YOU" purpose={compact ? undefined : 'appears only when something needs you'}>
        <Text bold color={PAL.warn} wrap="truncate">
          {`▶ ○ ${String(escrow.plan_hash).slice(7, 15)} · est $${(escrow.ceiling_usd - escrow.drawn_usd).toFixed(2)}`}
        </Text>
        <Text color={PAL.textMuted} wrap="truncate">{`requested by: ${requester}`}</Text>
        <Text color={PAL.textMuted}>[a] approve  [r] refuse (reason)</Text>
    </Card>
  );
}
/** The MODELS table's column names, in the row's own widths: marker, model 20, ctx 5, $in/$out 10, caps 9, spend 6, node 6, the ◉ mark, fit. */
const MODELS_HEADER = `  ${'model'.padEnd(20)} ${'ctx'.padEnd(5)} ${'$in/$out'.padEnd(10)} ${'caps'.padEnd(9)} ${'spend'.padEnd(6)} ${'node'.padEnd(6)} fit`;
// SPEC §06 — LIBRARY: MODELS picker (role-grouped, fuzzy /, pinned float,
// real spend from receipts), FLEET (● connected / ○ not configured dim, with
// the harness→model route from harness.policy), BOARDS + PROJECTS.
export function ModelsPane(props: {
  view: { role?: string; m?: ModelEntry }[]; selected: number; sel: ModelEntry | null;
  filter: string; compact: boolean; fits?: Map<string, { node: string; fit: string }>;
  maxRows?: number;
}) {
  // windowed list: the catalog is hundreds of models; BOARDS must stay visible —
  // C5: the window is the plan's cap (≤ 16) and the overflow line counts the rest
  // C5: the cap counts ROWS — models plus the role headers of models in view
  // (a role whose models are all out of the window is not drawn) — and the
  // window shrinks until models + headers fit; the overflow line counts the rest
  // Fourth order, step 2: the column header (below) takes one row of the budget.
  const maxRows = Math.max(4, (props.maxRows ?? 22) - 1);
  const modelIdx = props.view.map((r, i) => (r.m ? i : -1)).filter(i => i >= 0);
  // The shell cursor indexes selectable models, not the interleaved role rows.
  const pos = Math.max(0, Math.min(props.selected, modelIdx.length - 1));
  const selectedRow = modelIdx[pos];
  let WIN = Math.max(1, Math.min(16, maxRows));
  let shown: { row: { role?: string; m?: ModelEntry }; g: number }[] = [];
  for (let guard = 0; guard < 24; guard++) {
    // Keep up to three following models, but always retain the selection when
    // role headers shrink the model window below four entries.
    const following = Math.min(3, WIN - 1);
    const from = Math.min(Math.max(0, pos - (WIN - 1 - following)), Math.max(0, modelIdx.length - WIN));
    const winSet = new Set(modelIdx.slice(from, from + WIN));
    const headed = new Set<number>();
    for (const g of winSet) for (let r = g - 1; r >= 0; r--) { if (props.view[r].role) { headed.add(r); break; } }
    shown = props.view.map((row, g) => ({ row, g })).filter(x => (x.row.m ? winSet.has(x.g) : headed.has(x.g)));
    if (shown.length <= maxRows || WIN <= 1) break;
    WIN = Math.max(1, WIN - (shown.length - maxRows));
  }
  const hiddenModels = modelIdx.length - shown.filter(x => x.row.m).length;
  return (
    <Box flexDirection="column">
      <Card title="MODELS" purpose={props.compact ? undefined : `from models.registry · ${props.filter ? `/ ${props.filter}` : '[/] fuzzy filter'} · ${modelIdx.length} models`} flexGrow={1} overflow={moreLine(hiddenModels, 'models', '↑↓ scroll')}>
        {/* Fourth order, step 2 (labels): the columns are named, so no cell, the ◉ fit among them, is a bare mark */}
        {shown.length > 0 ? <Text color={PAL.textMuted} wrap="truncate">{MODELS_HEADER}</Text> : null}
        {shown.length === 0 ? <Text color={PAL.textMuted}>no models match</Text> : shown.map(({ row, g }, i) => {
          if (row.role) return <Text key={`r${i}`} bold color={PAL.textMuted}>{`role: ${row.role} ▾`}</Text>;
          const m = row.m as ModelEntry;
          const sel = g === selectedRow;
          // FIX 1 (director): row budget inside the 71-col panel —
          // model 30 · ctx 5 · $in/$out 10 · caps 9 · spend 6, single-space
          // gutters, role ONLY in the group header, no ellipsis in any cell.
          // FIX 1+3 (close): ctx + $in/$out + caps (tools · vis · reason) come
          // from the catalog cache; dashes ONLY for models the API doesn't list
          const ctxFmt = (c: number): string => (c >= 1e6 ? `${Math.round(c / 1e6)}M` : `${Math.round(c / 1000)}k`);
          const ctx = (m.ctx ? ctxFmt(m.ctx) : '—').padEnd(5);
          // catalog placeholder pricing (negative per-token) is not a price:
          // dashes stay honest and keep the 10-col budget
          const pin = m.price_in !== undefined && m.price_in >= 0 ? m.price_in * 1e6 : null;
          const pout = m.price_out !== undefined && m.price_out >= 0 ? m.price_out * 1e6 : null;
          const fm = (x: number): string => (x % 1 === 0 ? String(x) : x.toFixed(1));
          const price = (pin !== null ? `$${fm(pin)}/$${fm(pout ?? 0)}` : '—/—').padEnd(10);
          const cp = m.supported_parameters ?? [];
          const caps = `${cp.includes('tools') ? 'T' : '·'}${cp.includes('vision') || cp.includes('image') ? 'V' : '·'}${cp.includes('reasoning') ? 'R' : '·'}`.padEnd(9);
          const sp = m.spend_usd ?? 0;
          const spend = (sp < 10 ? `$${sp.toFixed(2)}` : sp < 100 ? `$${sp.toFixed(1)}` : `$${Math.round(sp)}`).padEnd(6).slice(0, 6);
          // warroom-v2-c4m8: FIT + node ride the muted tail; the model column
          // gives up 10 cols so no cell ever needs an ellipsis
          const fit = props.fits?.get(m.id);
          return (
            // pin rides the marker column (✦) so no cell ever overflows the
            // 71-col budget — FIX 1 forbids ellipsis in any cell
            <Text key={m.id} wrap="truncate">
              <Text color={sel ? PAL.textPrimary : PAL.textSecondary}>
                {`${sel ? '▶' : m.pinned ? '✦' : ' '} ${m.id.slice(0, 20).padEnd(20)} ${ctx} ${price}`}
              </Text>
              <Text color={PAL.textMuted}>{` ${caps} ${spend} ${(fit?.node ?? 'edge').slice(0, 6).padEnd(6)}`}</Text>
              {/* C1b-2: FIT is a forecast from pinned constants (lanes/swarm/fit.mjs) — inferred ◉, never a measurement */}
              <Text color={fit ? PAL.generated : PAL.textMuted}>{`${fit ? '◉' : ' '}${(fit?.fit ?? '—').padEnd(5)}`}</Text>
            </Text>
          );
        })}
        {props.sel?.notes ? <Text color={PAL.textMuted} wrap="truncate">{`notes: "${props.sel.notes}"`}</Text> : null}
        <Text color={PAL.textMuted}>[Enter] set policy  [h] harness ▸  [p] pin  [n] note</Text>
      </Card>
    </Box>
  );
}

function FleetPane({ lanes, policy, compact, maxRows }: {
  lanes: { id: string; label: string; available: boolean; install?: string; model?: string }[];
  policy: { default: string | null; scopes: Record<string, string> };
  compact?: boolean; maxRows?: number;
}) {
  const idw = Math.max(...lanes.map(l => l.id.length), 8);
  const fleet = capRows(lanes, maxRows ?? lanes.length);
  return (
    <Card title="FLEET" purpose={compact ? undefined : 'on PATH: found, not checked'} flexGrow={1} overflow={moreLine(fleet.more, 'connectors')}>
      {fleet.shown.map(l => {
        // FIX 3: policy-followers read "→ <model> (policy)"; a harness scope
        // wins with "(harness)"; "policy unset" is unreachable after first run
        const scope = policy.scopes[`harness:${l.id}`];
        // FIX 2 (close): never cut a fleet name mid-token — the id column is
        // as wide as the longest fleet id; the route's model segment breaks at
        // a hyphen boundary if it cannot fit whole.
        const model = String(scope ?? policy.default ?? '');
        let last = model.split('/').pop() ?? '';
        const routeBudget = 40 - 2 - idw - 1 - (scope ? '(harness) '.length : '(policy) '.length);
        if (last.length > routeBudget) {
          const cut = last.lastIndexOf('-', routeBudget);
          last = cut > 0 ? last.slice(0, cut) : last.slice(0, routeBudget);
        }
        const route = !l.available
          ? 'not_configured'
          : scope ? `(harness) ${last}`
            : policy.default ? `(policy) ${last}`
              : 'policy unset';
        return (
          <Text key={l.id} color={l.available ? PAL.textPrimary : PAL.textMuted} wrap="truncate">
            {`${l.available ? LIVE.on : LIVE.off} ${l.id.padEnd(idw)} ${route}`}
          </Text>
        );
      })}
    </Card>
  );
}

function BoardsPane(props: { boards: { templates: string[]; blueprints: string[]; missions: string[] }; projects: SiblingProjects | null; compact?: boolean }) {
  const b = props.boards;
  return (
    <Card title="BOARDS" purpose={props.compact ? undefined : 'mission · blueprint · template'}>
      {([['mission   ', b.missions], ['blueprint ', b.blueprints], ['template  ', b.templates]] as [string, string[]][]).map(([label, names]) => (
        <Text key={label} color={PAL.textSecondary} wrap="truncate">{`${label}${names.length ? `${names.slice(0, 2).join(' · ')}${names.length > 2 ? ` +${names.length - 2}` : ''}` : '—'}`.slice(0, 72)}</Text>
      ))}
      {/* C1a (ui-v3-t9r2): the same bound as the board rows — two names + a count — so the
          no-ellipsis gate holds wherever the checkout lives (this row lists sibling folders) */}
      <Text color={PAL.textMuted} wrap="truncate">{siblingProjectsWords(props.projects).slice(0, 70)}</Text>
    </Card>
  );
}

// warroom-t3b1 — CHAT tab: transcript rises from the bottom (you · thinking
// dim · answer · turn receipt hash); LOG RAIN falls in the right rail.
function ChatPane({ recs, maxTurns, compact, covered }: { recs: Receipt[]; maxTurns?: number; compact?: boolean; covered: (r: Receipt) => boolean }) {
  const all = recs.filter(r => r.kind === 'chat');
  const turns = all.slice(-Math.max(1, Math.min(10, maxTurns ?? 10)));
  return (
    <Box flexDirection="column" justifyContent="flex-end" flexGrow={1}>
      <Card title="CHAT · sovereign" purpose={compact ? undefined : 'transcript rises from the bottom'} flexGrow={1} overflow={moreLine(all.length - turns.length, 'earlier turns')}>
        {turns.length === 0 ? <Text color={PAL.textMuted}>no turns yet — type to talk to the commander-backed chat</Text> : turns.map(r => {
          const src = Array.isArray(r.sources) ? r.sources as { role?: string; text?: string }[] : [];
          const you = src.find(x => x.role === 'user')?.text;
          return (
            <Box key={r.id} flexDirection="column">
              {/* R4 (H103): a turn of the chat session keeps its prompt as a hash only (receipt v2.1: nothing raw is sealed) */}
              <Text color={PAL.textPrimary} wrap="truncate">{you !== undefined ? `you: ${you.slice(0, 100)}` : `you: (kept as its hash, ${String(r.prompt_hash ?? '').slice(0, 8) || 'none'})`}</Text>
              <Text color={PAL.textSecondary} wrap="truncate">{`${String(r.subject).replace('chat.turn · ', 'answer · ').slice(0, 100)}`}</Text>
              <Text wrap="truncate">
                <Text bold={covered(r)} color={covered(r) ? PAL.seal : PAL.structure}>{covered(r) ? '✓' : '●'}</Text>
                <Text color={PAL.textMuted}>{`${r.hash.slice(7, 15)} · ${formatCostUsd(r)}`}</Text>
              </Text>
            </Box>
          );
        })}
      </Card>
    </Box>
  );
}

function LogRain({ events, maxRows, compact }: { events: { line: string; refused: boolean; sealed: boolean }[]; maxRows?: number; compact?: boolean }) {
  return (
    <Card title="LOG RAIN" purpose={compact ? undefined : 'bus events enter at the top, falling, dimming'} flexGrow={1}>
      {events.length === 0 ? <Text color={PAL.textMuted}>quiet</Text> : events.slice(0, Math.max(1, Math.min(14, maxRows ?? 14))).map((e, i) => (
        <Text key={i} wrap="truncate">
          <Text color={e.refused ? PAL.refuse : e.sealed ? PAL.structure : PAL.textMuted}>{e.refused ? '× ' : e.sealed ? '● ' : '· '}</Text>
          <Text color={e.refused ? PAL.danger : i < 3 ? PAL.textSecondary : PAL.textMuted}>{e.line.slice(0, 38)}</Text>
        </Text>
      ))}
    </Card>
  );
}

// COMMAND tab left: the commander pane — fixed, never covered.
function CommandPane(props: {
  profile: warroom.WarProfile; online: boolean; events: CommanderEvent[];
  spend: number; spendUnknown: number; handoff: { harness: string; model: string } | null;
  maxEvents?: number; compact?: boolean;
}) {
  return (
    <Box flexDirection="column" flexGrow={1}>
      <Card title={`COMMANDER · ${props.profile.commander.model}`} purpose={props.compact ? undefined : props.online ? `ws${LIVE.on} connected — events below` : `ws${LIVE.off} offline — set TIMMY_COMMANDER_WS`}>
        {/* FIX 1 (warroom fixes): cmdr + spend moved out of the header here */}
        <Text color={PAL.textMuted} wrap="truncate">{`cmdr ${props.profile.commander.model} ws${props.online ? LIVE.on : LIVE.off}`}</Text>
        <Text color={PAL.textPrimary} wrap="truncate">{`spend $${props.spend.toFixed(4)}${props.spendUnknown ? ` (+${props.spendUnknown} declared-unknown)` : ''}${props.handoff ? ` · handoff→${props.handoff.harness}` : ''}`}</Text>
        <Text color={PAL.textMuted} wrap="truncate">[m] model [M] harness-model [K] handoff [X] kill</Text>
        <Text color={PAL.textMuted} wrap="truncate">[t] toggle [b] body [f] fusion [g] gen [1-6] focus</Text>
        {props.events.slice(0, Math.max(0, Math.min(8, props.maxEvents ?? 8))).map((e, i) => (
          <Text key={i} color={PAL.textSecondary} wrap="truncate">{`${e.kind ?? 'event'} ${(e.text ?? '').slice(0, 50)}`}</Text>
        ))}
      </Card>
    </Box>
  );
}

// COMMAND tab right: harness panes = tmux PTYs; header name·model·state,
// color from connector, height by activity weight.
function HarnessPanes(props: {
  profile: warroom.WarProfile; panes: warroom.WarPane[]; lanes: { id: string; available: boolean }[]; recs: Receipt[];
  menu?: { harness: string; sandbox: string; policy: string; mcp: string; skills: number; plans: number; project: string; drop: number; model: string };
  compact?: boolean; maxRows?: number;
}) {
  const hs = capRows(props.profile.harnesses, props.maxRows ?? props.profile.harnesses.length);
  return (
    <Card title="HARNESS PANES" purpose={props.compact ? undefined : 'tmux PTYs · height = activity weight'} flexGrow={1} overflow={moreLine(hs.more, 'harnesses')}>
      {props.menu && (
        <>
          {/* warroom-v2-c4m8: the pane header carries the bulkhead line and
              the project-folder menu for the focused harness */}
          <Text color={PAL.textMuted} wrap="truncate">{`sbx ${props.menu.sandbox.slice(0, 8).padEnd(8)} · ${props.menu.policy.slice(0, 6).padEnd(6)} · mcp ${props.menu.mcp.slice(0, 5)}`}</Text>
          <Text color={PAL.textMuted} wrap="truncate">{`sk ${String(props.menu.skills).padStart(2)} · pl ${String(props.menu.plans).padStart(2)} · ${props.menu.project.slice(0, 8).padEnd(8)} · dp ${String(props.menu.drop).padStart(2)} · ${props.menu.model.slice(0, 12)}`}</Text>
        </>
      )}
      {hs.shown.map((h, i) => {
        const pane = props.panes.find(pn => pn.name === h.id);
        const lane = props.lanes.find(l => l.id === h.id);
        const refused = props.recs.some(r => (r.status === 'denied' || r.status === 'failed') && String(r.subject).includes(h.id));
        // FIX 2 (warroom fixes): one fixed vocabulary at fixed width —
        // off · idle · think · resp · REFUSED; cells slice, never ellipsize
        const state = refused ? 'REFUSED' : !pane ? 'off' : h.weight >= 3 ? 'resp' : h.weight === 2 ? 'think' : 'idle';
        const col = refused ? PAL.danger : !lane || !lane.available ? PAL.textMuted : state === 'resp' ? PAL.textPrimary : state === 'think' ? PAL.warn : PAL.textSecondary;
        return (
          <Text key={h.id} color={col} wrap="truncate">
            {`${i + 1} ${h.id.slice(0, 10).padEnd(10)} ${String((h.model ?? 'cmdr').split('/').pop()).slice(0, 12).padEnd(12)} ${state.padEnd(8)} h=${String(pane?.height ?? 0).padStart(2)}`}
          </Text>
        );
      })}
      <Text color={PAL.textMuted} wrap="truncate">{props.panes.length ? 'war room live · tmux -t timmy-war' : 'not started · timmy profile --restore'}</Text>
    </Card>
  );
}

// warroom-v2-c4m8 — SWARM sub-tab ([w]): the cue-vetted presets, the schema
// pickers, the live run header (members · spent · tokens_thinking · judge ·
// policy, air-gap glyph on closed runs), and the harness agents under the
// focused harness. Launch/kill drive lanes/swarm/swarm.mjs — never a copy.
function SwarmPane(props: {
  presets: w2.SwarmPreset[]; runs: w2.SwarmRun[];
  pick: { preset: number; topology: number; size: number; budget: number; judge: number; policy: number };
  focus: string; compact?: boolean;
}) {
  const p = props.presets[props.pick.preset] ?? null;
  const run = props.runs[0] ?? null;
  const underAll = props.presets
    .flatMap(x => x.members.filter(m => m.kind === 'harness' && m.harness === props.focus).map(m => ({ from: x.name, id: m.id, role: m.role ?? '' })))
    .concat((run?.members ?? []).filter(m => m.kind === 'harness' && m.harness === props.focus).map(m => ({ from: run?.preset ?? '?', id: m.id, role: m.role ?? '' })));
  const under = underAll.filter((u, i) => underAll.findIndex(x => x.id === u.id) === i);
  return (
    <Card title="SWARM" purpose={props.compact ? undefined : props.presets.length ? `${props.presets.length} presets · cue-vetted` : 'lanes/swarm/presets empty'} flexGrow={1}>
      <Text color={PAL.textPrimary} wrap="truncate">{`preset ${(p ? p.name : 'none').padEnd(14)} [ ] cycle`}</Text>
      {p && (
        <>
          <Text color={PAL.textSecondary}>{`topology ${TOPOLOGIES[props.pick.topology].padEnd(11)} members ${String(Math.min(props.pick.size + 1, p.members.length)).padStart(2)}/${String(p.members.length).padStart(2)}`}</Text>
          <Text color={PAL.textSecondary}>{`size     ${String(props.pick.size + 1).padEnd(11)} budget  $${BUDGETS[props.pick.budget].toFixed(2)}`}</Text>
          <Text color={PAL.textSecondary}>{`judge    ${JUDGES[props.pick.judge].padEnd(11)} policy  ${POLICIES[props.pick.policy]}`}</Text>
        </>
      )}
      {run ? (
        <>
          <Text color={run.ok ? PAL.structure : PAL.danger} wrap="truncate">
            {`${run.ok ? '●' : '×'}${run.closed ? '⊘' : ' '} ${run.preset.slice(0, 12).padEnd(12)} n=${String(run.size).padStart(2)} $${run.usd.toFixed(4)} tk${String(run.tokensThinking).padStart(4)} ${run.judge.slice(0, 10).padEnd(10)} ${run.policy}${run.airgap ? ` ag${run.airgap.egress}` : ''}`}
          </Text>
          <Text color={PAL.textMuted} wrap="truncate">{`  run ${run.id.slice(0, 16)}`}</Text>
        </>
      ) : (
        <Text color={PAL.textMuted}>no swarm runs yet — [l] launches the pick</Text>
      )}
      <Text color={PAL.textMuted} wrap="truncate">{`under ${props.focus.slice(0, 8)}: ${under.length ? under.slice(0, 3).map(u => u.id).join(',') : 'no harness agents'}`}</Text>
      <Text color={PAL.textMuted}>[w] close [T S U J P] pick [l] launch [X] kill</Text>
    </Card>
  );
}

// warroom-v2-c4m8 — ENGINE ROOM: fleet/nodes.json for identity, node.*
// receipts for reachable · memory · loaded models · tok-per-s.
function EnginePane(props: { nodes: w2.NodeStat[]; unreal: un.UnrealRow; houdini: un.HoudiniRow; compact?: boolean; maxRows?: number }) {
  // C5: one flat list of rows so the plan's cap applies across nodes
  const lines: { text: string; color: string; ev?: EvidenceState }[] = props.nodes.length === 0
    ? [{ text: 'fleet/nodes.json missing', color: PAL.textMuted }]
    : props.nodes.map(n => ({
      // C1b-2: reachable = measured by a node.* receipt (checked ✓); otherwise nodes.json only declares it (○)
      ev: (n.reachable ? 'checked' : 'declared') as EvidenceState,
      color: n.reachable ? PAL.textPrimary : PAL.textMuted,
      text: `${n.id.slice(0, 7).padEnd(7)} ${n.reachable ? 'up  ' : 'down'} ${(n.memGb ? `${n.memGb}G` : 'mem?').padEnd(5)} ${String(n.models.length).padStart(2)}mdl ${(n.tokPerS ? `${Math.round(n.tokPerS)}t/s` : 't/s?').padEnd(6)}`,
    }));
  if (props.unreal.present) lines.push(
    { color: PAL.textSecondary, text: `unreal  proj ${props.unreal.root.padEnd(6)} RC ${props.unreal.rc ? 'ok  ' : 'miss'} Py ${props.unreal.py}` },
    { color: PAL.textMuted, text: `  last render ${props.unreal.lastRender ? `${props.unreal.lastRender.hash} ${props.unreal.lastRender.stage}` : 'none yet (collector pending)'}` },
  );
  if (props.houdini.present) lines.push(
    { color: PAL.textSecondary, text: `houdini ${props.houdini.version.slice(0, 10)} ${props.houdini.installed ? 'inst' : 'miss'} · ${props.houdini.bridge.slice(0, 8)}` },
    { color: PAL.textMuted, text: `  drop ${String(props.houdini.dropRuns).padStart(2)} runs · tpl ${String(props.houdini.templates).padStart(2)} proven ${String(props.houdini.proven).padStart(2)}` },
  );
  const rows = capRows(lines, props.maxRows ?? lines.length);
  return (
    <Card title="ENGINE ROOM" purpose={props.compact ? undefined : 'fleet/nodes.json + node receipts'} overflow={moreLine(rows.more, 'rows')}>
      {rows.shown.map((l, i) => (
        <Text key={i} wrap="truncate">
          {l.ev ? <Text bold={evidenceLook(l.ev).bold} color={evColor(l.ev)}>{`${evidenceGlyph(l.ev)} `}</Text> : null}
          <Text color={l.color}>{l.text}</Text>
        </Text>
      ))}
    </Card>
  );
}

// ui-next — keep every model in the budget; truncation has an honest overflow row.
function modelRows(strict: un.StrictRow[], nodes: w2.NodeStat[]) {
  const local = nodes.flatMap(n => n.models.map(m => ({ m, n: n.id })));
  const cloud = strict.filter(r => !local.some(l => l.m === r.model));
  return [
    ...local.map(l => {
      const f = w2.modelFit(l.n, l.m);
      return { id: l.m, tag: 'local', fit: f === true ? 'FIT' : f === false ? 'NOFIT' : '?', schema: strict.find(r => r.model === l.m)?.schema ?? 'never' };
    }),
    ...cloud.map(c => ({ id: c.model, tag: 'cloud', fit: 'edge', schema: c.schema })),
  ];
}
function OllamaPane(props: { rows: ReturnType<typeof modelRows>; compact?: boolean; maxRows?: number }) {
  const lines = props.rows.length ? props.rows.map(r => `${r.id.split('/').pop()?.slice(0, 18).padEnd(18) ?? '—'} ${r.tag.padEnd(5)} ${r.fit.padEnd(5)} ${r.schema.slice(0, 7)}`) : ['no models measured'];
  const rows = capRows(lines, props.maxRows ?? 8);
  return (
    <Card title="OLLAMA LOCAL/CLOUD" purpose={props.compact ? undefined : 'FIT + schema strictness'} overflow={moreLine(rows.more, 'rows')}>
      {rows.shown.map((line, i) => <Text key={i} color={props.rows.length ? PAL.textSecondary : PAL.textMuted} wrap="truncate">{line}</Text>)}
    </Card>
  );
}

// ui-next — SIGNAL shares the rail budget while the game is live.
function SignalPane(props: { st: un.SignalState; compact?: boolean; maxRows?: number }) {
  const lines = [
    { color: PAL.textSecondary, text: `round ${String(props.st.round).padStart(2)} · ${props.st.status}` },
    { color: PAL.textSecondary, text: `Attention ${String(props.st.attention).padStart(2)}/20 · ledger ${props.st.rows} rows` },
    { color: PAL.textMuted, text: `reserved $${props.st.reserved.toFixed(2)} · cp ${props.st.receipt}` },
  ];
  const rows = capRows(lines, props.maxRows ?? lines.length);
  return (
    <Card title="SIGNAL" purpose={props.compact ? undefined : `the-signal game · ${props.st.label}`} pill={{ kind: 'muted', label: props.st.label }} overflow={moreLine(rows.more, 'rows')}>
      {rows.shown.map((line, i) => <Text key={i} color={line.color} wrap="truncate">{line.text}</Text>)}
    </Card>
  );
}

// warroom-v2-c4m8 — BULKHEADS: sbx sandboxes (lanes/sandbox runs + sandboxed
// swarm members), live docker ports, and the network policy that bounds them.
function BulkheadsPane(props: { sbx: w2.SbxRun[]; ports: Record<string, string>; runs: w2.SwarmRun[]; compact?: boolean; maxRows?: number }) {
  const memberRows = (props.runs[0]?.members ?? [])
    .filter(m => m.sandbox && m.sandbox !== 'none')
    .map(m => ({ id: m.id, sandbox: String(m.sandbox), ports: '—', policy: props.runs[0]?.policy ?? '—' }));
  const sbxRows = props.sbx.slice(0, 4).map(r => ({
    id: r.id.slice(3, 11), sandbox: r.sandbox,
    ports: Object.entries(props.ports).find(([name]) => name.includes(r.id.slice(3, 8)))?.[1].split('->')[0].trim() ?? 'none',
    policy: '—',
  }));
  const allRows = [...memberRows, ...sbxRows];
  const rows = allRows.slice(0, Math.max(1, Math.min(5, props.maxRows ?? 5)));
  return (
    <Card title="BULKHEADS" purpose={props.compact ? undefined : 'sbx sandboxes · ports · policy'} flexGrow={1} overflow={moreLine(allRows.length - rows.length, 'sandboxes')}>
      {rows.length === 0 ? (
        <Text color={PAL.textMuted}>{Object.keys(props.ports).length ? 'docker up · no sandboxes' : 'no sandboxes · docker quiet'}</Text>
      ) : rows.map((r, i) => (
        <Text key={`${r.id}${i}`} color={PAL.textSecondary} wrap="truncate">
          {`${r.id.slice(0, 10).padEnd(10)} ${r.sandbox.slice(0, 9).padEnd(9)} ${r.ports.slice(0, 12).padEnd(12)} ${r.policy.slice(0, 6)}`}
        </Text>
      ))}
    </Card>
  );
}

/** Historical receipt references, never current-run evidence qualification. */
export function DemosPane(props: { rows: un.DemoRow[]; sel: number; armed: boolean; compact?: boolean; maxRows?: number }) {
  const window = un.demoWindow(props.rows, props.sel, props.maxRows ?? 8);
  return <Card title={props.armed ? 'DEMOS · [ ] Enter' : 'DEMOS · [D] browse'}
    purpose={props.compact ? undefined : 'historical refs · no current proof'}
    overflow={moreLine(window.more, 'families', '[ ] selects')}>
    {props.rows.length === 0 ? <Text color={PAL.textMuted}>no demo families recorded</Text> : window.shown.map((row, index) =>
      <React.Fragment key={row.id}>
        <Text color={window.start + index === window.index ? PAL.seal : PAL.textSecondary} wrap="truncate">{`${window.start + index === window.index ? '▶' : ' '} ${row.family} · ${row.status}`}</Text>
        <Text color={PAL.textMuted} wrap="truncate">{`  PRED ${row.prediction.seal ?? '—'} EV ${row.evidence.seal ?? '—'}`}</Text>
      </React.Fragment>)}
  </Card>;
}

// warroom-v2-c4m8 — LIBRARY › SKILLS: the project folders' skill trees, read
// through fleet/harness-menu.mjs; [f] opens the yazi pane on the folder.
function SkillsTree(props: { projects: w2.ProjectRow[]; compact?: boolean; maxRows?: number }) {
  // C5: the tree flattens to rows so the plan's cap applies across projects
  const lines: { text: string; color: string }[] = [];
  for (const pj of props.projects) {
    lines.push({ color: PAL.textSecondary, text: `${pj.name.slice(0, 14)}/ ${pj.budget !== null ? `$${pj.budget}` : ''}` });
    for (const sk of pj.skills.slice(0, 4)) lines.push({ color: PAL.textMuted, text: `  └ ${sk.slice(0, 36)}` });
    if (pj.skills.length === 0) lines.push({ color: PAL.textMuted, text: '  └ (no skills)' });
  }
  const rows = capRows(lines, props.maxRows ?? lines.length);
  return (
    <Card title="SKILLS" purpose={props.compact ? undefined : 'project folders · [f] yazi'} flexGrow={1} overflow={moreLine(rows.more, 'rows')}>
      {props.projects.length === 0 ? (
        <Text color={PAL.textMuted}>no project folders</Text>
      ) : rows.shown.map((l, i) => <Text key={i} color={l.color} wrap="truncate">{l.text}</Text>)}
    </Card>
  );
}

// ui-cockpit-k7m3 — HANDS sub-tab (beside SWARM): rows are hands, columns are
// rounds R0–R4. The board is private overlay data (.timmy/private/cockpit/
// board.json, mode 700, gitignored) so this pane renders ONLY when the owner
// imported one — a fresh install never shows it. [Enter] opens the cursor
// cell's full prompt; the viewer is height-bounded and says so when it clips.
function HandsPane(props: { board: ck.Board; recs: Receipt[]; covered: (r: Receipt) => boolean; row: number; col: number; showPrompt: boolean; compact?: boolean; maxRows?: number; innerWidth?: number }) {
  const { board, row, col } = props;
  const hand = board.hands[row];
  const stateColor = (st: string): string =>
    st === 'STOP' ? PAL.danger
      : st === 'needs-approval' ? PAL.warn
        : st === 'HOLD' ? PAL.textPrimary
          : st === 'running' ? PAL.accent
            : PAL.textMuted;
  const promptText = hand ? board.prompts?.[hand.name]?.[ck.ROUNDS[col]] ?? '' : '';
  const innerW = Math.max(20, props.innerWidth ?? 70);
  const promptAll = props.showPrompt && hand ? (promptText ? wrapText(promptText, innerW) : ['no prompt recorded for this cell']) : [];
  // C5 POLISH — the plan's cap is split hands-first around the cursor row
  // (2 rows per hand); the prompt viewer takes the rest, pre-wrapped at the
  // card's inner width so its rows are exact; ONE overflow line names
  // whatever is hidden (hands and/or prompt lines).
  const perHand = board.hands.map(() => 2);
  const cap = props.maxRows ?? Number.MAX_SAFE_INTEGER;
  const handsBudget = Math.max(perHand[row] ?? 2, cap - Math.min(promptAll.length, 3));
  let from = row;
  let to = Math.min(board.hands.length, row + 1);
  let used = perHand[row] ?? 0;
  for (;;) {
    let grew = false;
    if (to < board.hands.length && used + perHand[to] <= handsBudget) { used += perHand[to]; to += 1; grew = true; }
    if (from > 0 && used + perHand[from - 1] <= handsBudget) { used += perHand[from - 1]; from -= 1; grew = true; }
    if (!grew) break;
  }
  const hiddenHands = board.hands.length - (to - from);
  const promptBudget = Math.max(0, cap - used);
  const promptCut = promptAll.length > promptBudget;
  const shown = promptCut ? promptAll.slice(0, Math.max(0, promptBudget - 1)) : promptAll;
  const notes = [
    hiddenHands ? `${hiddenHands} more hands · ↑↓ scroll` : '',
    promptCut ? `${promptAll.length - shown.length} more lines · full text in board.json` : '',
  ].filter(Boolean);
  return (
    <Card title="HANDS" purpose={props.compact ? undefined : `${board.hands.length} hands · R0–R4 · [Enter] prompt`} flexGrow={1} overflow={notes.length ? `▾ ${notes.join(' · ')}` : undefined}>
      <Text bold color={PAL.textMuted} wrap="truncate">{'HAND        TOOL      RD  STATE            SEAL     ' + ck.ROUNDS.map(r => r.padStart(3)).join('')}</Text>
      {board.hands.slice(from, to).map((h, k) => {
        const i = from + k;
        const sel = i === row;
        return (
          <React.Fragment key={h.name}>
            <Box>
              <Text bold={sel} color={sel ? PAL.textPrimary : PAL.textSecondary}>
                {h.name.slice(0, 10).padEnd(12) + h.tool.slice(0, 8).padEnd(10) + h.round.padEnd(4)}
              </Text>
              <Text bold={sel || h.state === 'needs-approval'} color={stateColor(h.state)}>{h.state.padEnd(17)}</Text>
              {(() => {
                // C1b-2: a board's last_seal is a declared string until a receipt carries it;
                // that receipt is constructed until a verify covers it, checked after
                const h8 = h.lastSeal && h.lastSeal !== '—' ? h.lastSeal.slice(7, 15) : '';
                const rec = h8 ? props.recs.find(r => String(r.hash).slice(7, 15) === h8) : undefined;
                const ev: EvidenceState | 'refused' | null = !h8 ? null : rec ? receiptEvidence(rec, { verified: props.covered(rec) }) : 'declared';
                const look = ev && ev !== 'refused' ? evidenceLook(ev) : null;
                return ev
                  ? <Text bold={look?.bold} color={evColor(ev)}>{`${evidenceGlyph(ev)}${h8}`.padEnd(9)}</Text>
                  : <Text color={PAL.textMuted}>{'· —'.padEnd(9)}</Text>;
              })()}
              {ck.ROUNDS.map((r, c) => {
                const has = Boolean(board.prompts?.[h.name]?.[r]);
                const cur = sel && c === col;
                return (
                  <Text key={r} bold={cur} inverse={cur} color={cur ? PAL.textPrimary : has ? PAL.accent : PAL.textMuted}>
                    {(has ? '●' : '·').padStart(3)}
                  </Text>
                );
              })}
            </Box>
            <Text color={PAL.textMuted} wrap="truncate">{`  ${h.worktree} · ${h.order}`.slice(0, 68)}</Text>
          </React.Fragment>
        );
      })}
      {props.showPrompt && hand && (
        <>
          <Box height={1} />
          <Text bold color={PAL.accent} wrap="truncate">{`prompt ${hand.name} ${ck.ROUNDS[col]}`}</Text>
          {shown.map((l, i) => (<Text key={i} color={promptText ? PAL.textPrimary : PAL.textMuted} wrap="truncate">{l || ' '}</Text>))}
        </>
      )}
    </Card>
  );
}

// ui-cockpit-k7m3 C5 — the note a stack shows for the cards its plan folded away
function FoldedNote({ folded }: { folded: readonly string[] }) {
  const line = foldedLine(folded);
  return line ? <Text color={PAL.textMuted} wrap="truncate">{line}</Text> : null;
}

// ui-cockpit-k7m3 C5 — a column of cards with one gap row between the ones that render
function Stack({ gap, children }: { gap: number; children: React.ReactNode }) {
  const kids = React.Children.toArray(children);
  return <>{kids.flatMap((k, i) => (i ? [<Box key={`gap-${i}`} height={gap} />, k] : [k]))}</>;
}
