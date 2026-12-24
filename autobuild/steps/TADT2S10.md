# TADT2S10 · Approval, failed checks

- Mark: after TADM, TADR. They must be in `origin/main`, and `main` merged into this branch, before this step starts (`needs`). Read "TADT2: names
  that differ from the specs" in `docs/DECISIONS.md` first: names below are "as merged".
- Requirements: Q41.1580, Q41.1576, Q41.1577, Q41.1574. Print them in full: `node autobuild/steps/tadt2-checks.mjs req Q41.1580 Q41.1576 Q41.1577
  Q41.1574`.

## Outcome

A missing approval of TikTok waits for staff and never looks like a lost sign-in. A campaign that is not what we think before a start is paused at
once. What TADS does with a create that came out different is proven with the real wire.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 5.16 5.18 5.23 7` (the contract file: short names, gate, rules, what the plan settled)
- Behaviours 2 and 7 in the report of TADT2S05; `packages/server/src/advertising/binding.ts` (`onError`, `ErrorVerdict`, `pauseAfterFailedCheck`),
  `packages/server/src/advertising/changes/verdict.ts` (as merged; TADSS16b: the wait, `changeNeeds`, when a need ends), TADM's task list
  (`smart_plus`) and how the end of a task is told
- `packages/server/src/advertising/platforms/tiktok/{index,steps,checks}.ts`;
  `packages/server/test/advertising/platforms/tiktok/errors/{approval,different}.json`; `packages/server/test/advertising/sim/world.ts`,
  `packages/server/test/advertising/platforms/shared/connect.ts`; the traits of `packages/server/test/advertising/platforms/tiktok/speaker-change.ts`

## Owns

- `packages/server/src/advertising/platforms/tiktok/{errors,index}.ts`
- `packages/server/src/advertising/managed/tasks.ts` (as merged: one line that ends the need when the task ends; only when it does not do it already)
- `packages/server/test/advertising/platforms/tiktok/{approval,failed-check,made-different}.test.ts`

## Do not change

- **`packages/server/src/advertising/changes/**` and every other file of TADS**: the pause after a failed check, `created_twice`, the pause of a
  create that came out different and the wait of a verdict are TADS's (contract 5.16). They are proven here. One that does not hold: `STATUS: BLOCKED`
  with the case
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the report
  says so (`Also changed:`).

## Interfaces and what is settled

- `errors.ts`, `onError(error, at)`: for code `40118` of `createCampaign`, `createAdGroup`, `tiktokAds.createAdWithCallToAction`, `setStatus`,
  `setBudget`, `setEndDay`, `setBid`: `{ kind: 'person', who: 'staff', need: 'platform_approval', then: 'wait', holds: 'account' }`; null for
  everything else, reads and `tiktokAds.createCallToAction` among them. So the change waits, the account stays `active`, only lowering changes are
  claimed there, and it is tried again when the need ends, else once in 24 hours.
- The task is TADM's `smart_plus` with our account id as subject, for connected accounts too. This step only **wakes the waiting change when that task
  ends**, through what TADS has for the end of a need. When the merged code does it already: only the test.
- For a **pause** the verdict decides one thing: it does not count toward `lost_access`. The pause is tried again every minute, alarm `pause_failed`
  after the third.
- **`index.ts` sets `pauseAfterFailedCheck: true`**, and `onError`. TADSS16b then calls `pauseCampaign` in the transaction that ends a start `failed`,
  `not_confirmed`, whatever the mirror says, and makes a structure read due. Shown here with the real wire: the campaign runs at TikTok though the
  mirror says paused; a `getObject` that answers null; a read that was lost (nothing paused: contract 5.18).
- **Proof of what else TADS built** (Q41.1574 point 5, Q41.1577 points 5 and 6), with the real wire and the speaker: a campaign that comes back
  `ENABLE` with its good answer lost; the same with an answer that differs; its pause lost twice; an ad group and an ad waiting under it meanwhile
  (reason `parent`); an ad found 20 minutes late (`created_twice`, nothing removed).

## Done when

- `cases --step TADT2S10` passes: every case of `errors/approval.json` and `errors/different.json`
- `approval.test.ts`: each of the seven operations; a read; ten pauses with 40118: the account stays `active`; the task ends: the change is sent
  within the next run; another 40118: it waits again; 24 hours without an end: one try
- `failed-check.test.ts`: the three above; the pause is one safety change, not two, when a second start fails meanwhile
- `made-different.test.ts` as above; no text of TikTok in any row, alarm or log line
- `git diff --stat -- packages/server/src/advertising/changes` is empty
- these pass: `node autobuild/steps/tadt2-checks.mjs needs tads tadh tadk tadm tadr`, `node autobuild/steps/tadt2-checks.mjs contract`, `node
  autobuild/steps/tadt2-checks.mjs types`, `node autobuild/steps/tadt2-checks.mjs tests
  packages/server/test/advertising/platforms/tiktok/approval.test.ts packages/server/test/advertising/platforms/tiktok/failed-check.test.ts
  packages/server/test/advertising/platforms/tiktok/made-different.test.ts`, `node autobuild/steps/tadt2-checks.mjs cases --step TADT2S10`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S10` exit 0; last,
  **builder only**, `node autobuild/steps/tadt2-checks.mjs save TADT2S10` ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and
  the lines `Rule 14:`, `Provides:`

## Out of scope

- The task itself and its text (TADM); unknown budgets (11a).

## Review

By an agent that did not see the work, on Opus at high effort. Is there an order of events in which a campaign spends while we think it is paused, and
no pause is on its way? Can 40118 hold back a pause or an earlier end day? A reviewer does not run the full `pnpm verify` (contract section 1).
