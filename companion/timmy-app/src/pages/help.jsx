// R12 (the finish brief): Help & find — what each page of the rail is for (the rail's own words, ../nav.js), how to start, the
// keys, and where Timmy keeps what it does; a find box filters all of it and goes to the page an entry names. Nothing here is
// read from the companion: these are the app's own words about itself.
import { useMemo, useState } from 'react';
import { GROUPS, PAGES } from '../nav.js';
import { Page, Panel } from '../shell.jsx';
import { goTo } from '../store.js';
import { Button, Empty } from '../ui.jsx';
import './help.css';

/** How to start: one path through the app, each step on the page that does it. */
const START = [
  { n: '1', title: 'Choose a model', words: 'On Models & accounts: let Timmy look for the models on this computer (it asks you first), or connect a cloud account. Use one.', page: 'models' },
  { n: '2', title: 'Work in Chat', words: 'Say what you want to work on. Its tools ask you first (NEEDS YOU); Stop ends a turn at any time; each answer is sealed with a receipt.', page: 'chat' },
  { n: '3', title: 'Lay it out on the Workspace canvas', words: 'One canvas for this project: the agent’s console, the chosen model, the last receipt, any app’s results imported, and your own notes and arrows.', page: 'canvas' },
  { n: '4', title: 'Check the proof', words: 'Runs & receipts: what ran, the model or tool that did it, and whether its receipt verified.', page: 'runs' },
];

/** The keys: the composer's and the desk's (tldraw's own shortcuts). */
const KEYS = [
  { keys: ['Enter'], words: 'Send the message (on a keyboard; on a phone Enter is a new line)', where: 'Chat · the composer', page: 'chat' },
  { keys: ['Shift', 'Enter'], words: 'A new line in the message', where: 'Chat · the composer', page: 'chat' },
  { keys: ['⌘ / Ctrl', 'Enter'], words: 'Send the message, always', where: 'Chat · the composer', page: 'chat' },
  { keys: ['V'], words: 'Arrange: select and move what is on the desk', where: 'Canvas', page: 'canvas' },
  { keys: ['H'], words: 'Hand: move around the desk', where: 'Canvas', page: 'canvas' },
  { keys: ['D'], words: 'Draw', where: 'Canvas', page: 'canvas' },
  { keys: ['A'], words: 'Connect: an arrow, bound to the cards it joins', where: 'Canvas', page: 'canvas' },
  { keys: ['T'], words: 'Text', where: 'Canvas', page: 'canvas' },
  { keys: ['⌘ / Ctrl', 'Z'], words: 'Undo', where: 'Canvas', page: 'canvas' },
  { keys: ['⌘ / Ctrl', 'Shift', 'Z'], words: 'Redo', where: 'Canvas', page: 'canvas' },
  { keys: ['Delete'], words: 'Delete what is selected on the desk', where: 'Canvas', page: 'canvas' },
  // rounds R23 and R24: the Master page's message line and the Logs page
  { keys: ['/'], words: 'List this project’s skills and the page’s commands; choosing a skill attaches it to the next message', where: 'Master · the message line', page: 'master' },
  { keys: ['@'], words: 'List the integrations; choosing one names it in the next message', where: 'Master · the message line', page: 'master' },
  { keys: ['+'], words: 'Open a harness or a shell as a terminal node, or add a workflow node', where: 'Master · the message line', page: 'master' },
  { keys: ['Tab'], words: 'Complete the highlighted row of a list (Esc closes the list)', where: 'Master · the message line', page: 'master' },
  // round R24, slice 3: the Master board's own tools (the dock under the board)
  { keys: ['V'], words: 'Pick: pick nodes, move them, resize them', where: 'Master · the board', page: 'master' },
  { keys: ['H'], words: 'Move: drag the board', where: 'Master · the board', page: 'master' },
  { keys: ['W'], words: 'Wire: connect two nodes with a wire of your own', where: 'Master · the board', page: 'master' },
  { keys: ['N'], words: 'Note: a note where you click next (Enter: in the middle of the view; Esc cancels)', where: 'Master · the board', page: 'master' },
  { keys: ['A'], words: 'Ask: put the picked nodes, notes and wires in the message line', where: 'Master · the board', page: 'master' },
  // round R24, slice 4: what a note grows
  { keys: ['B'], words: 'Branch: fork the picked notes to the hands ticked in the Branch menu, each in a terminal of its own; a test hand gets a TEST node with a plan, and nothing starts', where: 'Master · the board', page: 'master' },
  { keys: ['G'], words: 'Add: send the picked notes into the main workflow as orders, one turn each, in the order added', where: 'Master · the board', page: 'master' },
  { keys: ['R'], words: 'Harvest: bring the picked terminals’ last screens, and the picked tests’ results, back to the board as notes', where: 'Master · the board', page: 'master' },
  { keys: ['T'], words: 'Trace: light only the lineage of what is picked (T or Esc ends it)', where: 'Master · the board', page: 'master' },
  { keys: ['Shift', '1'], words: 'Fit: every node in view', where: 'Master · the board', page: 'master' },
  { keys: ['↑', '↓'], words: 'Move along the lines (Enter shows the record behind a line)', where: 'Logs', page: 'logs' },
];

