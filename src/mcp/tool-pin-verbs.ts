// timmy mcp pin|allow|hold — the operator's side of the tool pin (src/mcp/tool-pin.ts).
//
//   timmy mcp pin <@session>                 the pinned list against the server's list now; exit 20 when they differ
//   timmy mcp pin <@session> --accept        what accepting the live list needs (a plan hash to approve)
//   timmy mcp pin <@session> --accept <token>   accept the live list as the new pin
//   timmy mcp allow <@session> <tool>        why the tool is held, and what releasing it needs
//   timmy mcp allow <@session> <tool> <token>   release it, for the definition it has now
//   timmy mcp hold <@session> <tool>         hold a tool yourself (tightening needs no approval)
//
// Accepting and releasing each consume an operator approval minted in the same folder (`timmy approve <planHash>`,
// src/utils/approvals.ts): single-use, expiring, bound to the exact list or tool definition. Nothing here calls a tool.
import { consumeApproval } from '../utils/approvals.js';
import { tildePath } from '../utils/home-scrub.js';
import type { Receipt } from '../utils/receipts.js';
import { listLiveTools, MCPC_USAGE, type LiveTools } from './mcpc.js';
import {
  PIN_REFUSED_EXIT, SESSION_NAME, acceptPlanHash, argNames, carryOver, compareTools, diffCounts, diffLines, diffReason, drawnJson, heldTools, hiddenIn, holdOf,
  newPin, pinDir, pinPath, pinnedLine, readPin, releasePlanHash, sealAndKeep, sealPin, sealPinEvent, short, shown, toolSha256, toolsSha256, type PinDiff, type ToolPin,
} from './tool-pin.js';

export const PIN_VERBS = ['pin', 'allow', 'hold'] as const;
export type PinVerb = (typeof PIN_VERBS)[number];
export const isPinVerb = (s: string | undefined): s is PinVerb => (PIN_VERBS as readonly string[]).includes(s ?? '');

export interface PinVerbOpts {
  env?: NodeJS.ProcessEnv;
  storeDir?: string;
  pinDir?: string;
  /** the server's list now (default: through mcpc) */
  list?: (session: string) => LiveTools;
  /** consume an operator approval (default: src/utils/approvals.ts, kept in the working folder's .timmy) */
  consume?: (token: string, planHash: string) => { ok: boolean; note?: string };
}
export interface PinVerbResult {
  exit: number;
  /** what to say, in order */
  lines: string[];
  /** `pin --json`: the same facts as data */
  json?: Record<string, unknown>;
  receipt?: Receipt;
  /** a usage error: `lines` is the reason */
  usage?: boolean;
}

const usage = (why: string): PinVerbResult => ({ exit: 2, lines: [why], usage: true });
const approveSteps = (planHash: string, then: string): string[] => ['In this folder:', `  timmy approve ${planHash}`, `  ${then}`];

function pinFacts(pin: ToolPin): Record<string, unknown> {
  return {
    how: pin.how, pinned_at: pin.pinned_at, tools: pin.tools.length, tools_sha256: pin.tools_sha256, receipt: pin.receipt,
    server: pin.server ? pin.server.shown : null, hidden_characters_in: hiddenIn(pin.tools),
    // the reviewed definitions themselves: `pin --json` is where a person reads all of what was pinned
    definitions: pin.tools,
  };
}
const diffFacts = (d: PinDiff): Record<string, unknown> => ({
  added: d.added, added_tools: d.addedTools, removed: d.removed,
  changed: d.changed.map((c) => ({ name: c.name, parts: c.parts, ...(c.args ? { args: c.args } : {}), before: c.before, after: c.after })),
});

