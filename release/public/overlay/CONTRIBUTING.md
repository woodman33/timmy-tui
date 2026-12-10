# Contributing

1. Fork the repository and clone your fork.
2. `npm ci`, then `npm run build`.
3. Make your change on a branch of your fork. Add or change a test with it.
4. `npm test`, then open a pull request against `main`.

No keys and no personal details in a commit: `node dist/timmy.js privacy scan --tree . --fail-on medium` checks the
files git knows about, and the same check runs on every pull request.
