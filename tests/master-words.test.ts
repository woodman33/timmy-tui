/**
 * Round R23: the Master page's words and its composer's three commands (companion/timmy-app/src/master-words.js), as
 * plain functions: what a `+` line asks for, how a program's words are split (quoting only, never a shell), how a
 * message carries what was attached and is taken apart again, and the word a session is given from what was observed.
 */
import { describe, expect, it } from 'vitest';
import {
  agentLines, agentRoom, agentUsed, callWord, composeMessage, openRequestOf, parsePlus, planWords, receiptWords, sessionLines, sessionName, sessionWord,
  splitMessage, splitWords, toolCalls, toolKind,
} from '../companion/timmy-app/src/master-words.js';

describe('the + line (round R23)', () => {
  it('a harness by its id, with a model route, agents and its limits', () => {
    expect(parsePlus('+ rig')).toEqual({ kind: 'harness', harness: 'rig', agents: false });
    expect(parsePlus('+opencode openrouter:qwen/qwen3-coder agents sends=5 minutes=30')).toEqual({ kind: 'harness', harness: 'opencode', agents: true, route: 'openrouter:qwen/qwen3-coder', maxSends: 5, ttl: 30 });
    expect(openRequestOf(parsePlus('+ pi ollama:hf.co/someone/model-GGUF:Q4_K_M --agents'))).toEqual({ harness: 'pi', route: 'ollama:hf.co/someone/model-GGUF:Q4_K_M', agents: true });
  });

  it('a shell, a workflow node, and any program after -- as its words', () => {
    expect(parsePlus('+ shell')).toEqual({ kind: 'program', program: ['/bin/sh'], agents: false });
    expect(parsePlus('+ workflow splat to mesh')).toEqual({ kind: 'workflow', words: 'splat to mesh' });
    expect(parsePlus('+ -- /bin/sh -c "echo one two; sleep 5"')).toEqual({ kind: 'program', program: ['/bin/sh', '-c', 'echo one two; sleep 5'], agents: false });
    expect(parsePlus('+ agents sends=3 -- python3 -q')).toEqual({ kind: 'program', program: ['python3', '-q'], agents: true, maxSends: 3 });
    expect(openRequestOf(parsePlus('+ -- htop'))).toEqual({ program: ['htop'], agents: false });
  });

  it('what is not a + line says why, and opens nothing', () => {
    for (const bad of ['+', '+ --', '+ Not An Id', '+ rig -- sh', '+ two words', '+ -- sh -c "unclosed']) expect(parsePlus(bad), bad).toHaveProperty('error');
    // a route is read only after the harness it is for
    expect(parsePlus('+ ollama:qwen3')).toHaveProperty('error');
  });

  it('a program’s words: spaces split, quotes keep a word whole, nothing is expanded', () => {
    expect(splitWords('a  b\tc')).toEqual(['a', 'b', 'c']);
    expect(splitWords(`sh -c 'echo "$HOME" && ls *'`)).toEqual(['sh', '-c', 'echo "$HOME" && ls *']);
    expect(splitWords('say "a \\"quoted\\" word" x\\ y ""')).toEqual(['say', 'a "quoted" word', 'x y', '']);
    expect(splitWords('"open')).toEqual({ error: expect.stringMatching(/not closed/) });
    expect(splitWords('')).toEqual([]);
  });
});

describe('what a message carries (round R23)', () => {
  const skill = { kind: 'skill', id: 'release-notes', title: 'Release notes', text: '# Release notes\n\n1. List the changes.\n', sha256: 'ab'.repeat(32), truncated: false };
  const integration = { kind: 'integration', id: 'vision:roboflow', title: 'Roboflow', state: 'installed', how: 'Roboflow (vision; in Timmy’s catalog it is installed)' };

  it('with nothing attached it is the person’s words, unchanged', () => {
    expect(composeMessage('hello', [])).toBe('hello');
    expect(splitMessage('hello')).toEqual({ attached: [], message: 'hello' });
  });

  it('a skill’s text goes between two marked lines, an integration on one line, then the words; the page folds them back', () => {
    const sent = composeMessage('Write the notes for 2.0.', [skill, integration]);
    expect(sent).toBe([
      '⟦attached skill release-notes sha256:abababababab⟧', '# Release notes\n\n1. List the changes.', '⟦end skill release-notes⟧',
      '⟦attached integration vision:roboflow state:installed⟧ Roboflow (vision; in Timmy’s catalog it is installed)', '', 'Write the notes for 2.0.',
    ].join('\n'));
    expect(splitMessage(sent)).toEqual({
      attached: [{ kind: 'skill', id: 'release-notes', note: 'sha256:abababababab' }, { kind: 'integration', id: 'vision:roboflow', note: 'state:installed' }],
      message: 'Write the notes for 2.0.',
    });
  });

  it('a skill cut for the message says so; a saved message the view cut inside a skill folds to its chip and says it was cut', () => {
    expect(composeMessage('go', [{ ...skill, truncated: true }])).toMatch(/^⟦attached skill release-notes sha256:abababababab cut⟧\n/);
    expect(splitMessage('⟦attached skill x sha256:0⟧\nno end line here')).toEqual({ attached: [{ kind: 'skill', id: 'x', note: 'sha256:0' }], message: '', cut: true });
    // a line that only looks like a mark is the person's own words
    expect(splitMessage('⟦attached nothing at all')).toEqual({ attached: [], message: '⟦attached nothing at all' });
  });
});

