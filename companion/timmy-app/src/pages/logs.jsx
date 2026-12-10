// Round R24 (the operator's order of 2026-12-09, 15:15: "this has to have a logs page also … a logs section with live logs"):
// Logs — what happened in this project, as it happens. The page reads the companion's run log (GET /api/master/log: the
// Workbench's own reading of the project's receipts, operations, jobs and events, in its words) about once a second while it
// is shown, and asks for nothing again while the store has not changed. The newest line is last, as a terminal's log is.
// The selected line's record (the raw line it was read from) is in the context column. Nothing here runs or changes anything.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { getJson } from '../api.js';
import { Page, Panel, Tool } from '../shell.jsx';
import { goTo, projectQuery } from '../store.js';
import { Button, Empty, Facts, StateWord, day } from '../ui.jsx';
import './logs.css';

const ROWS = 300;
const EVERY_MS = 1000;
/** How close to the end counts as "at the end" (the list then follows new lines). */
const NEAR_END_PX = 28;
/** The shell's one-column layout (app.css): the context column is under the page's work, not beside it. */
const STACKED = '(max-width: 900px)';

const KINDS = [
  ['all', 'All'],
  ['chat', 'Chat steps'],
  ['receipt', 'Receipts'],
  ['job', 'Jobs'],
  ['event', 'Other events'],
];
const isChat = (r) => r.source === 'bus' && r.tag.startsWith('chat.');
const kindOf = (r) => (r.source === 'receipt' ? 'receipt' : r.source === 'job' || r.source === 'operation' ? 'job' : isChat(r) ? 'chat' : 'event');
const SOURCE_WORD = { chat: 'chat', receipt: 'receipt', job: 'job', event: 'event' };

/** A line's time to the second, in this computer's time. */
const hms = (iso) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleTimeString('en-US', { hour12: false }) : '—';
};

/** The project's log: read on open, then about once a second while `live` and the page is shown. */
function useRunLog(live) {
  const [log, setLog] = useState(null);
  const [error, setError] = useState('');
  const [readAt, setReadAt] = useState(null);
  const sig = useRef('');
  const read = useCallback(async (again) => {
    const r = await getJson(`/api/master/log?max=${ROWS}${!again && sig.current ? `&sig=${encodeURIComponent(sig.current)}` : ''}${projectQuery('&')}`);
    if (r && r.ok) {
      setError('');
      setReadAt(Date.now());
      if (!r.same) { sig.current = r.sig; setLog(r); }
      return;
    }
    setError((r && r.error) || `The companion answered ${r && r.status ? r.status : 'nothing'}.`);
  }, []);
  useEffect(() => { read(true); }, [read]);
  useEffect(() => {
    if (!live) return undefined;
    let stopped = false;
    let timer = 0;
    const loop = async () => {
      if (stopped) return;
      if (document.visibilityState === 'visible') await read(false);
      if (!stopped) timer = setTimeout(loop, EVERY_MS);
    };
    timer = setTimeout(loop, EVERY_MS);
    return () => { stopped = true; clearTimeout(timer); };
  }, [live, read]);
  return { log, error, readAt, read };
}

