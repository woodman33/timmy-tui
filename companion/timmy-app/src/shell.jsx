// R12 (the finish brief): one shell for every page of the Timmy app — Timmy's permanent left rail (the mark, the project, the
// grouped pages), the top bar (where you are and the theme), the page frame (the head: its kicker, title, lead and one primary
// action; a summary band; the work area with the contextual column on its right; the page's tools row), the quiet records dock
// (this page's own requests to the companion) and the status footer (the workspace, the canvas licence as the SDK read it, and
// Export / Import of the canvas). The Card Lab's composition with Timmy's hierarchy: Timmy → project → current task → primary
// next action → work area → contextual tools and details → progress and evidence.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { onRequest, requestLog } from './api.js';
import { GROUPS, PAGES, SHORT_MENU, inShortMenu, isLean, pageOf } from './nav.js';
import { goTo, loadProjects, setDock, setDrawer, setMenuShort, setRailSlim, setTheme, switchProject, useApp } from './store.js';
import { Button, clock } from './ui.jsx';

// ── the rail ────────────────────────────────────────────────────────────────────────────────────────────────────────────

function ProjectSwitcher() {
  const config = useApp((s) => s.config);
  const projects = useApp((s) => s.projects);
  const turn = useApp((s) => s.turn);
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const project = config && config.project ? config.project : null;
  useEffect(() => {
    if (!open) return undefined;
    if (!projects) loadProjects();
    const off = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', off);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', off); document.removeEventListener('keydown', esc); };
  }, [open, projects]);
  const list = projects && projects.ok !== false && Array.isArray(projects.projects) ? projects.projects : [];
  const running = turn && ['running', 'stopping'].includes(turn.phase);
  return (
    <div className="ta-project-switch" ref={box}>
      <button type="button" className="ta-project-btn" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}
        title={project ? project.display || project.name : 'The companion named no project'}>
        <span className="ta-project-k">PROJECT</span>
        <span className="ta-project-name">{project ? project.name : config ? 'none named' : 'reading…'}</span>
        <span className="ta-project-caret" aria-hidden="true">▾</span>
      </button>
      {open ? (
        <div className="ta-project-menu" role="listbox" aria-label="Projects">
          {list.length ? list.map((p) => (
            <button key={p.id} type="button" role="option" aria-selected={!!project && project.root === p.root} disabled={running}
              className="ta-project-opt" onClick={() => { setOpen(false); switchProject(p.id); }}>
              <span>{p.name}</span>
            </button>
          )) : (
            <p className="ta-project-none">
              {!projects ? 'Asking the companion for your projects…'
                : projects.status === 401 || projects.status === 403 || projects.status === 404 || projects.ok === false
                  ? 'This companion follows one project (the folder Timmy was started in). Start Timmy in another folder to show another.'
                  : 'No other project.'}
            </p>
          )}
          {running ? <p className="ta-project-none">A turn is running: stop it before switching.</p> : null}
        </div>
      ) : null}
    </div>
  );
}

const NARROW = '(max-width: 760px)';
const subscribeNarrow = (fn) => { const m = matchMedia(NARROW); m.addEventListener('change', fn); return () => m.removeEventListener('change', fn); };
/** Whether the window is a phone's width (the rail is then a drawer). */
export const useNarrow = () => useSyncExternalStore(subscribeNarrow, () => matchMedia(NARROW).matches);

/** Whether the rail is folded to its icons: on the Canvas by default (the canvas is that page's work), anywhere the person folds it. */
export function useRailSlim() {
  const page = useApp((s) => s.page);
  const fold = useApp((s) => s.railFold);
  const short = useApp((s) => s.menuShort);
  // (round R23: the Master page's two panes are that page's work too, so the rail starts folded there as on the Canvas;
  // round R24: and on the short menu's five pages while that menu is the one shown)
  const byDefault = page === 'canvas' || page === 'master' || (short && inShortMenu(page));
  if (fold === null || fold === undefined) return byDefault;
  const chosen = fold[page] ?? fold.all;
  return chosen === undefined ? byDefault : Boolean(chosen);
}

