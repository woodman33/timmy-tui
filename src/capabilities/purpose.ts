/**
 * Round R20 (2026-12-01): what each catalog entry is FOR, and the one word a person needs first.
 *
 * The catalog's registries are how Timmy's code is organised (inventory, lanes, native, vision, providers and the rest). A
 * person asks a different question: "what can I use for this, and can I use it now?". Two readings answer it. Both are
 * derived from what the registries already said; neither is a new source of truth, and neither runs or contacts anything.
 *
 *   purpose   one of ten groups, in the order work flows: where a prompt is answered, who carries out the task, how a tool
 *             is reached, then the apps, sight, geometry, media, runners, cloud and commerce
 *   status    callable   an operation of it can be started from this Timmy now
 *             setup      Timmy has the code that runs it; a program, a key or a sign-in is missing
 *             installed  here on this computer, but no operation of it is wired into this Timmy yet
 *             listed     named in a registry; nothing here runs it yet
 *
 * A status is a reading of the six facts, never a seventh fact: callable is the catalog's own callable fact, and the other
 * three only say why it is not.
 */
import type { CatalogEntry, CatalogKind } from './catalog.js';

export const PURPOSES = [
  { id: 'models', label: 'Models and providers', lead: 'Where a prompt is answered.' },
  { id: 'agents', label: 'Agents and harnesses', lead: 'Who carries out a task: code agents, lanes and runtime profiles.' },
  { id: 'mcp', label: 'MCP, CLI and APIs', lead: 'How a tool on a server becomes a command, and what watches the wire.' },
  { id: 'apps', label: 'Timmy apps', lead: 'The mini apps hosted in Timmy’s frame.' },
  { id: 'vision', label: 'Vision and spatial', lead: 'Reading images, video, models and scenes back as facts.' },
  { id: 'make3d', label: '3D, CAD and game engines', lead: 'Programs that build or edit geometry.' },
  { id: 'media', label: 'Design, motion and video', lead: 'Canvas, animation, generated media and timelines.' },
  { id: 'run', label: 'Workflows, terminal and runners', lead: 'What runs a job and keeps it in view.' },
  { id: 'cloud', label: 'Cloud, data and services', lead: 'Hosting, networks, identity and outside services.' },
  { id: 'commerce', label: 'Commerce and email', lead: 'Selling, licensing and reaching customers.' }, // @private-line commerce
] as const;
export type PurposeId = (typeof PURPOSES)[number]['id'];
export const PURPOSE_IDS: readonly PurposeId[] = PURPOSES.map((p) => p.id);

export const STATUSES = [
  { id: 'callable', label: 'Callable now', means: 'An operation of it can start now.' },
  { id: 'setup', label: 'Needs setup', means: 'Timmy can run it; a program, key or sign-in is missing.' },
  { id: 'installed', label: 'Installed, not connected', means: 'On this computer; nothing in Timmy starts it yet.' },
  { id: 'listed', label: 'Listed only', means: 'A name in a registry; nothing here runs it.' },
] as const;
export type CatalogStatus = (typeof STATUSES)[number]['id'];
export const STATUS_IDS: readonly CatalogStatus[] = STATUSES.map((s) => s.id);

/** What a kind is for when nothing more exact is known. */
const BY_KIND: Readonly<Record<CatalogKind, PurposeId>> = {
  model: 'models', provider: 'cloud', lane: 'agents', harness: 'agents', mcp: 'mcp', connector: 'mcp',
  app: 'apps', vision: 'vision', native: 'make3d', tool: 'run',
};

/**
 * The entries whose kind does not say what they are for: a lane that is a game engine, a native engine that is a motion
 * tool, a provider that answers prompts or generates media. Each id is one a registry gives today (tests/catalog.test.ts
 * checks that no id here is stale and that every entry lands in a group).
 */
const BY_ID: Readonly<Record<string, PurposeId>> = {
  // lanes that are engines, editors, runners or services rather than agent harnesses
  'inventory:lane:cocos': 'make3d', 'inventory:lane:defold': 'make3d', 'inventory:lane:godot': 'make3d', 'inventory:lane:blender': 'make3d',
  'inventory:lane:unity': 'make3d', 'inventory:lane:unreal-mcp': 'make3d', 'inventory:lane:houdini-mcp': 'make3d',
  'inventory:lane:openedit': 'media', 'inventory:lane:hyperframes': 'media',
  'inventory:lane:webcontainers': 'run',
  'inventory:lane:retool': 'cloud', 'inventory:lane:anythingllm': 'cloud', 'inventory:lane:langsmith': 'cloud', 'inventory:lane:abacus': 'cloud',
  // native engines that author motion and design rather than geometry
  'native:aerender': 'media', 'native:afterfx': 'media', 'native:illustrator': 'media',
  // providers: the two that answer prompts, and the ones that generate or carry media
  'provider:openrouter': 'models', 'provider:openai': 'models',
  'provider:mux': 'media', 'provider:fal': 'media', 'provider:runcomfy': 'media', 'provider:comfydeploy': 'media',
  'provider:kling': 'media', 'provider:higgsfield': 'media', 'provider:agora': 'media', 'provider:videosdk': 'media',
};
export const PURPOSE_OVERRIDE_IDS: readonly string[] = Object.keys(BY_ID);

/** Id prefixes whose whole registry has one purpose (the vox tools and the splat tools read scenes; upmd runs workflows). */
const BY_PREFIX: ReadonlyArray<readonly [string, PurposeId]> = [
  ['inventory:vox:', 'vision'], ['spatial:', 'vision'], ['workflows:', 'run'],
];

type Sorted = Pick<CatalogEntry, 'id' | 'kind'> & { purpose?: PurposeId };

/** The group an entry belongs to: its own (a registry that knows says so), else by its id, else by its kind. */
export function purposeOf(e: Sorted): PurposeId {
  if (e.purpose && PURPOSE_IDS.includes(e.purpose)) return e.purpose;
  const exact = BY_ID[e.id];
  if (exact) return exact;
  const prefix = BY_PREFIX.find(([p]) => e.id.startsWith(p));
  return prefix ? prefix[1] : BY_KIND[e.kind];
}

type Tri = { ok: boolean | null };
type Judged = Pick<CatalogEntry, 'adapter' | 'metadataOnly' | 'setup'> & { states: { callable: Tri; installed: Tri; configured: Tri } };

/**
 * The one word for an entry, read from its facts: callable only when the catalog's own callable fact is true. With no
 * adapter it is installed (found here) or listed. With an adapter it needs setup, unless everything it needs is already here
 * and no step is named: then the wiring itself is what is missing (a hosted app the host starts no operation of yet), and
 * it is installed, not connected.
 */
export function statusOf(e: Judged): CatalogStatus {
  if (e.states.callable.ok === true) return 'callable';
  const here = e.states.installed.ok === true;
  if (e.metadataOnly || !e.adapter) return here ? 'installed' : 'listed';
  return here && e.states.configured.ok === true && !e.setup ? 'installed' : 'setup';
}