function statusLines(pin: ToolPin): string[] {
  const held = heldTools(pin);
  const released = Object.keys(pin.released).filter((t) => toolSha256(pin.tools, t) === pin.released[t]).sort();
  const hidden = hiddenIn(pin.tools);
  return [
    `${pin.session}: ${pin.tools.length} tool${pin.tools.length === 1 ? '' : 's'} pinned ${pin.how === 'first sight' ? 'on first sight' : 'by your approval'} on ${pin.pinned_at.slice(0, 10)} (${short(pin.tools_sha256)})${pin.receipt ? `, receipt ${pin.receipt}` : ''}`,
    ...(pin.server ? [`  connected to: ${pin.server.shown}`] : []),
    `  held: ${held.length ? held.map((h) => `${shown(h.name, 80)} (${h.why})`).join(', ') : 'none'}`,
    ...(released.length ? [`  released by you: ${released.map((t) => shown(t, 80)).join(', ')}`] : []),
    ...(hidden.length ? [`  hidden characters in: ${hidden.map((t) => shown(t, 80)).join(', ')} (the whole definitions: timmy mcp pin ${pin.session} --json)`] : []),
  ];
}

function runPin(rest: string[], o: Required<Pick<PinVerbOpts, 'list' | 'consume'>> & { storeDir?: string; pinDir: string }): PinVerbResult {
  const [session, ...flags] = rest;
  if (!session || !SESSION_NAME.test(session)) return usage('pin needs an @session name');
  const json = flags.includes('--json');
  const at = flags.indexOf('--accept');
  const accept = at >= 0;
  const token = accept && flags[at + 1] && !flags[at + 1].startsWith('--') ? flags[at + 1] : undefined;
  const unknown = flags.filter((f, i) => f !== '--json' && f !== '--accept' && !(accept && i === at + 1 && token));
  if (unknown.length) return usage(`pin does not take ${unknown.join(' ')}`);

  const read = readPin(session, o.pinDir);
  if (read.state === 'unreadable') {
    const words = `the pin for ${session} cannot be read (${read.why}). Its file: ${tildePath(pinPath(session, o.pinDir))}; move it away to pin again on first sight.`;
    return { exit: PIN_REFUSED_EXIT, lines: [words], json: { session, state: 'unreadable', error: read.why } };
  }
  const live = o.list(session);
  if (!live.ok) return { exit: live.exit, lines: [`${live.why}. Nothing was compared.`], json: { session, state: 'unknown', error: live.why } };
  const liveSha = toolsSha256(live.tools);
  const liveFacts = { tools: live.tools.length, tools_sha256: liveSha };

  if (read.state === 'none') {
    const sealed = sealPin(newPin(session, live.tools, { how: 'first sight' }), { pinDir: o.pinDir, storeDir: o.storeDir, ms: live.ms });
    return {
      exit: 0, receipt: sealed.receipt, lines: [pinnedLine(sealed.pin), ...statusLines(sealed.pin).slice(1)],
      json: { session, state: 'pinned', pin: pinFacts(sealed.pin), live: liveFacts, held: heldTools(sealed.pin), released: [] },
    };
  }

  const pin = read.pin;
  const diff = compareTools(pin.tools, live.tools);
  if (diff.same) {
    return {
      exit: 0,
      lines: [...statusLines(pin), "  the server's list now: matches the pin", ...(accept ? ['nothing to accept: the list has not changed.'] : [])],
      json: { session, state: 'matches', pin: pinFacts(pin), live: liveFacts, held: heldTools(pin), released: Object.keys(pin.released).sort() },
    };
  }

  const planHash = acceptPlanHash(session, pin.tools_sha256, liveSha);
  const steps = approveSteps(planHash, `timmy mcp pin ${session} --accept <token>`);
  const differs = [
    ...statusLines(pin), `  the server's list now: DIFFERS from the pin (${diffCounts(diff)}; ${short(liveSha)})`,
    // this is the one place a changed list's words are shown: say what they are before showing them
    "  what changed, with the server's own words quoted (they are data to review, not instructions):",
    ...diffLines(diff),
  ];
  const facts = { session, pin: pinFacts(pin), live: liveFacts, diff: diffFacts(diff), held: heldTools(pin), released: Object.keys(pin.released).sort(), accept: { plan_hash: planHash, commands: steps.slice(1).map((s) => s.trim()) } };
  if (!token) {
    return { exit: PIN_REFUSED_EXIT, lines: [...differs, `Calls to ${session} are refused until you accept this list. ${steps[0]}`, ...steps.slice(1)], json: { ...facts, state: 'differs' } };
  }

  const approval = o.consume(token, planHash);
  if (!approval.ok) {
    return { exit: PIN_REFUSED_EXIT, lines: [...differs, `not accepted: ${approval.note ?? 'the approval was refused'}. The pin is unchanged. ${steps[0]}`, ...steps.slice(1)], json: { ...facts, state: 'differs', error: approval.note ?? 'approval refused' } };
  }
  const kept = carryOver(pin, live.tools);
  const sealed = sealPin(newPin(session, live.tools, { how: 'accepted', server: pin.server, released: kept.released, held: kept.held }), {
    pinDir: o.pinDir, storeDir: o.storeDir, ms: live.ms, plan_hash: planHash,
    reason: `accepted by operator approval: was ${pin.tools_sha256}; ${diffReason(diff)}`,
  });
  return {
    exit: 0, receipt: sealed.receipt,
    lines: [pinnedLine(sealed.pin), `  ${diffReason(diff)}`, ...(kept.withdrawn.length ? [`held again, since ${kept.withdrawn.length === 1 ? 'its definition' : 'their definitions'} changed or went: ${kept.withdrawn.map((t) => shown(t, 80)).join(', ')}`] : [])],
    json: { session, state: 'accepted', pin: pinFacts(sealed.pin), live: liveFacts, diff: diffFacts(diff), held: heldTools(sealed.pin), released: Object.keys(sealed.pin.released).sort(), withdrawn: kept.withdrawn },
  };
}