/** Round R24: whether the rail draws the short menu: it is folded, the short menu is on, and this page is one of its five. */
export function useShortMenu() {
  const page = useApp((s) => s.page);
  const short = useApp((s) => s.menuShort);
  const slim = useRailSlim();
  return slim && short && inShortMenu(page);
}

/** What the rail says of an app that cannot open here, by why (the store's `apps`: GET /api/apps problemKind, or 'waiting'). */
const APP_OFF = Object.freeze({ 'not-installed': 'not installed', 'no-entry': 'cannot start yet', 'not-built': 'cannot start yet', waiting: 'not available yet' });

export function Rail() {
  const page = useApp((s) => s.page);
  const drawer = useApp((s) => s.drawer);
  const narrow = useNarrow();
  const nav = useRef(null);
  // the drawer on a phone: out of the tab order and the reading order while closed; open, it takes the focus, Escape closes it
  // and the focus goes back to the menu button
  useEffect(() => {
    if (!narrow || !drawer) return undefined;
    const close = nav.current && nav.current.querySelector('.ta-rail-close');
    if (close) close.focus();
    const esc = (e) => { if (e.key === 'Escape') setDrawer(false); };
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('keydown', esc); const m = document.querySelector('.ta-menu'); if (m) m.focus(); };
  }, [narrow, drawer]);
  const hidden = narrow && !drawer;
  const slim = useRailSlim();
  // which apps can open here (GET /api/apps, asked by app.jsx when the page starts and by each app's page)
  const apps = useApp((s) => s.apps);
  // round R24: the short menu, on a window wide enough for a rail (a phone's drawer keeps every page)
  const shortMenu = useShortMenu() && !narrow;
  if (shortMenu) {
    return (
      <nav ref={nav} className="ta-rail is-short" aria-label="Timmy">
        <div className="ta-rail-brand">
          <span className="ta-mark" aria-hidden="true">T</span>
        </div>
        <div className="ta-rail-group ta-rail-short" role="group" aria-label="Menu">
          {SHORT_MENU.map((m) => {
            const p = pageOf(m.id);
            return (
              <button key={m.id} type="button" className="ta-rail-item ta-rail-core" aria-current={page === m.id ? 'page' : undefined} onClick={() => goTo(m.id)} data-nav={m.id}
                title={m.word === p.title ? p.title : `${m.word}: ${p.title}`}>
                <span className="ta-rail-glyph" aria-hidden="true">{p.glyph}</span>
                <span className="ta-rail-word">{m.word}</span>
              </button>
            );
          })}
        </div>
        <button type="button" className="ta-rail-item ta-rail-core ta-rail-all" onClick={() => setMenuShort(false)} title="Show every page of the app">
          <span className="ta-rail-glyph" aria-hidden="true">⋯</span>
          <span className="ta-rail-word">All pages</span>
        </button>
      </nav>
    );
  }
  return (
    <nav ref={nav} className={`ta-rail${drawer ? ' is-open' : ''}`} aria-label="Timmy" inert={hidden} aria-hidden={hidden ? 'true' : undefined}
      {...(narrow && drawer ? { role: 'dialog', 'aria-modal': 'true' } : {})}>
      <div className="ta-rail-brand">
        <span className="ta-mark" aria-hidden="true">T</span>
        <span className="ta-rail-name">TIMMY</span>
        <button type="button" className="ta-rail-close" aria-label="Close the menu" onClick={() => setDrawer(false)}>✕</button>
        <button type="button" className="ta-rail-fold" aria-label={slim ? 'Show the menu’s words' : 'Fold the menu to its icons'} aria-pressed={slim} onClick={() => setRailSlim(!slim)} title={slim ? 'Show the words' : 'Fold to icons'}><span aria-hidden="true">{slim ? '»' : '«'}</span></button>
      </div>
      <ProjectSwitcher />
      {GROUPS.map((g) => {
        const pages = PAGES.filter((p) => p.group === g.id);
        if (!pages.length) return null;
        const items = pages.map((p) => {
          // (2026-12-17) an app that cannot open here: its button stays (the rail is permanent) and says so before the
          // click: in its name for a screen reader (a label, so the name holds folded to icons too and the title's own
          // element stays the title alone), in its title for the pop-up, and a hollow ring and a muted title for the eye
          // (the words do not fit beside the longest titles: 53 px are free at 232, 21 at 200)
          const why = apps ? apps[p.id] : null;
          const off = why && why !== 'ok' ? (APP_OFF[why] || 'cannot start yet') : '';
          return (
            <button key={p.id} type="button" className={`ta-rail-item${off ? ' is-off' : ''}`} aria-current={page === p.id ? 'page' : undefined} onClick={() => goTo(p.id)} data-nav={p.id}
              data-app-state={off ? why : undefined} aria-label={off ? `${p.title} (${off})` : undefined} title={off ? `${p.title}: ${off}${why === 'not-installed' ? ' here' : ''}` : p.title}>
              <span className="ta-rail-glyph" aria-hidden="true">{p.glyph}</span>
              <span className="ta-rail-title">{p.title}</span>
              {off ? <span className="ta-rail-off" aria-hidden="true" /> : null}
            </button>
          );
        });
        // the WORKSPACES pages behind one disclosure: open while one of them is the page shown
        if (g.disclosure) {
          return (
            <details key={g.id} className={`ta-rail-group ta-rail-${g.id} ta-rail-more`} open={pages.some((p) => p.id === page) || undefined}>
              <summary className="ta-rail-label ta-rail-summary">{g.label}</summary>
              <div role="group" aria-label={g.label}>{items}</div>
            </details>
          );
        }
        return (
          <div key={g.id} className={`ta-rail-group ta-rail-${g.id}`} role="group" aria-label={g.label || (g.id === 'start' ? 'Start' : 'More')}>
            {g.label ? <p className="ta-rail-label">{g.label}</p> : null}
            {items}
          </div>
        );
      })}
    </nav>
  );
}

