/**
 * Round R26 (the operator's order of 2026-12-17: "have hover pop ups over our tool bars"): the pop-up layer's own words, as
 * plain functions (companion/timmy-app/src/tips.js): how a control's `title` is split into its words and its key, when a
 * control's short name is shown above them, and when a pop-up is worth showing at all.
 *
 * No browser here. What the layer does on the page (hover, keyboard focus, a disabled tool, tldraw's own notice left alone)
 * is in tests/timmy-app-master-prompt-browser.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { DOCK, DOCK_VIEW } from '../companion/timmy-app/src/master-dock.js';
import { installTips, tipName, tipParts, tipWorth } from '../companion/timmy-app/src/tips.js';

describe('the pop-up layer’s words (tips.js)', () => {
  it('splits a key off the end of a control’s words, as the dock writes it', () => {
    expect(tipParts('Drag the board itself. (H)')).toEqual({ text: 'Drag the board itself.', key: 'H' });
    expect(tipParts('Show every node. (⇧1)')).toEqual({ text: 'Show every node.', key: '⇧1' });
    expect(tipParts('Send to Timmy. Shift+Enter adds a line. (Enter)')).toEqual({ text: 'Send to Timmy. Shift+Enter adds a line.', key: 'Enter' });
    expect(tipParts('  Arrange   the nodes\naround the agent. ')).toEqual({ text: 'Arrange the nodes around the agent.', key: '' });
  });

  it('leaves words in brackets that are not a key where they are', () => {
    expect(tipParts('Choose the model the next turn uses (Models & accounts).')).toEqual({ text: 'Choose the model the next turn uses (Models & accounts).', key: '' });
    expect(tipParts('Fork the picked notes (to a hand)')).toEqual({ text: 'Fork the picked notes (to a hand)', key: '' });
    expect(tipParts('')).toEqual({ text: '', key: '' });
    expect(tipParts(undefined as unknown as string)).toEqual({ text: '', key: '' });
  });

  it('every tool of the dock that has a key gives that key, and its words, from the title the dock writes', () => {
    for (const tool of [...DOCK, ...DOCK_VIEW]) {
      const title = `${tool.about}${tool.key ? ` (${tool.key})` : ''}`; // (pages/master-dock.jsx: titleOf)
      expect(tipParts(title), `the pop-up of ${tool.label}`).toEqual({ text: tool.about, key: tool.key });
      // an icon-only tool: the pop-up says more than the button shows, and names the tool above its words
      expect(tipWorth(title, ''), `${tool.label} has a pop-up`).toBe(true);
    }
    // the tool's name stands above its words, except where the words begin with it (Pick, Add)
    const named = [...DOCK, ...DOCK_VIEW].filter((tool) => tipName(tool.label, '', tool.about) === tool.label).map((tool) => tool.id);
    const unnamed = [...DOCK, ...DOCK_VIEW].filter((tool) => tipName(tool.label, '', tool.about) === '').map((tool) => tool.id);
    expect(named).toEqual(['move', 'node', 'note', 'wire', 'branch', 'harvest', 'ask', 'trace', 'tidy', 'fit']);
    expect(unnamed).toEqual(['pick', 'add']);
  });

  it('shows a control’s short name only when its words do not already begin with it', () => {
    expect(tipName('Move', '', 'Drag the board itself.')).toBe('Move');
    expect(tipName('Float', '', 'Float the prompt box: drag it anywhere on the page')).toBe('');
    expect(tipName('', 'Resize the prompt box', 'Drag up to make the prompt box taller.')).toBe('Resize the prompt box');
    expect(tipName('', '', 'Drag up to make the prompt box taller.')).toBe('');
    // a long label is not a name (a line of words with a title), and neither is a long aria-label
    expect(tipName('orcarouter/Qwen4-35B-A3B-abliterated:latest · this computer', '', 'Answers from this computer')).toBe('');
    expect(tipName('', 'The floating prompt box: drag it, or move it with the arrow keys', 'Drag to move the prompt box.')).toBe('');
  });

  it('gives no pop-up to words that only repeat what the control shows', () => {
    expect(tipWorth('Logs', '☲ Logs')).toBe(false); // (a glyph beside the label is not another word)
    expect(tipWorth('Receipts', 'Receipts')).toBe(false);
    expect(tipWorth('', 'Send')).toBe(false);
    expect(tipWorth('Providers: Models & accounts', 'Providers')).toBe(true);
    expect(tipWorth('Type a message first', 'Send')).toBe(true);
    expect(tipWorth('Fit (⇧1)', 'Fit')).toBe(false); // (the key alone is not worth a pop-up over the same word)
  });

  it('does nothing, and says so with a function, where there is no document', () => {
    const stop = installTips(null as unknown as Document);
    expect(typeof stop).toBe('function');
    expect(() => stop()).not.toThrow();
  });
});
