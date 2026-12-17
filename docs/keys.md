# Keys

The keys Timmy can use are entered in two places that write the same store. Neither one ever shows a key again: what is
shown is the key's name, its variable and a fingerprint (twelve hex of a SHA-256).

| Name | Variable | What uses it |
|---|---|---|
| `openrouter` | `OPENROUTER_API_KEY` | The chat's OpenRouter route; harness terminals on `openrouter:<model>` |
| `ollama-cloud` | `OLLAMA_API_KEY` | The chat's Ollama Cloud route |
| `huggingface` | `HF_TOKEN` | Harness terminals on `huggingface:<model>` |
| `orcarouter` | `ORCAROUTER_API_KEY` | Harness terminals on `orcarouter:<model>` |
| `anonrouter` | `ANONROUTER_API_KEY` | Harness terminals on `anonrouter:<model>` |
| `venice` | `VENICE_API_KEY` | Harness terminals on `venice:<model>` |
| `cloudflare` | `CLOUDFLARE_API_TOKEN` | Harness terminals on `cloudflare:<model>` (Workers AI); needs the account id too |
| `cloudflare-account` | `CLOUDFLARE_ACCOUNT_ID` | Part of the Workers AI address. An id, not a secret |
| `roboflow` | `ROBOFLOW_API_KEY` | VoxVision and the vision tools |
| `tldraw` | `TLDRAW_LICENSE_KEY` | The boards. Without it tldraw shows its own notice on them |

## In the app

`timmy app`, then **Models & accounts** on the rail.

- **OpenRouter** and **Ollama cloud** each have a card. *Paste a key* opens a field; the key is saved, then checked against
  the provider's key endpoint (no model is called, nothing is charged). The card's state word and line say how it went:
  `checked`, or `refused` with the field open again. OpenRouter can also be signed in to from its card.
- **Other keys Timmy can use** lists the rest. Each is saved, not checked: nothing is sent anywhere to check one.
- **Forget** removes a saved key.

## In the terminal

```
timmy keys                         every key by name: its variable, whether it is set and where
timmy keys set <name>              paste one at a hidden prompt, or pipe it in:  timmy keys set tldraw < licence.txt
timmy keys import <file> [NAME…]   bring keys in from a NAME=value file: the variables above, or only those named
timmy keys forget <name>           remove a saved one
timmy keys check <name>            ask the provider whether it takes the key (openrouter, ollama-cloud)
```

A key is never taken as an argument: an argument stays in the shell's history and shows in the process list.
`import` reads `NAME=value` lines (an optional `export`, quotes, `#` comments), takes only the variables in the table, and
prints names only.

## Where they are kept, and what wins

Keys are kept in `providers.json` in the Timmy home (`TIMMY_HOME`, by default `~/timmy`), readable by its owner only
(mode 0600).

- A variable the environment sets is used before a saved key, and is never changed by Timmy. The app and `timmy keys` say
  which one is in use.
- `timmy app` reads the saved keys when it starts and when one is saved or forgotten on the page, so the page and the
  boards have them without an export line in a shell profile.
- A session (a terminal opened from the Master page, or `timmy session …`) looks its route's key up in the environment,
  then in the saved keys, and hands the program that one key as `OPENAI_API_KEY` with the route's address. The saved keys of
  other providers and the licence are not given to the program. What your own shell exports is given to it, as before.
- The keys Timmy's own code reads (Hugging Face, Cloudflare, Roboflow, the tldraw licence) are put into the environment of
  the `timmy app` process itself. Other programs that process starts, apart from sessions, can read them there, as they
  could read a variable your shell exports. OrcaRouter, AnonRouter and Venice keys are a route's key only and are never put
  there.
- With accounts configured, a signed-in person's own saved licence is the one their page gets; without one, the
  companion's.

## The routes on this computer

On this computer's own app (no account system configured), every route that reads or writes a key needs the launch token
the page was opened with, like the rest of the app's routes. A request from another site is refused.
