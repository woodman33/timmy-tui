// The unified Workspace order (2026-10-27): the ONE integration catalog (GET /api/catalog: src/capabilities/catalog.ts), used
// by Integrations, the Workspace's node picker and the Control Room.
//
// Round R20 (2026-12-01) organises it for a person. The registries are how Timmy's code is laid out; a person asks "what can
// I use for this, and can I use it now?". So the list answers in that order:
//
//   the status strip   four numbers, each a filter: callable now · needs setup · installed, not connected · listed only
//   the groups         ten, by what a thing is for, in the order work flows (models, agents, tool routes, apps, sight,
//                      geometry, media, runners, cloud, commerce); each says how many of its entries are callable
//   a row              its name, what it is for, ONE status (a glyph and a word, never a colour alone) and the next step
//   Details            everything the old row carried: the six facts kept apart (researched, installed, configured,
//                      discovered, callable, verified here), each with its words and source, the module that runs it,
//                      the registries that name it, and its operations
//
// Nothing here decides anything: the purpose, the status and every fact come from the companion's answer. Installed is not
// callable; a listed name is not an integration that works; green is kept for "verified here" (a receipt of a real run).
import { useEffect, useMemo, useState } from 'react';
import { getJson } from './api.js';
import { projectQuery, useApp } from './store.js';
import { Empty } from './ui.jsx';

export const STATE_WORDS = Object.freeze({ researched: 'researched', installed: 'installed', configured: 'configured', discovered: 'discovered', callable: 'callable', verified: 'verified here' });
const REGISTRY_WORDS = Object.freeze({
  inventory: 'Capability inventory', lanes: 'Agent lanes', native: 'Native engines', vision: 'Vision adapters', providers: 'Providers',
  apps: 'Hosted apps', connectors: 'Connectors', workflows: 'Workflow runner', spatial: 'Spatial tools', arsenal: 'Arsenal', runtimes: 'Runtime profiles',
});
const KIND_WORDS = Object.freeze({ model: 'model', tool: 'tool', mcp: 'MCP', lane: 'lane', harness: 'harness', vision: 'vision', native: 'native', provider: 'provider', app: 'app', connector: 'connector' });
/** A status is a glyph and a word: filled (it can run), half (a step away), hollow (here, not wired), a dot (a name). */
export const STATUS_GLYPH = Object.freeze({ callable: '●', setup: '◐', installed: '○', listed: '·' });
const STATUS_ORDER = Object.freeze(['callable', 'setup', 'installed', 'listed']);
const NEXT_WORD = Object.freeze({ callable: 'Use', setup: 'Setup', installed: 'Note', listed: 'Note' });
const said = (ok) => (ok === true ? 'yes' : ok === false ? 'no' : 'not read here');

/** The catalog for the page's project (one reading per project; `refresh` reads again). */
export function useCatalog() {
  const project = useApp((s) => (s.config && s.config.project ? s.config.project.root : ''));
  const [r, setR] = useState(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    let gone = false;
    setR(null);
    getJson(`/api/catalog${projectQuery()}${n ? `${projectQuery() ? '&' : '?'}refresh=1` : ''}`).then((x) => { if (!gone) setR(x); });
    return () => { gone = true; };
  }, [project, n]);
  return { answer: r, refresh: () => setN((x) => x + 1) };
}

/** An entry's status as the companion read it; an answer from an older companion is read the same way here. */
export function statusOf(e) {
  if (e.status) return e.status;
  if (e.states.callable.ok === true) return 'callable';
  if (e.metadataOnly || !e.adapter) return e.states.installed.ok === true ? 'installed' : 'listed';
  return e.states.installed.ok === true && e.states.configured.ok === true && !e.setup ? 'installed' : 'setup';
}
/** Whether an entry matches the search words: its name, what it is for, its id, kind, group, status, registries, operations, adapter and next step. */
export function matches(e, words, labels = {}) {
  const w = String(words || '').trim().toLowerCase();
  if (!w) return true;
  const hay = [e.name, e.what || '', e.id, e.kind, labels.purpose || '', labels.status || '', e.setup || '',
    ...e.sources.map((s) => `${s.registry} ${REGISTRY_WORDS[s.registry] || ''}`), ...e.operations.map((o) => `${o.label} ${o.id} ${o.how}`), e.adapter || ''].join(' ').toLowerCase();
  return w.split(/\s+/).every((t) => hay.includes(t));
}

