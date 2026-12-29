STATUS: DONE

## Done when

- `pnpm test packages/server/test/share/expire.test.ts`: passes, `Tests 17 passed (17)`. `describe('screens.share.expire')` has 13 tests (at least 11 asked); 4 more run beside `shareSendRun`.
  - Covered: each rule on both sides of its moment to the second; a link after 31 days opens and lists no address; the openings go with their share; the lookups in the message log (a sent status, another one, no row); a lease that runs, one that ended less than an hour ago, one an hour ago; 1,001 rows in two slices; another tenant's due rows stay; the feature off, through the queue; a second run changes nothing; no address, title or note in any audit row or event of the tenant.
  - Two guards were taken out once each to see the tests fail, then put back: the rule repeated under the row lock (2 tests failed) and the key lock of `noteOpen` (1 test failed).
- `pnpm test packages/server/test/share packages/server/test/isolation/jobs.test.ts`: `Test Files 11 passed (11)`, `Tests 289 passed (289)`.
- `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (2828 cases, 0 failed; ... tenant jobs covered 55 of 55)`; it was 54 of 54 before this step.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm verify`, the full run after the last change of code and tests:

Verify: exit 0 in 2034 s

This was the second full run. The first, on the same code, ended with exit 1 after 2229 s: one test of 72,820 failed, `packages/blocks/test/chat/markup.test.ts`, "whole links in one run", which measures time (8.48 ms against a bound of 8.28 ms). This step touches nothing that test uses. Alone it then passed five times out of five. Nothing was changed for it, neither the test nor its bound, so it can fail again on a busy machine.

## What was built

- `packages/server/src/jobs/screens-share-expire.ts`: `SCREENS_SHARE_EXPIRE_JOB`, `sharesExpireRun`, `registerScreensShareExpireJob`; its line in `jobs/index.ts`.
- `packages/server/src/share/store.ts`: `expireShares` with the statements of the three rules. The code of `endShare` that settles the recipients, writes the end and tells the owner is now shared by both (`endedRecipients`, `writeEnd`, `sentCounts`); what `endShare` does is unchanged.
- `packages/server/test/share/expire.test.ts`, `packages/server/test/isolation-jobs/screens-shared.ts`.

## Deviations:

- One run closes at most 100 shares by rule 3, within the 1,000 of the slice, and 100 also return `again`. Each takes several statements; 1,000 in one transaction could outlast the 20 seconds of a run on every attempt.
- The sender is told of a closed share only when a mail did not go out, as at every other end (TAS5S07r). The brief says "the sender gets"; with every mail out there is nothing to say.
- Rule 2 leaves a share still `queued` to rule 3. One older than 30 days is closed and emptied in one change and counts for both. While a lease ended less than an hour ago its addresses stay until the next run.
- Shares past their end belong to rule 1 alone, also when they were never sent: nobody is told.
- The helper the brief places in `send.ts` is `confirmedState` in `store.ts`, where TAS5S07r put it; `send.ts` is unchanged.
- `noteOpen` now takes a key lock on its share. Without it an opening written while the job removes the share stayed for ever, as there is no foreign key between the tables.

## Known limit

- The note of a link nobody was mailed is not cleared after 30 days: rule 2 asks for addresses. It goes with the link, after 90 days at the latest. If such notes should go after 30 days too, that is a change of the rule in the brief.

Each choice has its line in `docs/DECISIONS.md`.

## Skipped:

- None.

Rule 14: nothing generic was written, so no search was made; no package and no copied file was added.

Reuse: `confirmedState`, `settled`, `changeOrAnswer` and the end of `endShare`; `notify`; `ctx.commit`; `defineJob` and `defineSchedule`; the pattern of `print-outputs-cleanup.ts` and `ai-conversations-expire.ts`; in the tests `send-support.ts` and `support.ts` of the share suites.

UI deferred: none. A person sees only the notification `screens.share.not_sent`, whose text is in the catalog.

No frozen file, migration or dependency was changed. `autobuild/kpi.json` holds the new K1 reading.