/** The record behind the selected line: its facts, and the raw line it was read from (asked for when it is selected). */
function LineDetail({ row }) {
  const [record, setRecord] = useState(null);
  const key = row ? row.key : '';
  useEffect(() => {
    if (!key) { setRecord(null); return undefined; }
    let gone = false;
    setRecord(null);
    getJson(`/api/master/log/row?key=${encodeURIComponent(key)}&max=${ROWS}${projectQuery('&')}`).then((r) => { if (!gone) setRecord(r); });
    return () => { gone = true; };
  }, [key]);
  // where the record is under the lines, selecting a line brings its record into view (the lines stay a scroll away)
  const root = useRef(null);
  useEffect(() => {
    const el = root.current;
    if (!key || !el || typeof matchMedia !== 'function' || !matchMedia(STACKED).matches) return;
    try { el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest' }); } catch { el.scrollIntoView(); }
  }, [key]);
  const raw = useMemo(() => {
    if (!record || !record.ok) return '';
    try { return JSON.stringify(JSON.parse(record.raw), null, 2); } catch { return String(record.raw || ''); }
  }, [record]);
  if (!row) return <p className="ta-muted">Select a line to see the record behind it.</p>;
  return (
    <div className="tx-logs-detail" data-line={row.key} ref={root}>
      <p className="tx-logs-detail-title">{row.summary || row.tag}</p>
      <Facts rows={[
        ['when', day(row.at)],
        ['kind', row.tag],
        ['state', row.word || null],
        ['receipt', row.hash ? <code>{row.hash}</code> : null],
        ['place on the chain', row.seq ? `#${row.seq}` : null],
        ['operation', row.operation || null],
        ['job', row.job || null],
        ['read from', row.where],
      ]} />
      <p className="tx-logs-detail-k">THE RECORD</p>
      {!record ? <p className="ta-muted" role="status">Reading the record…</p>
        : !record.ok ? <p className="ta-result" role="status">The record could not be read: {record.error || `the companion answered ${record.status || 'nothing'}`}</p>
          : <pre className="tx-logs-raw" tabIndex={0} aria-label="The record this line was read from">{raw}</pre>}
    </div>
  );
}

function LogTable({ rows, selected, onSelect }) {
  const move = (e, step) => {
    const next = step > 0 ? e.currentTarget.nextElementSibling : e.currentTarget.previousElementSibling;
    if (next) { e.preventDefault(); next.focus(); }
  };
  return (
    <table className="ta-table tx-logs-table">
      <thead><tr><th>Time</th><th>From</th><th className="tx-logs-col-tag">Kind</th><th>What happened</th><th>State</th></tr></thead>
      <tbody>
        {rows.map((r) => {
          const kind = kindOf(r);
          const on = selected === r.key;
          return (
            <tr key={r.key} data-line={r.key} data-kind={kind} data-tag={r.tag} data-tone={r.tone} aria-selected={on} tabIndex={0}
              onClick={() => onSelect(r.key)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(r.key); }
                else if (e.key === 'ArrowDown') move(e, 1);
                else if (e.key === 'ArrowUp') move(e, -1);
              }}>
              <td className="tx-logs-time">{hms(r.at)}</td>
              <td><span className={`tx-logs-from is-${kind}`}>{SOURCE_WORD[kind]}</span></td>
              <td className="tx-logs-col-tag ta-clip" title={r.tag}>{r.tag}</td>
              <td className="tx-logs-what" title={r.summary}>{r.summary}</td>
              <td className={`tx-logs-state is-${r.tone}`}>{r.word || <span className="ta-muted">—</span>}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export default function LogsPage() {
  const [live, setLive] = useState(true);
  const [kind, setKind] = useState('all');
  const [find, setFind] = useState('');
  const [selected, setSelected] = useState('');
  const [fresh, setFresh] = useState(0);
  const { log, error, readAt, read } = useRunLog(live);
  const rows = log && Array.isArray(log.events) ? log.events : [];
  const shown = useMemo(() => {
    const words = find.trim().toLowerCase();
    return rows.filter((r) => (kind === 'all' || kindOf(r) === kind) && (!words || `${r.tag} ${r.summary} ${r.word}`.toLowerCase().includes(words)));
  }, [rows, kind, find]);
  const row = useMemo(() => rows.find((r) => r.key === selected) || null, [rows, selected]);

  // the list follows new lines while it is at its end; scrolled up, it stays where the person put it and counts what arrived
  const box = useRef(null);
  const atEnd = useRef(true);
  const lastKey = useRef('');
  const toEnd = () => { const el = box.current; if (el) { el.scrollTop = el.scrollHeight; atEnd.current = true; setFresh(0); } };
  const onScroll = () => {
    const el = box.current;
    if (!el) return;
    atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_END_PX;
    if (atEnd.current) setFresh(0);
  };
  const newest = shown.length ? shown[shown.length - 1].key : '';
  useLayoutEffect(() => {
    if (!newest || newest === lastKey.current) return;
    const was = shown.findIndex((r) => r.key === lastKey.current);
    const added = lastKey.current ? (was >= 0 ? shown.length - 1 - was : shown.length) : 0;
    lastKey.current = newest;
    if (atEnd.current) toEnd(); else if (added > 0) setFresh((n) => n + added);
  }, [newest]); // eslint-disable-line react-hooks/exhaustive-deps
  // a change of Show or Find is a different list: it starts at its end again, and nothing in it counts as newly arrived
  useEffect(() => { lastKey.current = ''; atEnd.current = true; setFresh(0); const el = box.current; if (el) el.scrollTop = el.scrollHeight; }, [kind, find]);

  const chain = log && log.chain ? log.chain : null;
  const verified = chain && chain.state === 'verified';
  const more = log && typeof log.more === 'number' ? log.more : 0;
  return (
    <Page id="logs" fill
      actions={<Button onClick={() => read(true)}>Read again</Button>}
      band={[
        ['PROJECT', log && log.project ? log.project.name : <span className="ta-muted">reading…</span>],
        ['RECEIPT CHAIN', !chain ? <span className="ta-muted">reading…</span>
          : <span className="tx-logs-chain" data-chain={chain.state}><span className={verified ? 'ta-verified' : chain.state === 'empty' ? 'ta-muted' : 'ta-unverified'} aria-hidden="true">{verified ? '✓' : chain.state === 'empty' ? '·' : '✕'}</span> {chain.words}</span>],
        ['LINES', log ? <>{rows.length}{more ? <span className="ta-muted"> · {more.toLocaleString('en-US')} older not listed</span> : null}</> : <span className="ta-muted">—</span>],
        ['UPDATES', live ? <><StateWord word="live" live /> <span className="ta-muted">{readAt ? `read ${hms(new Date(readAt).toISOString())}` : 'reading…'}</span></>
          : <><StateWord word="paused" /> <span className="ta-muted">{readAt ? `last read ${hms(new Date(readAt).toISOString())}` : ''}</span></>],
      ]}
      context={<LineDetail row={row} />}
      tools={<>
        <span className="ta-toolsrow-k">SHOW</span>
        {KINDS.map(([id, label]) => <Tool key={id} label={label} pressed={kind === id} onClick={() => setKind(id)} />)}
        <span className="ta-toolsrow-sep" aria-hidden="true" />
        <Tool glyph={live ? '❚❚' : '▶'} label={live ? 'Pause' : 'Go live'} onClick={() => setLive(!live)} />
        <label className="tx-logs-find">
          <span className="tx-logs-find-k">FIND</span>
          <input className="ta-search tx-logs-find-input" type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Words in a line" aria-label="Find in the log" />
        </label>
      </>}>
      <Panel id="logs" kicker="THE PROJECT" title="Log" className="tx-logs-panel"
        tools={!live ? <span className="tx-logs-paused" role="status">Paused: new lines are not read until you go live.</span> : null}>
        {error && !log ? <div role="status"><p className="ta-result">The log could not be read: {error}</p><Button onClick={() => read(true)}>Read again</Button></div>
          : !log ? <Empty>Reading the project’s log…</Empty>
            : !rows.length ? (
              <div className="tx-logs-empty">
                <Empty>Nothing has happened in this project yet. Send a message on Master, or open a session there with +. Each step shows here as it happens.</Empty>
                <Button kind="primary" onClick={() => goTo('master')}>Open Master</Button>
              </div>
            )
              : !shown.length ? <Empty>No line matches. Show All and clear Find to see all {rows.length}.</Empty>
                : (
                  <div className="tx-logs-wrap">
                    <div className="tx-logs-scroll" ref={box} onScroll={onScroll}>
                      <LogTable rows={shown} selected={selected} onSelect={setSelected} />
                    </div>
                    {fresh > 0 ? <button type="button" className="tx-logs-new" onClick={toEnd}>{fresh} new {fresh === 1 ? 'line' : 'lines'} ↓</button> : null}
                    <p className="tx-logs-sr" role="status" aria-live="polite">{fresh > 0 ? `${fresh} new ${fresh === 1 ? 'line' : 'lines'} below` : ''}</p>
                  </div>
                )}
        {error && log ? <p className="tx-logs-stale" role="status">Not updating: {error}</p> : null}
      </Panel>
    </Page>
  );
}