describe('a session’s word is what was observed (round R23)', () => {
  const row = { id: 's_abc12345', state: 'open', harness: 'rig', program: 'rig', agents: true, sends: 2, max_sends: 5, ttl_minutes: 60, opened_at: '2026-12-09T10:00:00.000Z' };

  it('open: its screen changing, or quiet for how long; never a status the program did not report', () => {
    const now = Date.now();
    expect(sessionWord(row, { state: 'open', quiet_ms: 400, at: now })).toEqual({ word: 'screen changing', face: 'working', live: true });
    expect(sessionWord(row, { state: 'open', quiet_ms: 12_000, at: now })).toMatchObject({ word: 'quiet 12 s', face: 'idle', live: true });
    expect(sessionWord(row, { state: 'open', quiet_ms: 5 * 60_000, at: now })).toMatchObject({ word: 'quiet 5 min' });
    // no screen read yet: it is open, and nothing more is said
    expect(sessionWord(row, null)).toEqual({ word: 'open', face: 'idle', live: true });
  });

  it('ended with its status, gone, closed, and one this project does not have', () => {
    expect(sessionWord(row, { state: 'ended', exit_status: 0 })).toEqual({ word: 'ended (status 0)', face: 'stopped', live: false });
    expect(sessionWord(row, { state: 'ended', exit_status: 3 })).toEqual({ word: 'ended (status 3)', face: 'failed', live: false });
    expect(sessionWord({ ...row, state: 'lost' }, null)).toEqual({ word: 'terminal gone', face: 'failed', live: false });
    expect(sessionWord({ ...row, state: 'closed' }, null)).toEqual({ word: 'closed', face: 'stopped', live: false });
    expect(sessionWord(null, { ok: false, error: 'no such session' })).toMatchObject({ word: 'not in this project', live: false });
    expect(sessionWord(null, null)).toMatchObject({ word: 'reading…' });
  });

  it('its name, and how much an agent may still do in it', () => {
    expect(sessionName(row)).toBe('rig');
    expect(sessionName({ harness: null, program: 'sh' })).toBe('sh');
    const opened = Date.parse(row.opened_at);
    expect(agentRoom(row, opened + 18 * 60_000)).toBe('2 of 5 sends used · 42 min left');
    expect(agentRoom(row, opened + 61 * 60_000)).toBe('2 of 5 sends used · its minutes are over');
    expect(agentRoom({ ...row, agents: false })).toBe('');
  });
});