/** Where Timmy keeps what it does (as this build keeps it; nothing here is a promise of more). */
const KEPT = [
  { title: 'Receipts', words: 'Each sealed answer and MCP call gets a receipt in the project’s receipt chain (.timmy/receipts in the project). The app shows whether each one verified.', page: 'runs' },
  { title: 'The conversation', words: 'One conversation per project, shared by every surface of Timmy (the terminal, this app, the Workbench); New conversation starts another and keeps the last one.', page: 'chat' },
  { title: 'The desk', words: 'One desk per project, kept in Timmy’s project storage and saved as you work. Export canvas in the footer saves it as a file; Import opens one again.', page: 'canvas' },
  { title: 'MCP calls', words: 'Each call made from Tools & integrations is kept with its request, answer and wire trace under .timmy/mcp in the project.', page: 'tools' },
  { title: 'The log', words: 'Each step is a line in the project’s event stream, beside its receipts (.timmy/receipts in the project, unless a shared store is set): a turn’s tools, what waited on you and what you decided, sessions and jobs. Logs shows it as it happens. An answer’s text and what a NEEDS YOU asked are not written there.', page: 'logs' },
  { title: 'Sessions', words: 'A harness or a shell opened on Master is one program on a tmux server of its own; timmy session ls in a terminal lists the same ones. Each open, send and close is sealed; a send’s receipt holds the size and SHA-256 of what was typed, never the text.', page: 'master' },
  { title: 'Nodes the run adds', words: 'On Master the board adds nodes by itself. A tool the agent called gets a node when the log lists the call. A harness the agent asks for gets an ASKED node: nothing has started, and it starts only when you press Open on that node (Dismiss answers no). The plan is kept in the project (.timmy/sessions/plans, for a day); timmy session pending lists the same plans. Every node has its own LOG: its lines of the project’s log.', page: 'master' },
  { title: 'Notes and wires', words: 'A note you write on Master’s board and a wire you make between two nodes are yours: they are saved with the board in the project’s board storage, and a wire starts nothing. A note goes nowhere until you Add it, Branch it or Ask with it.', page: 'master' },
  { title: 'What a note grows', words: 'Branch starts a real session beside the note for each hand you ticked: a harness with a one-task form (rig -p, pydantic-deep run, pi -p …) gets the note as its one task and ends when it has answered; any other harness is opened and the note is typed in; the shell runs the note’s first shell block as one command. The note’s text is given to the program and kept in no session plan, record or receipt: those hold its size and SHA-256. Add sends the note to the agent as a turn of the conversation, where it is kept like any message; while a turn runs the order waits on the board. Harvest copies a terminal’s last screen into a new note. The limbs are saved with the board.', page: 'master' },
  { title: 'A test on a copy', words: 'On Master a note can be branched to a test: OpenHands (in its container) or Qwen Code, on a copy of the project and a model of this computer. The TEST node shows the plan first and nothing starts until you press Start. The run is the Control Room’s own: its record, with the task, is kept under your Timmy home (control-runs), its copy of the project beside it, and its receipt in the project’s chain. The project itself is not changed; what the test changed is listed on the node and stays on the copy.', page: 'master' },
  { title: 'This app’s choices', words: 'The theme, the page you were on and whether Timmy may ask this computer’s Ollama are kept in this browser only. The launch token is kept in this page’s memory, never stored.', page: 'settings' },
];