function StatusBadge({ status, label }) {
  return <span className="tx-cat-badge" data-status={status}><span className="tx-cat-glyph" aria-hidden="true">{STATUS_GLYPH[status]}</span>{label}</span>;
}

function EntryFacts({ e, states }) {
  return (
    <dl className="ta-facts tx-cat-facts">
      {states.map((s) => (
        <div key={s} className="ta-fact" data-fact={s} data-ok={said(e.states[s].ok)}>
          <dt>{STATE_WORDS[s]} · {said(e.states[s].ok)}</dt>
          <dd>{e.states[s].words} <span className="ta-muted">({e.states[s].source})</span></dd>
        </div>
      ))}
    </dl>
  );
}

function EntryRow({ e, states, statusLabel, pick, pickLabel }) {
  const status = statusOf(e);
  const canPick = typeof pick === 'function' && pick(e) !== false;
  const first = e.operations[0];
  // the next step: how to use it (callable), the step that is missing (setup), or why nothing runs it
  const next = e.setup || (status === 'callable' && first ? `${first.label}: ${first.how}` : status === 'callable' ? '' : e.states.callable.words);
  return (
    <li className="tx-cat-row" data-catalog-entry={e.id} data-kind={e.kind} data-status={status} data-purpose={e.purpose || ''} data-callable={said(e.states.callable.ok)} data-metadata={e.metadataOnly ? 'yes' : 'no'}>
      <div className="tx-cat-head">
        <span className="tx-cat-name">{e.name}</span>
        <span className="tx-cat-kind">{KIND_WORDS[e.kind] || e.kind}</span>
        {e.states.verified.ok === true ? <span className="tx-cat-verified" title={e.states.verified.words}><span aria-hidden="true">✓</span> verified here</span> : null}
        <StatusBadge status={status} label={statusLabel} />
        {canPick ? <button type="button" className="ta-btn ta-btn-quiet tx-cat-pick" data-action="catalog-pick" onClick={() => pick(e, true)}>{pickLabel || 'Use'}</button> : null}
      </div>
      {e.what ? <p className="tx-cat-what">{e.what}</p> : null}
      {next ? <p className="tx-cat-setup" data-setup><span className="tx-cat-next">{NEXT_WORD[status]}</span> {next}</p> : null}
      <details className="ta-details">
        <summary>Details · <code>{e.id}</code></summary>
        <EntryFacts e={e} states={states} />
        <p className="ta-muted">Runs through: {e.adapter || 'nothing in this Timmy (listed only)'}{e.role ? ` · ${e.role}` : ''}</p>
        <p className="ta-muted">Named in: {e.sources.map((s) => `${REGISTRY_WORDS[s.registry] || s.registry} (${s.file})`).join(' and ')}</p>
        {e.operations.length ? (
          <ul className="tx-cat-ops">
            {e.operations.map((o) => <li key={o.id} data-op={o.id}><b>{o.label}</b> · {o.where.join(', ')}: <span className="ta-muted">{o.how}</span></li>)}
          </ul>
        ) : <p className="ta-muted">No operation is offered for it here.</p>}
      </details>
    </li>
  );
}

