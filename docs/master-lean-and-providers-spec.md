# Spec: a leaner Master page, and a safe way to add a provider (round R25)

Status: increment 2 (the leaner Master page) is built against this spec; increment 3 (adding a provider) is specified
here and not built yet. The order is the operator's of 2026-12-10, after the first real run of the Master page on macOS
with a local Ollama model.

## Objective

A person on the Master page works in two panes: the agent's chat and the board of the run. The first real run said three
things:

1. the board is too small and opens zoomed too far out, because the page spends its height on large tiles that hold a
   word or two;
2. some controls do nothing and take room;
3. there is no visible place to sign in to a provider or to enter a key.

Success: the board is the main thing on the page, every control on it does something, and a person can add a provider
from where they work, with their own sign-in or their own key, kept on their own computer.

## Assumptions

1. "The canvas" is the Master page's board (the order speaks of nodes branching), not the Workspace page.
2. The five facts of the summary (project, model, agent, sessions, engine) stay: they are small, and the page's tests
   and a person both read them. Their tiles do not stay.
3. The board's fit rule stays as it is: every node in view, clear of the board's dock, never closer than 100 %. The first
   view gets closer because the board gets more room, not because the rule is bent.
4. A split a person has dragged is theirs: only the default changes.
5. Keys are a person's own. Nothing in the repository is a key, and no provider falls back to the maintainer's account.

## Tech stack

React 19 and plain CSS in `companion/timmy-app/` (tokens `--timmy-ui-*`, `--ta-*`; page sheets prefixed `tx-<page>-`),
tldraw 5.5.2 for the board, the browser companion's own routes for every read and write. No new dependency.

## Commands

```
npm run build:app                                   # the app's bundle
npx tsc --noEmit -p tsconfig.json                   # types
TIMMY_UI_CHROMIUM=<chromium> npx vitest run tests/timmy-app-master-lean-browser.test.ts
TIMMY_UI_CHROMIUM=<chromium> TIMMY_MASTER_SHOTS=<dir> npx vitest run tests/timmy-app-master-*.test.ts   # with pictures
node lanes/privacy/scan.mjs scan --staged --fail-on medium --quiet
```

## Project structure

```
companion/timmy-app/src/shell.jsx            the frame: Page (the summary's end group), the records dock, the footer
companion/timmy-app/src/nav.js               which pages are lean (the frame keeps its bars out of their way)
companion/timmy-app/src/pages/master.jsx     the Master page: the summary line, the split
companion/timmy-app/src/pages/master.css     its sheet
tests/timmy-app-master-lean-browser.test.ts  this spec's criteria, in a real headless Chromium against the real companion
docs/master-screen.md                        the page's own document (updated with what changed)
```

## Code style

The file's own: small functions, words said exactly ("installed is not working"), state in words and never in colour
alone, and every control a real `<button>` with a name.

```jsx
<button type="button" className="tx-master-chip" aria-expanded={open} aria-controls="tx-master-licence-words"
  onClick={() => setOpen(!open)} title={words}>tldraw: {state}</button>
```

## Testing strategy

Test first. Each criterion below is an assertion in `tests/timmy-app-master-lean-browser.test.ts`, written before the
change and seen to fail against the page as it was. Real: the companion, its routes, the bundle, tldraw, tmux. FAKE and
labelled: the model (a scripted stand-in for Ollama). The window is 1440 × 900 unless a case says otherwise. Existing
Master tests keep passing; where one asserted the old layout (the licence sentence inline in a tools row), it is changed
to assert the same promise in the new place, and the change is named in the pull request.

## Success criteria (increment 2, at 1440 × 900, a new project)

| # | Criterion | Before |
|---|-----------|--------|
| 1 | The summary is one line, at most 40 px tall, and still says PROJECT, MODEL, AGENT, SESSIONS and ENGINE, none cut | 64 px, five tiles |
| 2 | Nothing sits under the two panes: no tools row, no footer, and the records bar only while it is open | 71 + 36 + 34 px |
| 3 | The board is at least 860 px wide and 740 px tall | 777 × 595 |
| 4 | The chat takes 32 % by default; a split a person dragged is kept | 40 % |
| 5 | A new board opens at 85 % or closer, both first nodes whole and clear of the dock | 65 % |
| 6 | The tldraw licence state is on the page in the SDK's own word, not cut; pressing it says the whole sentence and whether Timmy had a key to give, never the key | a sentence wrapped over three lines |
| 7 | Records opens the request log from the summary and says how many requests were not ok; focus goes to the log and comes back | a full-width bar |
| 8 | Receipts still opens the receipts | in a tools row |
| 9 | No tool anywhere in the app says "not in this build"; the footer shows Export and Import only where they work | 3 tools, 2 buttons |
| 10 | At 1100 px wide the summary is still one line and the licence word is still whole | n/a |
| 11 | Keyboard: every control of the summary is reached with Tab and shows focus; no console error; nothing asked of another origin | n/a |

## Increment 3: adding a provider (specified, not built)

- One sheet, "Add a provider", opened from the Master summary's MODEL fact, from `/model` in the composer and from the
  Providers page.
- Each provider says how it is added: **sign in in the browser** where the provider has it (OpenRouter: PKCE, the route
  exists), **your key** otherwise (Ollama Cloud: the route exists; an OpenAI-compatible endpoint with its address, key
  and model: to be added), **nothing to add** for Ollama on this computer beyond the permission Timmy already asks for.
- A key is typed into a password field, sent once to the companion on this computer, written under that person's own
  Timmy home with owner-only permissions, and never returned: the page shows a fingerprint and where it is kept.
  Removing it is one press. The key is never in a URL, a log, a receipt or the repository.
- Tests first: the field's type, that the answer never holds the key, that the list shows a fingerprint only, that a
  removed key is gone from disk, and that the request log's lines hold no key.

## Boundaries

- Always: test first; the privacy scan before every push; state in words; the tldraw licence only through the official
  `licenseKey` prop, its value never on the page, in Git, in a log or in a receipt; tldraw's own notice never hidden.
- Ask first: a new dependency; any change to how a session, a receipt or an approval works; rewriting history.
- Never: a key or personal detail in a commit; a merge, a publish, a tag or a deployment (all on HOLD); a control that
  looks live and is not.

## Open questions

1. Should the Workspace page and the Logs page take the same lean frame? This round changes only Master.
2. Which providers after OpenRouter and Ollama Cloud: one OpenAI-compatible entry covers many; named ones can follow.