const norm = (t) => String(t || '').toLowerCase();

export default function HelpPage() {
  const [find, setFind] = useState('');
  const f = norm(find).trim();
  const has = (...parts) => !f || parts.some((p) => norm(p).includes(f));
  const pages = useMemo(() => PAGES.filter((p) => has(p.title, p.lead, p.kicker)), [f]); // eslint-disable-line react-hooks/exhaustive-deps
  const start = START.filter((s) => has(s.title, s.words));
  const keys = KEYS.filter((k) => has(k.keys.join(' '), k.words, k.where));
  const kept = KEPT.filter((k) => has(k.title, k.words));
  const none = f && !pages.length && !start.length && !keys.length && !kept.length;
  return (
    <Page id="help"
      actions={<Button kind="primary" onClick={() => goTo('models')}>Start: choose a model</Button>}
      context={(
        <div className="tx-help-keys">
          {KEYS.slice(0, 3).map((k) => <p key={k.words}><span className="tx-help-k">{k.keys.map((x) => <kbd key={x}>{x}</kbd>)}</span> {k.words}</p>)}
          <p className="ta-muted">On the desk, tldraw’s own keys: V, H, D, A, T; ⌘/Ctrl + Z undoes.</p>
        </div>
      )}>
      <div className="tx-help-find">
        <input className="ta-search" type="search" placeholder="Find a page, a key, or where something is kept" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find in help" />
        {none ? <Empty>Nothing in help matches “{find}”.</Empty> : null}
      </div>
      {start.length ? (
        <Panel id="start" kicker="HOW TO START" title="Model → Chat → Canvas → proof">
          <ol className="tx-help-steps">
            {start.map((s) => (
              <li key={s.n}>
                <span className="tx-help-n" aria-hidden="true">{s.n}</span>
                <div><p className="tx-help-title">{s.title}</p><p className="ta-muted">{s.words}</p></div>
                <Button onClick={() => goTo(s.page)}>Open</Button>
              </li>
            ))}
          </ol>
        </Panel>
      ) : null}
      {pages.length ? (
        <Panel id="pages" kicker="THE PAGES" title="What each page is for">
          {GROUPS.map((g) => {
            const ps = pages.filter((p) => p.group === g.id);
            if (!ps.length) return null;
            return (
              <div key={g.id} className="tx-help-group">
                {g.label ? <p className="ta-context-k">{g.label}</p> : null}
                <ul className="tx-help-pages">
                  {ps.map((p) => (
                    <li key={p.id}>
                      <button type="button" className="tx-help-page" onClick={() => goTo(p.id)} data-goto={p.id}>
                        <span className="tx-help-glyph" aria-hidden="true">{p.glyph}</span>
                        <span><span className="tx-help-title">{p.title}</span><span className="ta-muted tx-help-lead">{p.lead}</span></span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </Panel>
      ) : null}
      {keys.length ? (
        <Panel id="keys" kicker="THE KEYS" title="In the composer, on Master, in Logs and on the desk">
          <table className="ta-table">
            <thead><tr><th>Keys</th><th>What it does</th><th>Where</th></tr></thead>
            <tbody>
              {keys.map((k) => (
                <tr key={k.words}>
                  <td className="tx-help-k">{k.keys.map((x) => <kbd key={x}>{x}</kbd>)}</td>
                  <td>{k.words}</td>
                  <td><button type="button" className="ta-link" onClick={() => goTo(k.page)}>{k.where}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      ) : null}
      {kept.length ? (
        <Panel id="kept" kicker="WHERE THINGS ARE KEPT" title="What Timmy keeps, and where">
          <ul className="tx-help-kept">
            {kept.map((k) => (
              <li key={k.title}><p className="tx-help-title">{k.title}</p><p className="ta-muted">{k.words}</p><button type="button" className="ta-link" onClick={() => goTo(k.page)}>Open {PAGES.find((p) => p.id === k.page).title} →</button></li>
            ))}
          </ul>
        </Panel>
      ) : null}
    </Page>
  );
}