function Group({ group, rows, total, open, toggle, states, statusLabels, pick, pickLabel }) {
  const callable = rows.filter((e) => statusOf(e) === 'callable').length;
  const names = rows.slice(0, 4).map((e) => e.name);
  const body = `tx-cat-group-${group.id}`;
  return (
    <section className="tx-cat-group" data-purpose={group.id} data-open={open ? 'yes' : 'no'} aria-label={group.label}>
      <h3 className="tx-cat-group-h">
        <button type="button" className="tx-cat-group-btn" aria-expanded={open} aria-controls={body} onClick={toggle} data-action="catalog-group">
          <span className="tx-cat-caret" aria-hidden="true">{open ? '▾' : '▸'}</span>
          <span className="tx-cat-group-name">{group.label}</span>
          <span className="tx-cat-group-count" data-callable={callable}>{callable} callable of {rows.length}{rows.length !== total ? ` shown (${total} in all)` : ''}</span>
        </button>
      </h3>
      {open
        ? <ul className="tx-cat-rows" id={body}>{rows.map((e) => <EntryRow key={e.id} e={e} states={states} statusLabel={statusLabels[statusOf(e)]} pick={pick} pickLabel={pickLabel} />)}</ul>
        : <p className="tx-cat-preview" id={body}>{group.lead} <span className="ta-muted">{names.join(', ')}{rows.length > names.length ? `, and ${rows.length - names.length} more` : ''}</span></p>}
    </section>
  );
}

/**
 * The catalog: the status strip, a search, then the groups. `filter(e)` narrows it for a surface; `pick(e)` adds a Use
 * button where it returns true; `initialStatus` starts it on one status ('callable', 'setup', 'installed', 'listed').
 * A search or a status opens every group that has a match, so nothing found is ever hidden behind a closed group.
 */