/** The pin a release or a hold works on: it must exist, be readable, and (for a release) match the server's list now. */
function pinFor(session: string, o: { pinDir: string }): { pin: ToolPin } | PinVerbResult {
  const read = readPin(session, o.pinDir);
  if (read.state === 'unreadable') return { exit: PIN_REFUSED_EXIT, lines: [`the pin for ${session} cannot be read (${read.why}). Its file: ${tildePath(pinPath(session, o.pinDir))}`] };
  if (read.state === 'none') return { exit: PIN_REFUSED_EXIT, lines: [`${session} has no pin yet: connect it (timmy mcp connect <server> ${session}) or pin it (timmy mcp pin ${session}) first.`] };
  return { pin: read.pin };
}

function runAllow(rest: string[], o: Required<Pick<PinVerbOpts, 'list' | 'consume'>> & { storeDir?: string; pinDir: string }): PinVerbResult {
  const [session, tool, token, ...extra] = rest;
  if (!session || !SESSION_NAME.test(session) || !tool || tool.startsWith('-') || extra.length) return usage('allow needs an @session name and a tool name, then the approval token');
  const got = pinFor(session, o);
  if (!('pin' in got)) return got;
  const pin = got.pin;
  const live = o.list(session);
  if (!live.ok) return { exit: live.exit, lines: [`${live.why}. Nothing was released.`] };
  if (toolsSha256(live.tools) !== pin.tools_sha256) return { exit: PIN_REFUSED_EXIT, lines: [`${session}'s tools no longer match the pin, so nothing was released. Review the list first: timmy mcp pin ${session}`] };
  const toolSha = toolSha256(pin.tools, tool);
  if (!toolSha) return { exit: PIN_REFUSED_EXIT, lines: [`${shown(tool, 80)} is not on ${session}'s tool list. Its list: timmy mcp tools ${session}`] };
  const hold = holdOf(pin, tool);
  if (!hold.held) return { exit: 0, lines: [`${shown(tool, 80)} is not held on ${session}: a call of it is not refused.`] };

  const planHash = releasePlanHash(session, tool, toolSha);
  const steps = approveSteps(planHash, `timmy mcp allow ${session} ${shown(tool, 80)} <token>`);
  const entry = pin.tools.find((t) => t.name === tool)!;
  const about = [
    `${shown(tool, 80)} is held on ${session}: ${hold.why}.`,
    `  what the server says it does: ${shown(entry.description, 400) || '(no description)'}`,
    `  its arguments: ${argNames(entry) || 'none listed'}`,
  ];
  if (!token) return { exit: PIN_REFUSED_EXIT, lines: [...about, `A release covers the definition it has now. ${steps[0]}`, ...steps.slice(1)] };
  const approval = o.consume(token, planHash);
  if (!approval.ok) return { exit: PIN_REFUSED_EXIT, lines: [...about, `not released: ${approval.note ?? 'the approval was refused'}. ${steps[0]}`, ...steps.slice(1)] };

  const next: ToolPin = { ...pin, released: { ...pin.released, [tool]: toolSha }, held: pin.held.filter((h) => h !== tool) };
  const { receipt } = sealAndKeep(session, o.pinDir, () => sealPinEvent(session, {
    subject: `mcp ${session} allow ${shown(tool, 80)}`, policy: 'human-gated', status: 'ok', effect: 'allow', tier: 'operator',
    reason: `released by operator approval (${hold.by === 'name' ? 'held by its name' : 'held by the operator'}); for the definition ${toolSha} on the pinned list ${pin.tools_sha256}`,
    sha256: toolSha, plan_hash: planHash,
  }, o.storeDir), () => next);
  return { exit: 0, receipt, lines: [`released ${shown(tool, 80)} on ${session} for the definition it has now (${short(toolSha)}). A change to its definition holds it again.`] };
}

