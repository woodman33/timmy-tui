// What a note on the Master board grows (round R24, slice 4; the operator's order of 2026-12-09: "notes should use rigs or
// pydantic ais deepagent fork into subagent nodes … green add, brown branch … focus on real nodes … wire it all").
//
//   BRANCH (brown)  the note is forked to a hand outside the main workflow: a real session, started with the note as its one
//                   task (a harness's own one-task form: `rig -p`, `pydantic-deep run`, `pi -p` …), or opened and typed
//                   into when the harness has no such form. The person's own act; the text is in no plan or receipt.
//   ADD (green)     the note is an order, added to the main workflow: sent to the agent as a turn of the conversation, in the
//                   order the orders were added; while a turn runs it waits on the board and goes in when that turn was
//                   answered. After any other end the line stands still until a person adds again.
//   HARVEST         a terminal's last screen, brought back to the board as a note, so side work can be added in turn.
//   TRACE           the board with only one lineage lit: what a node grew from, and what grew from it.
//
// Pure: it imports nothing (not tldraw, not React), so Node's tests run it. The board's node code and the dock read it.

/** The word a one-task program holds where the task goes (src/session/harnesses.ts: TASK_WORD). */
export const TASK_WORD = '{task}';
/** The most characters of a note that go to a hand as its task (src/session/contract.ts: TASK_MAX is 4000; a note holds 2000). */
export const BRIEF_MAX = 2000;

/** The two colours this page adds to the board's palette (tldraw's own theme colours: master.jsx registers them). */
export const BARK = '#B97A45';
export const LEAF = '#28C840';

/**
 * A limb: the page's own arrow of one of these kinds. `color` is the board palette's name; `dash`, `size`, `head` and `route`
 * are tldraw's own arrow props (`route` is its `kind`: an elbow arrow runs out of one node's side, along the strip between
 * two columns, and into the other's side, so on a tidy board a limb crosses no node). A branch is drawn by hand; an add is
 * a solid shoot into the trunk; a harvest is dotted, the way back.
 */
export const LIMB = Object.freeze({
  branch: Object.freeze({ kind: 'branch', color: 'timmy-bark', dash: 'draw', size: 'm', head: 'dot', route: 'elbow', word: 'branch' }),
  add: Object.freeze({ kind: 'add', color: 'timmy-leaf', dash: 'solid', size: 'm', head: 'arrow', route: 'elbow', word: 'add' }),
  harvest: Object.freeze({ kind: 'harvest', color: 'timmy-bark', dash: 'dotted', size: 's', head: 'arrow', route: 'elbow', word: 'harvest' }),
});
export const LIMB_KINDS = Object.freeze(Object.keys(LIMB));

const SIDE = Object.freeze({ left: Object.freeze({ x: 0, y: 0.5 }), right: Object.freeze({ x: 1, y: 0.5 }), top: Object.freeze({ x: 0.5, y: 0 }), bottom: Object.freeze({ x: 0.5, y: 1 }) });
/**
 * The sides a limb leaves one node and enters the other by: the two that face each other. `a` and `b` are the two nodes'
 * boxes ({ x, y, w, h }), `a` the one the limb starts at. One beside the other: out of the side towards it, in by the side
 * towards the first (so the limb runs in the room between them, never through a node standing over or under either). One
 * over the other, their spans overlapping sideways: bottom to top. Answers { start, end, sides: [from, to] }, each end a
 * point of the node's own box (0..1), which is what tldraw binds an arrow's end to.
 */
export function limbSides(a, b) {
  const ok = (r) => r && [r.x, r.y, r.w, r.h].every(Number.isFinite);
  if (!ok(a) || !ok(b)) return null;
  const pair = (from, to) => ({ start: SIDE[from], end: SIDE[to], sides: [from, to] });
  const stacked = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0 && (a.y + a.h <= b.y || b.y + b.h <= a.y);
  if (stacked) return a.y <= b.y ? pair('bottom', 'top') : pair('top', 'bottom');
  return b.x + b.w / 2 <= a.x + a.w / 2 ? pair('left', 'right') : pair('right', 'left');
}

// ── hands: what a note can be branched to ───────────────────────────────────────────────────────────────────────────────

/** The shell as a hand: the note's runnable block (or the whole note) runs as one command, then the terminal has ended. */
export const SHELL_HAND = Object.freeze({
  id: 'shell', label: 'shell command', found: true, way: 'task', form: `/bin/sh -c ${TASK_WORD}`,
  about: 'Runs the note’s first shell block, or the whole note, as one command (/bin/sh -c). It is not `timmy md`: none of that runner’s gates apply.',
});

