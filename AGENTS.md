# Working on BenchCheck

A small Forge app in plain JavaScript. Most of it was written with an AI coding assistant, and
these are the rules it works under. They apply to people too.

## Before you say it's done

Run `npm run check` (Biome, the type check and the unit tests) and `forge lint`. Then try the
change on a real site with `forge deploy`: the tests cover the verdict logic in `src/core`, not
the Jira, Confluence or Rovo calls.

## Changes

- Make the smallest change that does the job. No options, abstractions or dependencies that
  nothing uses yet.
- Touch only what the task needs, and match the code around it.
- A bug fix starts with a failing test in `src/core/report.test.js` when the bug is in the verdict.
- Remove whatever your change leaves unused.

## Code

- Plain functions and early returns. No nested ternaries.
- Comments say why, never what. If a comment restates the line under it, delete it.
- Catch an error only where there is something useful to do with it. A false "Ready to run" is
  the worst thing this app can say, so when information is missing the check warns; it never passes.
- Keep `src/core` free of Forge imports so it stays testable with plain `node --test`.

## Forge

- `manifest.yml` scopes are a promise to the people installing the app. Ask for a new one only
  when the code needs it, and say so in the change.
- Names of people are read live and never written to storage. Keep it that way; PRIVACY.md says so.
- Don't add `"type": "module"` to `package.json`. Forge's bundler then mis-imports
  `@forge/resolver` and every function fails with "out_namespaceObject is not a constructor".
