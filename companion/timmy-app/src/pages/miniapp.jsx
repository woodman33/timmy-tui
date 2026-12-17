// R13 (the 2026-10-26 integration order): the four launch mini-apps and Timmy Animate on the permanent rail. Each page reads
// /api/apps (src/companion/miniapps/routes.ts): an app Timmy can host here opens inside this page's frame, through the gateway
// address the companion gives for this principal and project (the launch address is one-time and short-lived). An app that
// cannot open here says so once, in plain words, with the one step that is missing (2026-12-17: a fresh clone names no app
// folder, and every app page was a dead end in a builder's words); the integration register's record (owner, revision,
// date, next step) is kept, folded. Nothing here stands in for an app: no mock canvas, no sample data.
import { useCallback, useEffect, useRef, useState } from 'react';
import { getJson, postJson } from '../api.js';
import { Page, Panel } from '../shell.jsx';
import { PAGES, aimAgent, aimCanvasOperation, goBack, goTo, noteApps, projectQuery, takeAppTarget, useApp } from '../store.js';
import { MenuButton, MenuGroup, MenuItem } from '../menu.jsx';
import { operations } from './op-node.jsx';
import { Button, Facts, StateWord } from '../ui.jsx';
import './miniapp.css';

const WAITING = {
  'awaiting-owner-checkpoint': 'Waiting for the owner’s checkpoint',
  'no-owner': 'Not built: no owner assigned',
};

/**
 * The launch path for an app with the theme contract: its own path (Open inspection's `/?run=<id>`, or its root) with
 * `theme=` and, when the app reads it there, the exact origin of this page (Card Lab's themeHostOrigin); null for another app.
 */
export function themedPath(app, to, theme) {
  if (!app || !app.theme) return to;
  const u = new URL(to || '/', 'http://app.invalid');
  u.searchParams.set('theme', theme === 'glacier' ? 'glacier' : 'amber');
  if (app.theme.hostOriginParam && typeof location !== 'undefined') u.searchParams.set(app.theme.hostOriginParam, location.origin);
  return `${u.pathname}${u.search}`;
}

function useApps() {
  const generation = useApp((s) => s.projectId);
  const [apps, setApps] = useState(null);
  const read = useCallback(() => getJson(`/api/apps${projectQuery()}`).then((r) => { setApps(r); noteApps(r); }), []);
  useEffect(() => { read(); }, [read, generation]);
  return [apps, read];
}

/**
 * The integration register's record of an app's source (owner, revision, date, next step), folded: a builder's record, kept
 * for whoever wants it. It was the page's content before (2026-12-17). `open`: shown unfolded, where its "next step" is
 * the only word the page has on what is missing (an app whose source its owner has not handed over).
 */
function BuildRecord({ a, open = false }) {
  const o = a.observed;
  if (!o) return null;
  return (
    <details className="ta-miniapp-record" open={open || undefined}>
      <summary>Build record</summary>
      <Facts rows={[['owner', o.owner], ['source', o.revision], ['recorded', o.observedAt], ...(a.installed ? [['installed here', /^[0-9a-f]{40}$/.test(a.installed) ? a.installed.slice(0, 8) : a.installed]] : []), ['next step', o.next]]} />
    </details>
  );
}

/**
 * The one step that connects an app this Timmy was not given the folder of, for a person who has that folder on this
 * computer: the line to start Timmy with. A button copies it and says so on itself for a moment (and to a screen reader
 * through a status that takes no room); where the page may not use the clipboard, a line under it says to select it.
 */