/**
 * The hands of this Timmy, as GET /api/master/state lists its harnesses: each with how a branch reaches it.
 * `task`: the harness has a one-task form, so the note is its one task and it ends when it has answered;
 * `brief`: it is opened like any terminal and the note is typed into it.
 */
export function handsOf(harnesses) {
  const rows = (Array.isArray(harnesses) ? harnesses : []).filter((h) => h && typeof h.id === 'string').map((h) => ({
    id: h.id, label: h.label || h.id, found: !!h.found, way: h.task ? 'task' : 'brief',
    form: h.task ? String(h.task) : `${h.program || h.id}, then the note is typed in`,
    about: h.task ? `Starts ${String(h.task)} with the note as its one task; it ends when it has answered.` : `Opens ${h.program || h.id} and types the note in; it stays open.`,
  }));
  return [...rows.filter((h) => h.found), SHELL_HAND, ...rows.filter((h) => !h.found)];
}

/**
 * The hands a Branch goes to: the ones the person chose that are still on this computer. A choice of none is a choice (the
 * Branch menu then asks for one). Before any choice was made, or when none of the chosen ones is on this computer, it is
 * the first hand that can take a task. A test hand (`way: 'copy'`, master-tests.js) is never chosen by itself: a person ticks it.
 */
export function chosenHands(hands, remembered) {
  const here = (hands || []).filter((h) => h.found);
  if (Array.isArray(remembered)) {
    const kept = remembered.filter((id) => here.some((h) => h.id === id));
    if (kept.length || remembered.length === 0) return kept;
  }
  const first = here.find((h) => h.way === 'task' && h.id !== 'shell') || here.find((h) => h.id !== 'shell' && h.way !== 'copy') || here.find((h) => h.id === 'shell');
  return first ? [first.id] : [];
}

