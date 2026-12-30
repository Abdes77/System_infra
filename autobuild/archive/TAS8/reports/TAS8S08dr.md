STATUS: DONE

# TAS8S08dr: who reacts to a saved record: registry, registrations, the closed check

Verify: exit 0 in 1884 s
Selftest: 44.8 s

The full verify passed on its **third** run. The first two exited 1; see "The three full runs".

## Done when

- `pnpm test packages/server/test/assistant packages/server/test/workflows/triggers.test.ts packages/server/test/schedule`:
  `Test Files 25 passed (25)`, `Tests 621 passed (621)`.
- `node tools/checks/assistant-actions.mjs`: `assistant-actions ok: 225 procedures have a row, 5 files say
  whether they react to a save`; no unresolved topic. The section "Tell the assistant that something
  reacts to a save" is in `docs/HOWTO.md`.
- `pnpm check:selftest` on its own: `selftest ok: 206 fixtures of 38 checks`, 44.8 s (at most 55 allowed).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (35.5 s, 5.5 s, 92.8 s).
- Full `pnpm verify`, log `.tmp/verify-TAS8S08dr.log`: `verify: ok in 1883.0 s`, 1593 files and 62807 tests
  passed, 26 files and 48 tests skipped.

After the first four items only one blank line was added to `assistant/index.ts`; the full verify ran on the final code.

## The three full runs

No file of the repository changed between them.

| Run | Result | What failed | Log |
| --- | --- | --- | --- |
| 1 | exit 1, 1750 s | `tools/kpi/test/kpi.test.ts`, `runSuite`: "Hook timed out in 10000ms" | `.tmp/verify-TAS8S08dr.first.log` |
| 2 | exit 1, 1678 s | the same hook, nothing else | `.tmp/verify-TAS8S08dr.second.log` |
| 3 | exit 0, 1884 s | none | `.tmp/verify-TAS8S08dr.log` |

- That hook starts a whole nested Vitest run. The file passed each of the three times I ran it alone
  (10 to 15 s for the file). The same hook failed in the full runs of TAS8S02, TAS8S08a and TAS8S07br.review.
- Before run 3 I cleaned the local test database as `docs/HOWTO.md` describes
  (`prune-test-tenants.mjs --all`, then `vacuumdb --full`; `erp_test` went from 492 MB to 138 MB), as
  TAS8S08a did. One pass does not prove that the size was the cause: **the hook can time out again**.
  I changed neither the test nor its limit; it belongs to another step.

## What was built

- `packages/server/src/assistant/reactions.ts`: `registerRecordReaction`, `reactsTo`, `reactionNames`, and
  `reactionRegistry()`, a registry of its own that the tests use, so they add nothing to the server's.
- One registration in each of the five files of the table; `assistant/index.ts` imports them all and
  exports `reactsTo` and `SaveEvent`.
- `tools/checks/assistant-actions.mjs`: rules 8 to 10 of its head. It reads the syntax tree with swc, as
  `literal-text` does.
- The fixture `reactions/`. Its contract re-exports the file of `rows/`, and its rows are all good, so
  the report holds findings about reactions only. Three files of it must stay silent.
- `packages/server/test/assistant/reactions.test.ts`: 17 tests, the two named cases included, and the
  names in a fresh process that loads only `assistant/index.ts`.

Reused: `recordTriggersOf`, `readScheduleBinding`, `scheduleTypeIdsOf`, `readBinding`, `typeIdsOf`,
`sourceFiles`, `finish`, `@swc/core`. Nothing generic was needed, so no search for outside code (rule 14).

## Deviations

- `schedule` and `inbox` read the binding **as stored**, also while it is stale. The brief says "bound to".
  The sweeps stand still with a stale binding, but act on what was saved once it is bound again.
- The check is stricter than the brief. It also takes the texts `record.*`, `record.%` and the bare `record.`; it
  refuses `onEvent` renamed or handed on, `processOutbox` outside `cron.ts`, and a registration inside a
  function, which would not run in a web process. These rules look at the file whatever `--only-groups` says.
- A file that registers may have an unresolved topic, as the brief's error text says ("or register").

## Limits to know

- **A waiting workflow run is not counted.** A run started by "created" that waits and then checks the
  record again can go another way after an unasked update. The brief asks for the triggers only, so I
  left it; it is a line in `docs/DECISIONS.md`.
- `workflows` uses the features of the request, which can be up to 30 s old: just after
  `workflows.core` is switched on it may still answer no.
- Other scheduled jobs: I went through every `defineSchedule` and found none that polls saved records and
  acts for people, so none was added. I read the heads of these files, not every line.

Skipped: none.