function Connect({ a }) {
  const [copied, setCopied] = useState(''); // '' | 'done' | 'failed'
  const line = `${a.folderVariable}="/path/to/the/app" timmy app`;
  const copy = async () => {
    try { if (!window.isSecureContext || !navigator.clipboard) throw new Error('no clipboard on this page'); await navigator.clipboard.writeText(line); setCopied('done'); }
    catch { setCopied('failed'); }
  };
  // the button goes back to "Copy" after a moment; a failure's line stays until the next try
  useEffect(() => {
    if (copied !== 'done') return undefined;
    const back = setTimeout(() => setCopied(''), 2400);
    return () => clearTimeout(back);
  }, [copied]);
  return (
    <section className="ta-miniapp-connect" data-connect={a.id} aria-label={`Connect ${a.title}`}>
      <p className="ta-kicker">HAVE ITS FOLDER ON THIS COMPUTER?</p>
      <p className="ta-miniapp-step">Start Timmy with the folder named, putting its path in place of the example:</p>
      <div className="ta-miniapp-line">
        <pre className="ta-miniapp-cmd" tabIndex={0} aria-label="The line to start Timmy with"><code>{line}</code></pre>
        <Button onClick={copy} data-act="copy-connect" title="Copy the line">{copied === 'done' ? 'Copied' : 'Copy'}</Button>
      </div>
      <p className={copied === 'failed' ? 'ta-muted ta-miniapp-copied' : 'tr-visually-hidden'} role="status">{copied === 'done' ? 'Copied.' : copied === 'failed' ? 'Select the line and copy it.' : ''}</p>
    </section>
  );
}

/**
 * The spatial tools order (2026-10-28): 3D Model Studio's Gaussian-splat operations (Timmy's own jobs: KIRI in Blender, Brush;
 * gsplat awaiting an NVIDIA worker), each opening on the shared Workspace canvas as an operation node. One that cannot run here
 * is listed with its precise reason, never as a working item. Model Studio's own page is its owner's; this menu is the host's.
 */
function SplatMenu() {
  const [specs, setSpecs] = useState(null);
  useEffect(() => { operations().then((all) => setSpecs(all.filter((o) => o.app === 'spatial'))); }, []);
  return (
    <MenuButton label="Gaussian splats" glyph="✷" title="Gaussian-splat operations on the Workspace" menuLabel="Gaussian-splat operations" buttonClass="ta-btn ta-splat-menu" data={{ 'data-menu': 'splats' }}>
      {(close) => (
        <>
          <MenuGroup label="On the Workspace canvas">
            {!specs ? <p className="ta-menu-note">Reading the operations…</p> : specs.map((o) => {
              const why = o.available && o.available.ok === false ? o.available.why : null;
              return <MenuItem key={o.id} close={close} disabled={Boolean(why)} hint={why || (o.heavy ? `${o.lead} It ${o.heavy}.` : o.lead)} data={{ 'data-splat-op': o.id, 'data-op-available': why ? 'no' : 'yes' }} onSelect={() => aimCanvasOperation(o.id)}>{o.label}</MenuItem>;
            })}
          </MenuGroup>
          <MenuGroup label="Also">
            <MenuItem close={close} onSelect={() => goTo('canvas')} data={{ 'data-act': 'import-splat' }} hint="Import from apps → From this computer: a splat (PLY) or a posed dataset (zip)">Bring a splat onto the Workspace…</MenuItem>
          </MenuGroup>
          <p className="ta-menu-note">A splat is an appearance reconstruction: not measured geometry, a watertight mesh or verified CAD.</p>
        </>
      )}
    </MenuButton>
  );
}

