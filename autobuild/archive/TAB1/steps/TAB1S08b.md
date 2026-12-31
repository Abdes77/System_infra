# TAB1S08b · The check that no page asks the engine

## Outcome

`pnpm check` fails when a file that is not on a short list imports the test engine. So a page of the app can never start to wait for it unnoticed, and a later track has to write down why a file needs it.

## Read

- autobuild/steps/TAB1-common.md
- docs/HOWTO.md: "Add a check"
- tools/checks/notify-only.mjs and tools/checks/auth-imports.mjs (the example to follow: allowed places, tests exempt, the pattern of an import), tools/checks/fixtures/notify-only (its fixtures), tools/checks/lib.mjs, tools/checks/index.json
- packages/server/package.json (`exports`); `git grep -nE "server/experiments|src/experiments|\.\./experiments|\./experiments/" -- packages apps` (who imports it today)

## Owns

- tools/checks/experiments-imports.mjs, tools/checks/fixtures/experiments-imports/**, one entry `"experiments-imports"` in tools/checks/index.json (before `selftest`)

## Interfaces

- It scans apps/** and packages/** without tests (`isTestPath` of lib.mjs) for an import, static, dynamic, `require` or `export … from`, of `@erp/server/experiments` (and any subpath) or of a relative path that resolves into `packages/server/src/experiments/`, and names each file and line that is not on the list. Resolve the relative path from the file's own folder; a path that merely contains the word is no import of the engine.
- The list, patterns with one reason each: `packages/server/src/experiments/`, `packages/server/src/jobs/index.ts`, `packages/server-admin/src/experiments/`, `packages/server-admin/src/procedures/experiments.ts` (made by TAB1S09; a listed file that does not exist is no error). A comment above it says: track TAB5 adds the files of signup and billing; **a procedure of a page is never added**.
- Fixtures, each a folder with `expect.txt`: a page procedure that imports the engine by its package name; one by a relative path; one through `export … from`; one by `import()`. Each fixture also holds a listed file and a test that import it, which the report must not name.

## Done when

- `node tools/checks/experiments-imports.mjs` and `pnpm check:selftest` exit 0; the report says how long `pnpm check:selftest` took now (`Selftest: <n> s`; TAB1S10 needs it)
- a file planted by hand in packages/server/src/procedures is found and removed again (say so in the report)
- the three phases and one full `pnpm verify` exit 0; the report has `Verify: exit 0 in <n> s`, `Selftest:`, `Rule 14:`, `Settled details:`, `For later steps:`

## For the reviewer

Try to import the engine unseen: a template literal, a line break inside the statement, `../../server/src/experiments`, a re-export through a listed file's neighbour, a type-only import (it counts too).

## Out of scope

- Any product code; the rule for `units.ts` (TAB1S07).
