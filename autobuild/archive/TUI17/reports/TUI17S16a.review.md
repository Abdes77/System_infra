# Review of TUI17S16a: main's new lint rule, one line of the lazily loaded data layer

Reviewer: an independent Claude session that did not see the work (docs/REQUIREMENTS.md section 12).

No changes needed.

## What was checked

- What `use()` reads is the same as before. `Object.assign` set `status`, then `value`, on the same promise in the same synchronous callback; the new code does that in the same order and only drops the unused return value.
- Load ended before the first read (a call loaded it first): the promise is already marked, nothing suspends.
- Load ended after the first read: React has set `status = 'pending'` by then. The callback of `later` was registered first, so it writes `fulfilled` and `value` before React's own callback, which then changes nothing.
- Failed load and a second load after it: the failure branch is unchanged, nothing is marked there; the next load makes a new promise in `loading`, and that one is marked.
- No suppression comment, `biome.json` not changed by the step, no other source file changed.

## Planted faults (one at a time, then taken out; `later.ts` is as committed)

| Fault | inbox and meetings (658 tests) | test/live/later.test.tsx (4 tests) |
|---|---|---|
| marking taken away | all pass, not caught | 1 fails |
| only `status` not set | all pass, not caught | 1 fails |
| `value` wrong (`{}`) | fail | 3 fail |

The test files the brief names do not notice a missing marking. The existing test `packages/runtime/test/live/later.test.tsx` ("loaded by a call first, a hook drawn after it does not suspend") does, so no test was added.

## Remarks, not serious

- The builder's report leaves typecheck, lint and check to the gate. All three pass now.
- `autobuild/state.json` is in the commit range and modified in the working tree; this is the orchestrator's file and was not touched.

## Not checked

- The full `pnpm verify` was not run (other work runs on this machine; the orchestrator runs it).
- The builder's statement that the same line was in the tree of S16's full verify was not checked.
- Browser suites (`pnpm test:e2e`, `pnpm test:a11y`) were not run.

## What I ran

- `pnpm test packages/runtime/test/inbox packages/runtime/test/meetings`: clean 29 files, 658 tests passed; again with each planted fault.
- `pnpm test packages/runtime/test/live/later`: clean 4 tests passed; again with each planted fault.
- `pnpm typecheck`: exit 0 (48 tasks, all from the turbo cache).
- `pnpm exec biome check packages/runtime`: exit 0, 208 files.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0 (lint shows 92 warnings and 45 infos, not compared with the base).
- `git diff 0b91856274021d50fb877ffc0d9c9f6c57421bba dad6927ec3023918dda5b0362810b5fd475cfa9f`, `git status`.

## What I read

- `autobuild/steps/TUI17S16a.md`, `autobuild/reports/TUI17S16a.md`, the diff.
- `packages/runtime/src/data/live/later.ts` (whole).
- `packages/runtime/test/live/later.test.tsx`, `packages/runtime/test/inbox/not-loaded.test.ts`.
- `trackUsedThenable` of the installed `react-dom` (how `use()` reads and marks a promise).
