# Security

## Reporting a vulnerability

Please do not open a public issue. Report it privately with GitHub's "Report a vulnerability" button on this
repository's Security tab.

## What to know when you run Timmy

- **Your keys are yours.** Timmy reads provider keys from your environment and from `providers.json` in your Timmy
  home (`~/timmy`, or the folder `TIMMY_HOME` names). Timmy writes that file readable only by you (mode 0600), outside
  this repository. Its screens show a key's fingerprint, not the key.
- **Do not paste a key into a prompt.** Timmy keeps a record of what the agent was asked (`timmy op <id>` shows it).
- **The app is local.** `timmy app` serves on `127.0.0.1` and opens with a token made when it starts.
  `timmy watch --lan` also serves the monitor on your local network over plain HTTP: use it only on a network you
  trust.