export function MiniAppPage({ appId }) {
  const [apps, read] = useApps();
  const [open, setOpen] = useState(null); // { url } while framed
  const [busy, setBusy] = useState('');
  const [words, setWords] = useState('');
  const a = apps && apps.ok ? apps.apps.find((x) => x.id === appId) : null;
  const projectNow = useApp((s) => s.projectId);
  const from = useApp((s) => s.from);
  const fromTitle = (PAGES.find((x) => x.id === from && x.id !== appId) || { title: 'Chat' }).title;
  // another project: the frame of the one left is closed (its grant there was ended by the companion when this one opens)
  useEffect(() => { setOpen(null); }, [projectNow]);
  // while framed, the grant is renewed with this page's own session; a page whose session ended cannot renew, so the app
  // refuses its frame within the grant's time (src/companion/miniapps/host.ts GRANT_MS)
  useEffect(() => {
    if (!open) return undefined;
    const t = setInterval(async () => {
      const r = await postJson(`/api/apps/${appId}/renew${projectQuery()}`, {});
      if (!r.ok) { setOpen(null); setWords(r.error || 'The app was closed: open it again.'); }
    }, 5 * 60_000);
    return () => clearInterval(t);
  }, [open, appId]);

  const theme = useApp((s) => s.theme);
  const frame = useRef(null);
  const start = async (to) => {
    setBusy('open'); setWords('');
    const at = themedPath(a, typeof to === 'string' ? to : null, theme);
    const r = await postJson(`/api/apps/${appId}/open${projectQuery()}`, at ? { to: at } : {});
    setBusy('');
    if (r.ok && r.url) setOpen({ url: r.url, startedAt: r.startedAt });
    else setWords(r.error || 'The companion did not open the app.');
    read();
  };
  const stop = async () => {
    setBusy('stop');
    const r = await postJson(`/api/apps/${appId}/stop${projectQuery()}`, {});
    setBusy(''); setOpen(null);
    setWords(r.ok ? (r.stopped ? 'Stopped. Its work is kept in this project.' : 'It was not running.') : (r.error || 'The companion did not stop it.'));
    read();
  };

  // the theme contract v1 (an app that declares it): the frame's exact origin gets the theme on load, on its ready, on change
  const frameOrigin = open ? (() => { try { return new URL(open.url).origin; } catch { return null; } })() : null;
  const sendTheme = useCallback(() => {
    const w = frame.current && frame.current.contentWindow;
    if (!w || !frameOrigin || !a || !a.theme) return;
    try { w.postMessage({ type: 'timmy:theme', version: 1, theme }, frameOrigin); } catch { /* the frame went away */ }
  }, [frameOrigin, a, theme]);
  useEffect(() => { sendTheme(); }, [sendTheme]);
  useEffect(() => {
    if (!open || !a || !a.theme || !a.theme.ready) return undefined;
    const ready = (e) => {
      const w = frame.current && frame.current.contentWindow;
      if (!w || e.source !== w || e.origin !== frameOrigin) return;
      const d = e.data;
      if (d && typeof d === 'object' && d.type === 'timmy:theme-ready' && d.version === 1) sendTheme();
    };
    window.addEventListener('message', ready);
    return () => window.removeEventListener('message', ready);
  }, [open, a, frameOrigin, sendTheme]);
  // the frame contract (registry `frame`): the app's own full-screen moment (Card Lab's scanner), from the frame's exact origin
  const [immersive, setImmersive] = useState(false);
  useEffect(() => {
    setImmersive(false);
    if (!open || !a || !a.frame || !a.frame.immersive) return undefined;
    const ask = (e) => {
      const w = frame.current && frame.current.contentWindow;
      if (!w || e.source !== w || e.origin !== frameOrigin) return;
      const d = e.data;
      if (d && typeof d === 'object' && d.type === 'timmy:immersive' && d.version === 1 && typeof d.on === 'boolean') setImmersive(d.on);
    };
    window.addEventListener('message', ask);
    return () => window.removeEventListener('message', ask);
  }, [open, a, frameOrigin]);
  const frameLoaded = () => { setImmersive(false); sendTheme(); };
  const hostableNow = !!(a && a.hostable);
  useEffect(() => { if (hostableNow) { const to = takeAppTarget(appId); if (to !== null && to !== undefined) start(to); } }, [hostableNow, appId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!apps) return <Page id={appId}><p className="ta-muted">Reading the mini-apps…</p></Page>;
  if (!apps.ok || !a) return <Page id={appId}><p className="ta-result" role="status">{apps.error || 'The companion did not list this app.'}</p></Page>;

  if (open) {
    return (
      <Page id={appId} fill head={false}>
        <div className={`ta-miniapp${immersive ? ' is-immersive' : ''}`} data-miniapp={appId} data-miniapp-state="open" data-immersive={immersive ? 'true' : 'false'}>
          <div className="ta-miniapp-bar" role="toolbar" aria-label={`${a.title} controls`}>
            {/* the checklist's A1 and C8: the same way out of every app — back to the page the person came from (the app keeps
                running for this project), its results in Files, or Stop */}
            <Button onClick={goBack} className="ta-miniapp-back" title={`Back to ${fromTitle}; ${a.title} keeps running for this project`}>← {fromTitle}</Button>
            <span className="ta-miniapp-name">{a.title}</span>
            <StateWord word="app open" />
            <span className="ta-muted ta-miniapp-where" title="The Timmy project this app keeps its work in (the app's own document titles are its own)">{apps.project ? `Timmy project: ${apps.project}` : ''}</span>
            <span className="ta-miniapp-gap" />
            {appId === 'model-studio' ? <SplatMenu /> : null}
            <Button onClick={() => goTo('files')} title={`What ${a.title}'s jobs made, in this project's Files`}>Results in Files</Button>
            <Button onClick={() => aimAgent({ kind: 'app', app: appId })} data-action="send-to-agent" title={`Start an agent run in the Control Room on ${a.title}'s outputs in this project`}>Send to an agent</Button>
            <Button onClick={stop} disabled={busy === 'stop'} title={`Stop ${a.title} for this project`}>Stop</Button>
          </div>
          <iframe ref={frame} className="ta-miniapp-frame" title={a.title} src={open.url} data-miniapp-frame={appId} onLoad={frameLoaded}
            allow={a.frame && a.frame.allow && a.frame.allow.length ? a.frame.allow.join('; ') : undefined} />
        </div>
      </Page>
    );
  }

  const hostable = a.hostable;
  // (2026-12-17) an app that cannot open here says so once. No summary band: its two cells said "not available here" again
  // and named the project the rail and the top bar already show. No lone "back" button: the rail is beside the page. What
  // the app is for stands in the page's head, so it is not said a second time in the panel.
  if (!hostable) {
    const missing = a.problemKind === 'not-installed';
    return (
      <Page id={appId} actions={appId === 'model-studio' ? <SplatMenu /> : null} note={words || null}>
        <Panel title={missing ? `${a.title} is not installed here` : a.problem ? `${a.title} cannot start yet` : WAITING[a.availability]} kicker={a.kind.toUpperCase()} id={`miniapp-${appId}`}>
          <div className="ta-miniapp-missing" data-miniapp-missing={appId} data-miniapp-state={a.problemKind || a.availability}>
            {missing ? <p className="ta-miniapp-why">It is a separate app, and this Timmy has not been given its folder.</p> : null}
            {!missing && a.problem ? <p className="ta-result" role="status">{a.problem}</p> : null}
            {missing && a.folderVariable ? <Connect a={a} /> : null}
            <BuildRecord a={a} open={!a.problem} />
          </div>
        </Panel>
      </Page>
    );
  }
  return (
    <Page
      id={appId}
      actions={<><Button kind="primary" onClick={() => start()} disabled={busy === 'open'}>{busy === 'open' ? 'Opening…' : a.running ? `Return to ${a.title}` : `Open ${a.title}`}</Button>{appId === 'model-studio' ? <SplatMenu /> : null}<Button onClick={() => goTo('files')}>Results in Files</Button></>}
      band={[['status', a.running ? 'running' : 'ready to open'], ['project', apps.project || 'none open']]}
      note={words || null}
    >
      <Panel title={`${a.title} runs here as its owner built it`} kicker={a.kind.toUpperCase()} id={`miniapp-${appId}`}>
        <p className="ta-miniapp-lead">{a.lead}</p>
        <p className="ta-muted">It keeps its work in this project’s own folder, separate for each person signed in. Paid model calls stay held.</p>
        <BuildRecord a={a} />
      </Panel>
    </Page>
  );
}

export const CardLabPage = () => <MiniAppPage appId="card-lab" />;
export const FilmRoomPage = () => <MiniAppPage appId="film-room" />;
export const ModelStudioPage = () => <MiniAppPage appId="model-studio" />;
export const StreamStudioPage = () => <MiniAppPage appId="stream-studio" />;
export const AnimatePage = () => <MiniAppPage appId="animate" />;
