/**
 * The privacy gate's negative control (lanes/privacy/fixtures/must-fail.txt) ships with Timmy: it is in the source tree
 * and in the built package. So every device-shaped value on it has to be plainly made up. An address, a device name or a
 * hardware address that could be somebody's real one does not belong in a file that is published, whatever the file's
 * first line says about itself.
 *
 * Found on 2026-12-10, reading the public source tree with no path ignored: the control said "fake values, none real",
 * and its hardware address ended in the same four digits as one of its device names, the way a real device's does.
 * Whether those values were real is not known here. They are replaced by constants nobody owns, and this test keeps
 * them that way: a value that is not on the lists below fails it.
 *
 * The control must still trip the gate with the made-up values, so that is checked here too.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SCAN = join(ROOT, 'lanes', 'privacy', 'scan.mjs');
const FIXTURE = readFileSync(join(ROOT, 'lanes', 'privacy', 'fixtures', 'must-fail.txt'), 'utf8');
const RULES = JSON.parse(readFileSync(join(ROOT, 'lanes', 'privacy', 'patterns.json'), 'utf8')) as { patterns: { id: string; re: string; flags?: string }[] };

/**
 * The only device-shaped values the control may carry. Each is a constant of its range, nobody's device. They are put
 * together from parts here, so this file itself holds nothing the gate would stop (the control is the one file that may).
 */
const dotted = (...parts: (number | string)[]) => parts.join('.');
const coloned = (...parts: string[]) => parts.join(':');
const MADE_UP = {
  /** the first address of the carrier-shared range (RFC 6598), and a home router's usual default */
  ipv4: [dotted(100, 64, 0, 1), dotted(192, 168, 0, 1)],
  /** the tailnet prefix followed by a double colon and 1 */
  ipv6: [coloned('fd7a', '115c', 'a1e0', '', '1')],
  /** a hardware address that is all zeros after the maker's three bytes */
  mac: [coloned('4c', 'bb', '47', '00', '00', '00')],
  /** device names whose four digits are all zeros or all f */
  device: ['0000', 'ffff'].map((digits) => ['spark', digits].join('-')),
  /** a tailnet name spelling a to f */
  tailnet: [dotted(['tail', 'abcdef'].join(''), 'ts', 'net')],
};

const all = (rx: RegExp): string[] => [...FIXTURE.matchAll(rx)].map((m) => m[0].toLowerCase());

describe('the privacy gate\'s negative control carries only plainly made-up device values', () => {
  it('every IPv4 address on it is one of the made-up ones', () => {
    const found = all(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g);
    expect(found.length).toBeGreaterThan(0);
    expect(found.filter((v) => !MADE_UP.ipv4.includes(v))).toEqual([]);
  });
  it('every hardware address on it is the made-up one', () => {
    const found = all(/\b(?:[0-9a-f]{2}:){5}[0-9a-f]{2}\b/gi);
    expect(found.length).toBeGreaterThan(0);
    expect(found.filter((v) => !MADE_UP.mac.includes(v))).toEqual([]);
  });
  it('every device name on it is a made-up one', () => {
    const found = all(/\bspark-[0-9a-z]+\b/gi);
    expect(found.length).toBeGreaterThan(0);
    expect(found.filter((v) => !MADE_UP.device.includes(v))).toEqual([]);
  });
  it('every tailnet address and tailnet name on it is the made-up one', () => {
    const v6 = all(/\bfd7a:[0-9a-f:]+/gi);
    const names = all(/\btail[0-9a-z]+\.ts\.net\b/gi);
    expect(v6.length).toBeGreaterThan(0);
    expect(names.length).toBeGreaterThan(0);
    expect(v6.filter((v) => !MADE_UP.ipv6.includes(v))).toEqual([]);
    expect(names.filter((v) => !MADE_UP.tailnet.includes(v))).toEqual([]);
  });
});

describe('the negative control still trips the gate with the made-up values', () => {
  it('`privacy fixture` answers ok: findings of every severity, and the control is left out of tree scans', () => {
    const r = spawnSync('node', [SCAN, 'fixture'], { encoding: 'utf8' });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    const a = JSON.parse(r.stdout.trim().split('\n').pop() || '{}');
    expect(a.ok).toBe(true);
    expect(a.excluded_from_tree_scans).toBe(true);
    for (const severity of ['critical', 'high', 'medium']) expect(a.severities[severity], severity).toBeGreaterThan(0);
  });
  it('each network rule this tree has still finds its value on the control', () => {
    const network = ['net.tailnet_ip', 'net.tailnet_ip6', 'net.tailnet_name', 'net.lan_ip', 'net.mac', 'net.mac_nvidia_oui', 'net.hostname_spark'];
    const here = RULES.patterns.filter((p) => network.includes(p.id));
    expect(here.length).toBeGreaterThanOrEqual(5);
    const silent = here.filter((p) => !new RegExp(p.re, p.flags ?? 'i').test(FIXTURE)).map((p) => p.id);
    expect(silent).toEqual([]);
  });
});
