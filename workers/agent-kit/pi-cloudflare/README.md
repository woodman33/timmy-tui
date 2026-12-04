# Pi Durable on local Cloudflare workerd

The agent kit runs Cloudflare's `PiHarness` with its SQLite Durable Object and a scripted Pi model. Each job has one tool, `read_case_catalog`, which reads the supplied case from the object's storage. The worker can answer without an account or a provider credential. The adapter installs no public route and denies outbound fetches.

Use Node 24 and run `npm ci` and `npm test` from this directory. The test starts workerd, observes the tool response in Pi's transcript, shuts workerd down and opens a fresh runtime against the same persisted state. It also checks exclusive ownership of the run directory.

The host calls `runPi({case, model: 'fixture', catalog}, {signal, stateDir, onRunId})`. The callback exposes the run ID once the local object is available. After the first runtime releases it, `readPi(runId, {stateDir})` waits for that same operation using its persisted transcript. Keep the returned UUID and the state directory together. The default uses the current project's private `.timmy/private/agent-kit/pi-cloudflare` directory. The object receives only the catalog supplied for the chosen case. A production deployment and a live model would require separate configuration and qualification.

The package lock pairs Cloudflare Agents 0.34.1 with Pi Durable, Pi AI, Pi Schema and Chord 1.6.1. The separate Timmy local Pi worker retains its own versions and storage. [Cloudflare Pi harness documentation](https://developers.cloudflare.com/agents/harnesses/pi/)
