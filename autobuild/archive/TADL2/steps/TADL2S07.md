# TADL2S07 · [after TADM, TADR] The half-done start (money)

- **[after TADM, TADR]** Starts only when TADM (with TADS, TADK and TADH) and TADR are in `origin/main` and merged in
  here. **TADL2S05 corrects the names, files and commands below against the merged code first**; read its lines in
  docs/DECISIONS.md ("TADL2: names that differ from the specs").
- Requirements, in full: `node autobuild/steps/tadl2-checks.mjs req Q41.1588 Q41.1589 Q41.1519`

## Outcome

From just before `open_group` the change counts in full whatever comes next, a lost answer included, and when it ends
without `start` the group is written as active and paused in the same transaction.

## Read

- autobuild/steps/TADL2-contract.md (all of it: gate, rules, folders, reviews)
- `advertising/changes/{effect,apply-job,claim,record}.ts`, `core/steps.ts`; the tests of TADSS15c and TADSS16
- packages/server/test/advertising/platforms/linkedin/cases/killed.json, start.json

## Owns

- `advertising/changes/{effect,apply-job}.ts`: only the lines for `linkedin`
- the additions to `packages/server/test/advertising/sim/linkedin.ts`
- packages/server/test/advertising/platforms/linkedin/half-start.test.ts, exception.test.ts

## Do not change

- `claim.ts`, `record.ts`, `read-back.ts`, `structure.ts`, `core/steps.ts`: what is wrong there is `BLOCKED`
- what contract section 3 lists; under autobuild/ only your report and FINDINGS.md

## Interfaces and what is settled

- **First look what TADS built** (report of S05). What is there gets our cases and no second line.
- **`partial` is set true in `apply-job.ts`, in a transaction of its own that commits before `open_group` is sent.** A
  change that then ends `failed`, `refused` or `cancelled` is settled by `settlePartial`: the group's mirror row becomes
  `active`, so that its item counts in full, and a safety change that pauses the group is written, all in that
  transaction, through `commitChange` with one audit row. **An `open_group` that was sent but not recorded counts as
  done** (`partial` true without its entry in `done`). `read-back.ts` stays unedited.
- **The simulated LinkedIn** (moved here from S08) gets: `linkedin: { word, startAt, endAt }` on `getObject`, drafts,
  400 for an active one under a draft group, `COMPLETED`, a start day that has passed.
- **The exception is TADS's.** Here every line of it is broken alone against TADS's code (`cases/start.json`):
  `assertOrder` throws before anything is sent; the same step at each other platform throws.
- Until S11 exists the tests drive the core with a small `nextStep` of their own that gives `state_group`, `under`,
  `state_run`, `open_group`, `start`.
- Broken forms, each found by a test: `partial` not set, or set only after the answer; the pause in a second
  transaction; the row left `paused`.

## Done when

- `casesFor('TADL2S07')` pass: the answer of `open_group` lost and the change then ended, `billing`, `invalid`, a lower
  limit, a stop, `again`, and `paced` after each of the five steps
- a process ended before the request, after it, and between answer and record: money counted, one pause
- a case at Google and one at Meta behaves as before
- `pnpm test packages/server/test/advertising` passes; KAD2 and KAD3 pass in full
- the gate's `scope`, `report` (`Rule 14:`, `Provides:`, `Already there:`) and the three `--only` phases pass; last,
  builder only, the full `pnpm verify` ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`

## Out of scope

- The binding's own `nextStep` (S11).

## Review

By an agent that did not see the work, Opus, high. Write three histories in which money runs without being counted. Read
the transaction boundaries line by line.