const FENCE = /(^|\n)[ \t]*(```+|~~~+)[ \t]*([A-Za-z0-9_+-]*)[^\n]*\n([\s\S]*?)\n[ \t]*\2[ \t]*(?=\n|$)/g;
const SHELLS = new Set(['', 'sh', 'bash', 'zsh', 'shell', 'console']);

/** A note's fenced blocks, in order: { lang, code }. (The fence grammar of Markdown; `timmy md` reads the same fences.) */
export function blocksOf(text) {
  const out = [];
  const s = String(text ?? '').replace(/\r\n?/g, '\n');
  for (const m of s.matchAll(FENCE)) out.push({ lang: m[3].toLowerCase(), code: m[4].replace(/\s+$/, '') });
  return out.filter((b) => b.code.trim());
}

/**
 * What the shell hand runs for a note: its first shell block when it has one, else the whole note.
 * Answers { code, from: 'block' | 'note', blocks }.
 */
export function runnableOf(text) {
  const blocks = blocksOf(text);
  const sh = blocks.find((b) => SHELLS.has(b.lang));
  if (sh) return { code: sh.code, from: 'block', blocks: blocks.length };
  return { code: String(text ?? '').trim(), from: 'note', blocks: blocks.length };
}

/** A note's text as a task: trimmed, at most BRIEF_MAX characters. */
export const briefOf = (text) => String(text ?? '').replace(/\r\n?/g, '\n').trim().slice(0, BRIEF_MAX);

/**
 * The request the companion takes (POST /api/master/sessions) to branch a note to a hand, and what is typed in afterwards
 * when the hand has no one-task form. Answers { req, typed } or { error } (with `skip` when only this hand is refused).
 *
 * `harvested`: the note is a terminal's screen (Harvest made it), so its text is what a program printed, not the person's
 * own words. A harness may be given it as a task, as the agent may be given it as an order. The shell hand may not: it
 * would RUN it, and a model's words never start a program (the session service's rule, src/session/service.ts; a person
 * copies what they want run into a note of their own).
 */
export function branchRequest(hand, text, agents = false, harvested = false) {
  if (!hand || !hand.id) return { error: 'No hand was chosen.' };
  const brief = briefOf(text);
  if (!brief) return { error: 'Write the note first: a branch is given what the note says.' };
  if (hand.id === 'shell' && harvested) return { error: 'Not run by the shell: this note is a terminal’s screen, not your own words. Copy what you want run into a note of your own.', skip: true };
  if (hand.id === 'shell') {
    const run = runnableOf(brief);
    if (!run.code) return { error: 'The note has nothing to run.' };
    return { req: { program: ['/bin/sh', '-c', TASK_WORD], task: run.code, agents: !!agents }, typed: '', ran: run };
  }
  if (hand.way === 'task') return { req: { harness: hand.id, task: brief, agents: !!agents }, typed: '' };
  return { req: { harness: hand.id, agents: !!agents }, typed: brief };
}

// ── orders: notes added to the main workflow ────────────────────────────────────────────────────────────────────────────

/**
 * An order's states: it waits on the board, it is the turn that runs, then how that turn ended. Two more say what the page
 * does NOT know: `held`, it was still waiting when the page was closed (the page that opens next sends nothing by itself: the
 * person adds it again), and `unseen`, it was sent, and the page was loaded again (or its turn replaced) before it ended.
 */
export const ORDER_STATES = Object.freeze(['queued', 'sent', 'done', 'failed', 'stopped', 'refused', 'held', 'unseen']);
/** The states in which a note is an order of the workflow (it waits, runs, or was sent): a held one is a note again. */
export const isOrder = (order) => !!order && !!order.state && order.state !== 'held';
const ENDED = { done: 'done', stopped: 'stopped', failed: 'failed', refused: 'refused' };

/** A turn's phase (the app's store) as the order's state once it ended; null while it runs. */
export const orderStateOf = (phase) => ENDED[phase] || null;

/**
 * How an order's turn ended, read from the page's turn (the app's store) once it no longer runs; null while it runs.
 * A stream that broke is the page's connection, not the turn: the companion may still be answering it, so nothing here
 * says how it ended (`unseen`). The companion's own word for an end is its `done` event, or its error's `lines`.
 */
export function orderEndOf(turn) {
  if (!turn) return 'unseen';
  if (turn.phase === 'running' || turn.phase === 'stopping') return null;
  const state = orderStateOf(turn.phase);
  if (!state) return 'unseen';
  if (state === 'failed' && !turn.done && !Array.isArray(turn.lines)) return 'unseen';
  return state;
}

/**
 * Whether the line goes on by itself after the page's last turn: only after a turn that was answered, or when the page has
 * run none. After a turn that failed, was stopped or refused, or whose end the page did not see, the next order waits for a
 * person (Add on it): a model that is down, or a turn the companion still runs, would otherwise take every order in line.
 */
export const lineGoesOn = (turn) => !turn || turn.phase === 'done';

/** Why the line stands still, in words for the order that is next in it. */
export function lineStopWords(turn) {
  const end = orderEndOf(turn);
  const what = end === 'stopped' ? 'the turn before it was stopped' : end === 'refused' ? 'the turn before it was refused' : end === 'failed' ? 'the turn before it failed' : 'this page lost sight of the turn before it';
  return `${what}. Add (G) sends it`;
}

/** The order to send next: the one that has waited longest. `notes`: [{ id, order }]. Answers its id, or null. */
export function nextOrder(notes) {
  let best = null;
  for (const n of notes || []) {
    if (!n || !n.order || n.order.state !== 'queued') continue;
    if (!best || String(n.order.at || '') < String(best.order.at || '') || (String(n.order.at || '') === String(best.order.at || '') && String(n.id) < String(best.id))) best = n;
  }
  return best ? best.id : null;
}

/** Where a waiting order stands in line (1 = next), among `notes`. */
export function orderPlace(notes, id) {
  const waiting = (notes || []).filter((n) => n && n.order && n.order.state === 'queued').sort((a, b) => String(a.order.at || '').localeCompare(String(b.order.at || '')) || String(a.id).localeCompare(String(b.id)));
  const i = waiting.findIndex((n) => n.id === id);
  return i < 0 ? 0 : i + 1;
}

/** An order's state in words, for its node: never a colour alone. */
export function orderWords(order, place = 0) {
  if (!order || !order.state) return '';
  if (order.state === 'queued') return order.why ? `waiting: ${order.why}` : place > 1 ? `waiting, ${place - 1} ahead of it` : 'waiting for the turn that runs to end';
  if (order.state === 'sent') return 'in the workflow: its turn is running';
  if (order.state === 'done') return 'added: its turn was answered';
  if (order.state === 'stopped') return 'added: its turn was stopped';
  if (order.state === 'refused') return 'not added: the turn was refused, nothing was sent';
  if (order.state === 'held') return 'not sent: it was still waiting when this page was closed. Add again sends it';
  if (order.state === 'unseen') return 'sent as a turn; this page did not see how it ended (the conversation has it)';
  return 'added: its turn failed';
}

// ── harvest: a terminal's last screen as a note ─────────────────────────────────────────────────────────────────────────

/**
 * A screen as a note's text: one line that says where it is from, then the screen's last lines, whole lines only, so the
 * note is at most `max` characters. Empty when the screen has nothing on it.
 */
export function harvestText(name, screen, max = BRIEF_MAX) {
  const lines = String(screen ?? '').replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/\s+$/, ''));
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  while (lines.length && !lines[0]) lines.shift();
  if (!lines.length) return '';
  const head = `From ${String(name || 'a terminal').slice(0, 60)} (its last screen):`;
  const room = max - head.length - 3;
  const kept = [];
  let used = 0;
  for (let i = lines.length - 1; i >= 0; i--) {
    const len = lines[i].length + 1;
    if (used + len > room) break;
    kept.unshift(lines[i]);
    used += len;
  }
  if (!kept.length) kept.push(lines[lines.length - 1].slice(-room));
  return `${head}\n${kept.length < lines.length ? '…\n' : ''}${kept.join('\n')}`.slice(0, max);
}

// ── trace: one lineage ──────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The lineage of the picked nodes: everything they grew from and everything that grew from them, along the page's own
 * arrows ({ from, to }). The trunk (the agent's node) is where a lineage ends: it is lit when reached and never walked
 * through, so one order does not light every terminal the agent may use. A picked trunk lights what touches it, one step.
 * Answers { nodes: Set, edges: Set of the arrows' ids }.
 */
export function lineageOf(edges, picked, trunk = null) {
  const list = (edges || []).filter((e) => e && e.from && e.to);
  const nodes = new Set((picked || []).filter(Boolean));
  const lit = new Set();
  const walk = (dir) => {
    const queue = [...nodes].filter((id) => (picked || []).includes(id));
    const seen = new Set(queue);
    while (queue.length) {
      const at = queue.shift();
      if (at === trunk && !(picked || []).includes(at)) continue;
      for (const e of list) {
        const [a, b] = dir === 'down' ? [e.from, e.to] : [e.to, e.from];
        if (a !== at) continue;
        if (e.id) lit.add(e.id);
        nodes.add(b);
        // (a picked trunk lights its neighbours and stops there)
        if (!seen.has(b) && at !== trunk) { seen.add(b); queue.push(b); }
      }
    }
  };
  walk('up');
  walk('down');
  return { nodes, edges: lit };
}

/** The dock's line while a trace is shown. */
export const traceWords = (n) => `Trace: ${n === 1 ? 'this node has no lineage yet' : `${n} nodes in this lineage`}. T or Esc ends it.`;

/**
 * Draws the trace on tldraw's overlay canvas (the board's own coordinates): everything outside the lit nodes is dimmed, each
 * lit node gets a hairline, and each lit arrow is drawn again in its own colour. `view`: the part of the board in view;
 * `boxes`: the lit nodes' rectangles; `paths`: [{ points: [{x,y}…], color }]; `look`: { shade, line, zoom }.
 */
export function drawLens(ctx, view, boxes, paths, look) {
  const px = 1 / (look.zoom || 1);
  const pad = 8 * px;
  ctx.save();
  ctx.beginPath();
  ctx.rect(view.x, view.y, view.w, view.h);
  for (const b of boxes) ctx.rect(b.x - pad, b.y - pad, b.w + pad * 2, b.h + pad * 2);
  ctx.fillStyle = look.shade;
  ctx.fill('evenodd');
  ctx.lineWidth = 1.5 * px;
  ctx.strokeStyle = look.line;
  for (const b of boxes) ctx.strokeRect(b.x - pad, b.y - pad, b.w + pad * 2, b.h + pad * 2);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const p of paths || []) {
    if (!p || !p.points || p.points.length < 2) continue;
    ctx.beginPath();
    ctx.moveTo(p.points[0].x, p.points[0].y);
    for (let i = 1; i < p.points.length; i++) ctx.lineTo(p.points[i].x, p.points[i].y);
    ctx.lineWidth = 3 * px;
    ctx.strokeStyle = p.color || look.line;
    ctx.stroke();
  }
  ctx.restore();
}