export function CatalogList({ filter = null, pick = null, pickLabel = 'Use', label = 'Search everything Timmy can use', initialStatus = 'all' }) {
  const { answer, refresh } = useCatalog();
  const [words, setWords] = useState('');
  const [status, setStatus] = useState(initialStatus);
  const [opened, setOpened] = useState(() => new Set());
  const [closed, setClosed] = useState(() => new Set());
  const catalog = answer && answer.ok ? answer.catalog : null;
  const states = catalog ? catalog.states : [];
  const groups = catalog && Array.isArray(catalog.purposes) ? catalog.purposes : [];
  const statuses = catalog && Array.isArray(catalog.statuses) ? catalog.statuses : [];
  const statusLabels = useMemo(() => Object.fromEntries(statuses.map((s) => [s.id, s.label])), [statuses]);
  const groupLabels = useMemo(() => Object.fromEntries(groups.map((g) => [g.id, g.label])), [groups]);
  // everything this surface may show, then what the search keeps (the strip counts these), then what the status keeps
  const mine = useMemo(() => (catalog ? catalog.entries.filter((e) => !filter || filter(e)) : []), [catalog, filter]);
  const found = useMemo(() => mine.filter((e) => matches(e, words, { purpose: groupLabels[e.purpose], status: statusLabels[statusOf(e)] })), [mine, words, groupLabels, statusLabels]);
  const rows = useMemo(() => (status === 'all' ? found : found.filter((e) => statusOf(e) === status)), [found, status]);
  if (!answer) return <Empty>Reading the catalog…</Empty>;
  if (!answer.ok) return <Empty>{answer.error || 'The companion did not answer the catalog.'}</Empty>;
  const narrowed = Boolean(words.trim()) || status !== 'all';
  const rank = (e) => STATUS_ORDER.indexOf(statusOf(e));
  const shown = groups.map((g) => ({ group: g, rows: rows.filter((e) => e.purpose === g.id).sort((a, b) => rank(a) - rank(b)), total: mine.filter((e) => e.purpose === g.id).length })).filter((x) => x.rows.length);
  const isOpen = (id) => (narrowed ? !closed.has(id) : opened.has(id));
  const toggle = (id) => {
    const flip = (set) => { const next = new Set(set); if (next.has(id)) next.delete(id); else next.add(id); return next; };
    if (narrowed) setClosed(flip); else setOpened(flip);
  };
  const everyOpen = shown.length > 0 && shown.every((x) => isOpen(x.group.id));
  const openAll = () => { if (narrowed) setClosed(new Set()); else setOpened(new Set(shown.map((x) => x.group.id))); };
  const closeAll = () => { if (narrowed) setClosed(new Set(shown.map((x) => x.group.id))); else setOpened(new Set()); };
  const count = (id) => found.filter((e) => statusOf(e) === id).length;
  const choose = (id) => { setStatus((cur) => (cur === id ? 'all' : id)); setClosed(new Set()); };
  const gaps = catalog.registries.filter((r) => r.error);
  return (
    <div className="tx-cat" data-catalog={catalog.entries.length} data-shown={rows.length} data-status-filter={status}>
      <div className="tx-cat-strip" role="group" aria-label="Show by status">
        <button type="button" className="tx-cat-tile tx-cat-tile-all" aria-pressed={status === 'all'} onClick={() => choose('all')} data-catalog-status="all">
          <b>{found.length}</b><span className="tx-cat-tile-label">Everything</span><small>Every entry, in its group.</small>
        </button>
        {statuses.map((s) => (
          <button key={s.id} type="button" className="tx-cat-tile" aria-pressed={status === s.id} onClick={() => choose(s.id)} data-catalog-status={s.id} data-count={count(s.id)}>
            <b>{count(s.id)}</b>
            <span className="tx-cat-tile-label"><span className="tx-cat-glyph" data-status={s.id} aria-hidden="true">{STATUS_GLYPH[s.id]}</span>{s.label}</span>
            <small>{s.means}</small>
          </button>
        ))}
      </div>
      <div className="tx-cat-bar">
        <label className="tx-cat-search">
          <span className="tr-visually-hidden">{label}</span>
          <input type="search" value={words} placeholder={label} aria-label={label} onChange={(ev) => { setWords(ev.target.value); setClosed(new Set()); }} data-catalog-search />
        </label>
        <button type="button" className="ta-btn ta-btn-quiet" onClick={everyOpen ? closeAll : openAll} disabled={!shown.length} aria-pressed={everyOpen} data-action="catalog-open-all">{everyOpen ? 'Close all groups' : 'Open all groups'}</button>
        <button type="button" className="ta-btn ta-btn-quiet" onClick={refresh} data-action="catalog-refresh">Read again</button>
      </div>
      <p className="ta-muted tx-cat-count" role="status">{rows.length === mine.length ? `${mine.length} in ${shown.length} groups.` : `${rows.length} of ${mine.length} shown, in ${shown.length} ${shown.length === 1 ? 'group' : 'groups'}.`}</p>
      {shown.length
        ? <div className="tx-cat-groups">{shown.map((x) => <Group key={x.group.id} group={x.group} rows={x.rows} total={x.total} open={isOpen(x.group.id)} toggle={() => toggle(x.group.id)} states={states} statusLabels={statusLabels} pick={pick} pickLabel={pickLabel} />)}</div>
        : <Empty>Nothing in the catalog matches. Clear the search, or choose Everything.</Empty>}
      {gaps.length ? <p className="tx-cat-gap">Not read here: {gaps.map((r) => <span key={r.registry} data-registry-gap={r.registry}>{REGISTRY_WORDS[r.registry] || r.registry} ({r.error}). </span>)}</p> : null}
      <details className="ta-details tx-cat-legend">
        <summary>How to read this</summary>
        <p className="ta-muted">A status is read from six facts, kept apart under each entry’s Details: {states.map((s) => `${STATE_WORDS[s]} (${catalog.means[s]})`).join('; ')}. Installed is not callable, and callable is not verified: only a receipt of a real run earns “verified here”.</p>
        <p className="ta-muted">Read from {catalog.read}.</p>
      </details>
    </div>
  );
}