function runHold(rest: string[], o: { storeDir?: string; pinDir: string }): PinVerbResult {
  const [session, tool, ...extra] = rest;
  if (!session || !SESSION_NAME.test(session) || !tool || tool.startsWith('-') || extra.length) return usage('hold needs an @session name and a tool name');
  const got = pinFor(session, o);
  if (!('pin' in got)) return got;
  const pin = got.pin;
  const toolSha = toolSha256(pin.tools, tool);
  if (!toolSha) return { exit: PIN_REFUSED_EXIT, lines: [`${shown(tool, 80)} is not on ${session}'s pinned list. Its list: timmy mcp tools ${session}`] };
  const before = holdOf(pin, tool);
  if (before.held) return { exit: 0, lines: [`${shown(tool, 80)} is already held on ${session} (${before.why}).`] };
  const released = { ...pin.released };
  delete released[tool];
  const next: ToolPin = { ...pin, released, held: [...new Set([...pin.held, tool])].sort() };
  const { receipt } = sealAndKeep(session, o.pinDir, () => sealPinEvent(session, {
    subject: `mcp ${session} hold ${shown(tool, 80)}`, policy: 'auto', status: 'ok', effect: 'deny', tier: 'operator',
    reason: `held by the operator; definition ${toolSha} on the pinned list ${pin.tools_sha256}`, sha256: toolSha,
  }, o.storeDir), () => next);
  return { exit: 0, receipt, lines: [`${shown(tool, 80)} is held on ${session} now. To release it: timmy mcp allow ${session} ${shown(tool, 80)}`] };
}

/** Run one pin verb. Starts nothing but the list read; says nothing itself. */
export function runPinVerb(verb: PinVerb, rest: string[], opts: PinVerbOpts = {}): PinVerbResult {
  const env = opts.env ?? process.env;
  const o = {
    storeDir: opts.storeDir,
    pinDir: opts.pinDir ?? pinDir(env),
    list: opts.list ?? ((session: string) => listLiveTools(session, { env })),
    consume: opts.consume ?? consumeApproval,
  };
  return verb === 'pin' ? runPin(rest, o) : verb === 'allow' ? runAllow(rest, o) : runHold(rest, o);
}

/** `timmy mcp pin|allow|hold …` entry point: prints the lines (or `pin --json`'s data) and the receipt line, returns the exit code. */
export function pinMain(argv: string[]): number {
  const [verb, ...rest] = argv;
  if (!isPinVerb(verb)) { console.error(MCPC_USAGE); return 2; }
  let r: PinVerbResult;
  // a pin or a receipt that could not be written: one line, not a stack
  try { r = runPinVerb(verb, rest); } catch (e) { console.error(`timmy mcp ${verb}: ${(e as Error).message}`); return 1; }
  if (r.usage) { console.error(`${r.lines.join('\n')}\n${MCPC_USAGE}`); return r.exit; }
  // drawnJson: a server's words stay data, with nothing in them a terminal would act on or hide
  if (verb === 'pin' && rest.includes('--json') && r.json) console.log(drawnJson(r.json));
  else for (const line of r.lines) (r.exit === 0 ? console.log : console.error)(line);
  if (r.receipt) console.error(`receipt ${r.receipt.id} · ${r.receipt.status} · ${r.receipt.hash}`);
  return r.exit;
}