describe('a node’s own lines of the project’s log (round R24, slice 2)', () => {
  const bus = (n: number, tag: string, ref: Record<string, string>, more: Record<string, unknown> = {}) => ({ key: `bus:${n}`, source: 'bus', at: `2026-12-09T17:00:${String(n).padStart(2, '0')}Z`, tag, summary: `${tag} words`, word: ref.status || '', tone: 'quiet', where: 'bus.jsonl', ref, ...more });
  const receipt = (n: number, ref: Record<string, string>) => ({ key: `rc:${n}`, source: 'receipt', at: `2026-12-09T17:01:${String(n).padStart(2, '0')}Z`, tag: 'session', summary: 'session receipt', word: 'done', tone: 'text', hash: `hash${n}`, where: 'runs.jsonl', ref });
  const rows = [
    bus(1, 'chat.turn.start', { turn: 't1' }),
    bus(2, 'chat.tool', { turn: 't1', tool: 'get_current_time', call: 'c1', status: 'asked' }),
    bus(3, 'chat.tool', { turn: 't1', tool: 'get_current_time', call: 'c1', status: 'ran' }),
    bus(4, 'chat.tool', { turn: 't1', tool: 'session_send', call: 'c2', status: 'asked' }),
    bus(5, 'chat.needs_you', { turn: 't1', tool: 'session_send', call: 'ask-1' }, { tone: 'attention' }),
    bus(6, 'chat.answer', { turn: 't1', tool: 'session_send', call: 'ask-1', status: 'once' }),
    bus(7, 'chat.tool', { turn: 't1', tool: 'session_send', call: 'c2', status: 'ran' }),
    bus(8, 'chat.turn.end', { turn: 't1', status: 'answered' }),
    receipt(1, { session: 's_abc12345', event: 'open', by: 'person', status: 'ok' }),
    receipt(2, { session: 's_abc12345', event: 'send', by: 'agent', status: 'ok' }),
    receipt(3, { session: 's_other000', event: 'send', by: 'agent', status: 'denied' }),
    { key: 'job:1', source: 'job', at: '2026-12-09T17:02:00Z', tag: 'job.start', summary: 'a job', word: 'started', tone: 'quiet', where: 'x' },
    bus(9, 'chat.turn.start', { turn: 't2' }),
    bus(10, 'chat.tool', { turn: 't2', tool: 'call_mcp_tool', call: 'c3', status: 'asked' }),
    bus(11, 'chat.tool', { turn: 't2', tool: 'call_mcp_tool', call: 'c3', status: 'failed' }, { tone: 'failure' }),
    bus(12, 'chat.tool', { turn: 't2', tool: 'get_current_time', call: 'c4', status: 'asked' }),
  ];

  it('the agent’s lines: a turn’s start and end, a NEEDS YOU and its answer, and each tool call as one line with its latest state', () => {
    const lines = agentLines(rows);
    expect(lines.map((l: any) => (l.kind === 'tool' ? `${l.status} ${l.tool}` : l.kind))).toEqual([
      'turn.start', 'ran get_current_time', 'ran session_send', 'needs_you', 'answer', 'turn.end', 'turn.start', 'failed call_mcp_tool', 'asked get_current_time',
    ]);
    expect(lines[1]).toMatchObject({ call: 'c1', turn: 't1', at: '2026-12-09T17:00:03Z' });
    expect(lines.every((l: any) => typeof l.key === 'string' && l.key)).toBe(true);
    expect(agentLines(null)).toEqual([]);
  });

  it('a call of this page’s turn the log has not listed yet is a line too, and one the log lists as asked takes the stream’s later state', () => {
    const live = [{ call: 'c4', name: 'get_current_time', status: 'ran' }, { call: 'c9', name: 'write_project_file', status: 'asked' }];
    const lines = agentLines(rows, live);
    expect(lines.at(-2)).toMatchObject({ call: 'c4', status: 'ran' });
    expect(lines.at(-1)).toMatchObject({ key: 'live:c9', tool: 'write_project_file', status: 'asked', live: true, at: '' });
    expect(lines).toHaveLength(10);
  });

  it('a session’s lines are its own receipts, and an agent’s act counts as used only when it was sealed as done in that session', () => {
    expect(sessionLines(rows, 's_abc12345').map((l: any) => receiptWords(l))).toEqual(['opened by a person', 'typed into by an agent']);
    expect(sessionLines(rows, 's_abc12345')[1]).toMatchObject({ event: 'send', by: 'agent', status: 'ok', hash: 'hash2' });
    expect(receiptWords(sessionLines(rows, 's_other000')[0])).toBe('typed into by an agent · refused');
    expect(sessionLines(rows, '')).toEqual([]);
    expect([agentUsed(rows, 's_abc12345'), agentUsed(rows, 's_other000'), agentUsed(rows, 's_none'), agentUsed(null, 's_abc12345')]).toEqual([true, false, false, false]);
  });

  it('the tools the agent called, besides the session tools: one entry each in the order first called, their calls with how each ended', () => {
    const tools = toolCalls(rows);
    expect(tools.map((t: any) => [t.name, t.calls.map((c: any) => `${c.call}:${c.status}`)])).toEqual([
      ['get_current_time', ['c1:ran', 'c4:asked']],
      ['call_mcp_tool', ['c3:failed']],
    ]);
    expect(tools[0].calls[0]).toMatchObject({ turn: 't1', at: '2026-12-09T17:00:03Z' });
    expect(toolCalls([])).toEqual([]);
  });

  it('a tool’s kind by its name, a call’s state and a plan in words', () => {
    expect([toolKind('call_mcp_tool'), toolKind('list_mcp_tools'), toolKind('mcp_search'), toolKind('write_project_file'), toolKind('')]).toEqual(['PLUGIN', 'PLUGIN', 'PLUGIN', 'TOOL', 'TOOL']);
    expect(['asked', 'ran', 'failed', 'refused', '', 'odd'].map(callWord)).toEqual(['asked', 'ran', 'failed', 'denied', '—', 'odd']);
    expect(planWords({ harness: 'pi', route: { endpoint: 'ollama', model: 'qwen3' }, ttl_minutes: 20, max_sends: 5 })).toBe('pi · ollama:qwen3 · 20 minutes, up to 5 sends');
    expect(planWords({ harness: null, program: 'sh', route: null, ttl_minutes: 60, max_sends: 50 })).toBe('sh · 60 minutes, up to 50 sends');
  });
});
