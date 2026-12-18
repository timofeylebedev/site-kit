@AGENTS.md

Before `npm test`, install the peer dependencies as `.github/workflows/test.yml` does (a plain `npm install` leaves
them out, and the tests that need them fail). Run `npm test` before saying a task is done.