// ── the top bar ─────────────────────────────────────────────────────────────────────────────────────────────────────────

export function ThemeSwitch() {
  const theme = useApp((s) => s.theme);
  return (
    <div className="ta-theme" role="group" aria-label="Theme">
      {['amber', 'glacier'].map((t) => <button key={t} type="button" aria-pressed={theme === t} onClick={() => setTheme(t)}>{t === 'amber' ? 'Amber' : 'Glacier'}</button>)}
    </div>
  );
}

export function Topbar() {
  const page = useApp((s) => s.page);
  const config = useApp((s) => s.config);
  const p = pageOf(page);
  return (
    <header className="ta-topbar">
      <button type="button" className="ta-menu" aria-label="Open the menu" aria-expanded={useApp((s) => s.drawer)} onClick={() => setDrawer(true)}><span aria-hidden="true">☰</span></button>
      <p className="ta-crumb"><span className="ta-crumb-root">{config && config.project ? config.project.name : 'Workspace'}</span><span className="ta-crumb-sep" aria-hidden="true">/</span><span className="ta-crumb-page">{p.title}</span></p>
      <div className="ta-topbar-tools">
        <ThemeSwitch />
      </div>
    </header>
  );
}

// ── the page frame ──────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * One page. `actions` (the head's buttons: the primary first), `band` (cells: [label, value]… or null), `bandEnd` (round
 * R25: what stands at the end of the summary, on its line: a lean page's state words and its few tools), `context` (the
 * right column; its heading is the page's `context` word), `tools` (the page's tools row, under the work), `fill` (the work
 * area takes the page's height: the Chat, the Canvas), `children` (the work area).
 */
export function Page({ id, actions, band, bandEnd, context, contextTitle, tools, fill = false, compact = fill, head = true, children, note }) {
  const p = pageOf(id);
  return (
    <div className={`ta-page${fill ? ' is-fill' : ''}${compact ? ' is-compact' : ''}${head ? '' : ' is-headless'}`} data-page={p.id}>
      {head ? <header className="ta-head">
        <div className="ta-head-words">
          <p className="ta-kicker">{p.kicker}</p>
          <h1 className="ta-title">{p.title}</h1>
          <p className="ta-lead">{p.lead}</p>
        </div>
        {actions ? <div className="ta-head-actions">{actions}</div> : null}
      </header> : <h1 className="tr-visually-hidden">{p.title}</h1>}
      {band && band.length ? (
        <section className="ta-band" aria-label="Summary">
          {band.map(([k, v], i) => (
            <div key={`${k}-${i}`} className="ta-cell" data-cell={k}><p className="ta-cell-k">{k}</p><div className="ta-cell-v">{v}</div></div>
          ))}
          {bandEnd ? <div className="ta-band-end">{bandEnd}</div> : null}
        </section>
      ) : null}
      {note ? <p className="ta-page-note" role="status">{note}</p> : null}
      <div className={`ta-body${context ? ' has-context' : ''}`}>
        <section className="ta-work" aria-label={p.title}>{children}</section>
        {context ? (
          <aside className="ta-context" aria-label={contextTitle || p.context}>
            <p className="ta-context-k">{(contextTitle || p.context).toUpperCase()}</p>
            {context}
          </aside>
        ) : null}
      </div>
      {tools ? <div className="ta-toolsrow" role="toolbar" aria-label={`${p.title} tools`}>{tools}</div> : null}
    </div>
  );
}

/** A section of a page's work area (a panel in the Card Lab's dark material). */
export function Panel({ title, kicker, tools, children, className = '', id }) {
  return (
    <section className={`ta-panel ${className}`} data-panel={id} aria-label={title}>
      {title || tools ? (
        <header className="ta-panel-head">
          <div className="ta-panel-titles">{kicker ? <p className="ta-kicker">{kicker}</p> : null}{title ? <h2 className="ta-panel-title">{title}</h2> : null}</div>
          {tools ? <div className="ta-panel-tools">{tools}</div> : null}
        </header>
      ) : null}
      <div className="ta-panel-body">{children}</div>
    </section>
  );
}

/**
 * A tool on a tools row: a real action, or (no `onClick`) a named one that is not available here, said so.
 * `about` (round R26) is what the tool does, for its pop-up; without it the pop-up would only repeat the label, so none shows.
 */
export function Tool({ glyph, label, onClick, disabled, why, pressed, icon = false, about = '' }) {
  const off = !onClick || disabled;
  return (
    <button type="button" className={`ta-tool${icon ? ' is-icon' : ''}`} onClick={onClick} disabled={off} aria-pressed={pressed} title={off && why ? `${label}: ${why}` : about || label} aria-label={label} data-tool={label}>
      {glyph ? <span className="ta-tool-glyph" aria-hidden="true">{glyph}</span> : null}
      <span className="ta-tool-label">{label}</span>
      {off && why ? <span className="ta-tool-why">{why}</span> : null}
    </button>
  );
}

// ── the records dock ────────────────────────────────────────────────────────────────────────────────────────────────────

const subscribeLog = (fn) => onRequest(fn);
let logVersion = 0;
onRequest(() => { logVersion += 1; });
const useLogVersion = () => useSyncExternalStore(subscribeLog, () => logVersion);

/** How many of this page's requests to the companion were not ok (no answer, or an answer of 400 or more). */
export const requestsNotOk = () => requestLog().filter((l) => l.status === 0 || l.status >= 400).length;
/** The count of {@link requestsNotOk}, read again whenever a request ends. */
export const useRequestsNotOk = () => { useLogVersion(); return requestsNotOk(); };

export function Dock() {
  const open = useApp((s) => s.dock);
  const lean = isLean(useApp((s) => s.page));
  useLogVersion();
  const [source, setSource] = useState('local');
  const bar = useRef(null);
  const was = useRef(open);
  // (round R25) opened from a lean page's summary, the records take the focus: their bar is how they are closed again
  useEffect(() => { if (lean && open && !was.current && bar.current) bar.current.focus(); was.current = open; }, [lean, open]);
  const lines = requestLog();
  const last = lines[lines.length - 1];
  const failed = lines.filter((l) => l.status === 0 || l.status >= 400).length;
  if (lean && !open) return null;
  return (
    <section className={`ta-dock${open ? ' is-open' : ''}`} aria-label="Records">
      <button type="button" ref={bar} className="ta-dock-bar" aria-expanded={open} onClick={() => setDock(!open)}>
        <span className="ta-dock-k">RECORDS</span>
        {/* G4: diagnostics are secondary: the bar says only what needs a look (a request not ok); the count is in the records */}
        {failed ? <span className="ta-dock-sum ta-dock-bad">{failed} request{failed === 1 ? '' : 's'} not ok</span> : null}
        {/* the checklist's C7: which route answered is a technical detail, read in the opened records, not on the bar */}
        {last ? <span className="ta-dock-last">last {clock(last.at)}{last.status === 0 || last.status >= 400 ? ' · not ok' : ''}</span> : null}
        <span className="ta-dock-caret" aria-hidden="true">{open ? '▾' : '▴'}</span>
      </button>
      {open ? (
        <div className="ta-dock-body">
          <div className="ta-dock-head">
            <div className="ta-seg" role="group" aria-label="Which records">
              <button type="button" aria-pressed={source === 'local'} onClick={() => setSource('local')}>Local</button>
              <button type="button" aria-pressed={source === 'cloudflare'} onClick={() => setSource('cloudflare')}>Cloudflare</button>
            </div>
            <p className="ta-muted">{source === 'local' ? `${lines.length} request${lines.length === 1 ? '' : 's'}: this page’s own, to the companion on this computer, newest last. The token rides in a header, never in these paths.` : 'Not connected here: this build reads no Cloudflare logs. Nothing below is from Cloudflare.'}</p>
          </div>
          {source === 'local' ? (
            <ol className="ta-dock-lines">
              {lines.slice(-60).map((l, i) => (
                <li key={`${l.at}-${i}`} className={l.status === 0 || l.status >= 400 ? 'is-bad' : ''}>
                  <span className="ta-when">{clock(l.at)}</span><code>{l.method}</code><code className="ta-dock-path">{l.path}</code><span>{l.status || 'no answer'}</span><span className="ta-muted">{l.ms} ms</span>
                </li>
              ))}
            </ol>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

// ── the status footer ───────────────────────────────────────────────────────────────────────────────────────────────────

export function Footer() {
  const config = useApp((s) => s.config);
  const license = useApp((s) => s.license);
  const canvasIo = useApp((s) => s.canvasIo);
  const lean = isLean(useApp((s) => s.page));
  const project = config && config.project ? config.project.name : null;
  // (round R25) a lean page keeps the height for its work: its own summary says the licence state
  if (lean) return null;
  return (
    <footer className="ta-footer">
      <span>Local workspace{project ? ` · ${project}` : ''}</span>
      <span className="ta-footer-sep" aria-hidden="true">·</span>
      <span title={license ? license.words : ''}>Canvas licence: {license ? license.state : 'read when the Canvas opens'}</span>
      {/* (round R25) Export and Import are offered where they work: on the page that holds the open Canvas */}
      {canvasIo ? <>
        <span className="ta-footer-sep" aria-hidden="true">·</span>
        <button type="button" className="ta-footer-btn" onClick={() => canvasIo.export()} title="Save this project’s canvas as a file">Export canvas</button>
        <button type="button" className="ta-footer-btn" onClick={() => canvasIo.import()} title="Open a canvas file into this project’s canvas">Import</button>
      </> : null}
      <span className="ta-footer-right">tldraw {config && config.tldrawVersion ? config.tldrawVersion : ''}</span>
    </footer>
  );
}
