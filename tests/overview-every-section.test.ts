/**
 * Round R25: the overview's sections, whatever sections a build holds. One build may hold fewer sections than another (the
 * public source tree holds none whose code stays private), so nothing here names a section: every assertion is made of each
 * id in OVERVIEW_SECTIONS, in the order the build gives them.
 *
 * Real: buildOverview on an empty project in os.tmpdir() with an empty Timmy home (no computer, no run, no receipt), the
 * terminal's /overview and the board's Overview section. Nothing is faked, nothing is contacted, and both folders are
 * removed when the tests end.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildOverview, OVERVIEW_SCHEMA, OVERVIEW_SECTIONS, SECTION_TITLE, type Overview } from '../src/overview/index.js';
import { costsSection, modelCosts } from '../src/overview/remote.js';
import { historySection } from '../src/overview/sections.js';
import { readSources, type OverviewOptions } from '../src/overview/sources.js';
import { kit } from '../src/repl/board-kit.js';
import { overviewSection } from '../src/repl/board-overview.js';
import { OVERVIEW_USAGE, overviewFirstLines, overviewLines, overviewSectionLines, parseOverviewArgs } from '../src/repl/overview.js';
import { glyphSet } from '../src/term/glyphs.js';

const t = { glyphs: glyphSet(true) };
const plain = (lines: Array<Array<{ text: string }>>): string[] => lines.map((l) => l.map((x) => x.text).join(''));

describe('the overview of an empty project, section by section as the build names them', () => {
  let root: string;
  let home: string;
  let opts: OverviewOptions;
  let o: Overview;

  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'overview-every-'));
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'overview-every-home-'));
    opts = { name: 'empty', jobsDir: path.join(home, 'jobs'), store: path.join(root, '.timmy', 'receipts'), env: { TIMMY_HOME: home }, home };
    o = buildOverview(root, opts);
  });
  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  });

  it('holds every section the build names, each with its own id, its title, when it was read and a state in words', () => {
    expect(o.schema).toBe(OVERVIEW_SCHEMA);
    expect(OVERVIEW_SECTIONS.length).toBeGreaterThanOrEqual(8);
    expect(new Set(OVERVIEW_SECTIONS).size).toBe(OVERVIEW_SECTIONS.length);
    for (const id of OVERVIEW_SECTIONS) {
      const sec = o[id];
      expect(sec, id).toBeDefined();
      expect(sec.id, id).toBe(id);
      expect(sec.title, id).toBe(SECTION_TITLE[id]);
      expect(sec.title.length, id).toBeGreaterThan(0);
      expect(sec.as_of, id).toBe(o.as_of);
      expect(['read', 'partial', 'unknown'], `${id}: ${sec.state}`).toContain(sec.state);
      expect(typeof sec.summary, id).toBe('string');
    }
    // the model is plain JSON, and none of it holds either folder's path
    const json = JSON.stringify(o);
    expect(JSON.parse(json)).toEqual(o);
    expect(json).not.toContain(root);
    expect(json).not.toContain(home);
  });

  it('/overview: the first screen has one line for each section in order; each prints in full by its own name; --all prints them all; --json is the model', () => {
    const first = plain(overviewFirstLines(o, t));
    let at = 0;
    for (const id of OVERVIEW_SECTIONS) {
      const i = first.findIndex((l, k) => k > at && l.trimStart().startsWith(SECTION_TITLE[id]));
      expect(i, `the first screen's line for ${id}, after line ${at}:\n${first.join('\n')}`).toBeGreaterThan(at);
      at = i;
    }
    for (const l of first) expect(Array.from(l).length, l).toBeLessThanOrEqual(80);
    const all = plain(overviewLines(o, '--all', t)).join('\n');
    for (const id of OVERVIEW_SECTIONS) {
      expect(parseOverviewArgs(id), id).toEqual({ view: 'section', id });
      expect(OVERVIEW_USAGE.split(/[[\]|]/), id).toContain(id);
      const own = plain(overviewSectionLines(o, id, t));
      expect(own.length, id).toBeGreaterThan(0);
      expect(own.join('\n'), id).not.toMatch(/undefined|\[object Object\]/);
      // its heading: the title in capitals, and when it was read
      expect(own[0], id).toContain(SECTION_TITLE[id].toUpperCase());
      expect(all, id).toContain(own[0]);
      expect(plain(overviewLines(o, id, t)).join('\n'), id).toContain(own[0]);
    }
    expect(JSON.parse(plain(overviewLines(o, '--json', t)).join('\n'))).toEqual(JSON.parse(JSON.stringify(o)));
    expect(plain(overviewLines(o, 'no-such-section', t)).join('\n')).toContain(`Usage: ${OVERVIEW_USAGE}`);
  });

  it('the board draws one card for each section, in order, and no value that was never made', () => {
    const { toc, html } = overviewSection(o, kit({ live: false, base: '' }));
    expect(toc).toContain('href="#overview"');
    let at = -1;
    for (const id of OVERVIEW_SECTIONS) {
      const i = html.indexOf(`data-ov="${id}"`);
      expect(i, `the card of ${id}`).toBeGreaterThan(at);
      expect(html.indexOf(`data-ov="${id}"`, i + 1), `one card of ${id}`).toBe(-1);
      expect(html, id).toContain(`<h3 id="ov-${id}">${SECTION_TITLE[id]} `);
      at = i;
    }
    expect(html).not.toMatch(/undefined|\[object Object\]|NaN/);
  });

  it('the costs a project has by itself are its runs’ model spend: said in words, an unknown cost counted and never summed as 0', () => {
    const s = readSources(root, opts);
    const history = historySection(s);
    const own = modelCosts(s, history);
    expect(own.id).toBe('costs');
    expect(own.title).toBe(SECTION_TITLE.costs);
    expect(own.state).toBe('read');
    expect(own.summary).toMatch(/^model (none reported|\$\d+\.\d{4} reported), \d+ unknown$/);
    expect(own.summary).toBe('model none reported, 0 unknown');
    expect(own.notes[0]).toMatch(/^Model spend: .+ \(this project's runs, as the Control Room sums them \(the same numbers as History\)\)\.$/);
    expect(own.counts).toEqual([{ n: 0, of: 'runs of unknown model cost (never summed as 0)' }]);
    expect(own.model).toEqual({ ...history.costs, scope: 'this project\'s runs, as the Control Room sums them (the same numbers as History)' });
    // whatever else a build's Costs section says, its model spend is this one
    expect(costsSection(s, history).model).toEqual(own.model);
    expect(o.costs.model).toEqual(own.model);
    // a History that could not be read makes the costs partly read, with why
    const unread = modelCosts(s, { ...history, state: 'unknown' });
    expect(unread.state).toBe('partial');
    expect(unread.why).toBe('the model costs could not be read');
  });
});
