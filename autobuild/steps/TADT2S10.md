# TADT2S10 · Approval, failed checks

- Mark: after TADM, TADR. They must be in `origin/main`, and `main` merged into this branch, before this step starts (`needs`). Read "TADT2: names
  that differ from the specs" in `docs/DECISIONS.md` first: names below are "as merged".
- Requirements: Q41.1580, Q41.1576, Q41.1577, Q41.1574, Q41.1519. Print them in full: `node autobuild/steps/tadt2-checks.mjs req Q41.1580 Q41.1576
  Q41.1577 Q41.1574 Q41.1519`.

## Outcome

A missing approval of TikTok waits for staff and never looks like a lost sign-in. A campaign that is not what we think before a start is paused at
once. What TADS does with a create that came out different is proven with the real wire.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 5.16 5.18 7` (the contract file: short names, gate, rules, what the plan settled)
- Behaviours 4 and 5 in the report of TADT2S05; `packages/server/src/advertising/core/outcome.ts` (where `onError` is asked),
  `packages/server/src/advertising/changes/{record,read-back,claim}.ts`, TADM's task list (`smart_plus`, as merged) and how its end is announced
- `packages/server/src/advertising/platforms/tiktok/{index,steps,checks}.ts`;
  `packages/server/test/advertising/platforms/tiktok/errors/{approval,different}.json`; `packages/server/test/advertising/sim/world.ts`,
  `packages/server/test/advertising/platforms/shared/connect.ts`

## Owns

- `packages/server/src/advertising/platforms/tiktok/{errors,index}.ts`
- `packages/server/src/advertising/changes/record.ts` (the pause after a failed check, TikTok only; **may fall away**)
- the one place that wakes a waiting change when a task ends (name it in the report; `packages/server/src/advertising/managed/tasks.ts` or
  `packages/server/src/advertising/changes/claim.ts`, as merged)
- `packages/server/test/advertising/platforms/tiktok/{approval,failed-check,made-different}.test.ts`

## Do not change

- What TADS built for every platform: `created_twice`, the pause of a create that came out different, the mirror from `keep().object` (contract 5.16).
  These are proven here and not built
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the report
  says so (`Also changed:`).

## Interfaces and what is settled

- `errors.ts`, `onError(error, at)`: for code `40118` of `createCampaign`, `createAdGroup`, `tiktokAds.createAdWithCallToAction`, `setStatus`,
  `setBudget`, `setEndDay`, `setBid`: `{ kind: 'person', who: 'staff', need: 'platform_approval', then: 'wait', holds: 'account' }`; null for
  everything else, reads among them. So the change waits, the account stays `active`, only lowering changes are claimed there, and it is tried again
  when the task ends, else once in 24 hours.
- The task is TADM's `smart_plus` with our account id as subject, for connected accounts too. This step only **wakes the waiting change when that task
  ends**: one line where TADM ends a task or where TADS looks for due changes, whichever the merged code makes the smaller edit. When the merged code
  does it already: only the test.
- For a **pause** the verdict decides one thing: it does not count toward `lost_access`. The pause is tried again every minute, alarm `pause_failed`
  after the third.
- **The pause after a failed check** (Q41.1576 point 3). First look: if the merged `changes/record.ts` does it (for TikTok or for every platform),
  build nothing, write "fell away" in the report and keep the cases. Else: when a change of kind `set_status` `active` at **TikTok** ends `failed`,
  `not_confirmed`, because the `expect` of `check_campaign` or `check_ad_group:…` said no, then **in the same transaction** the campaign gets a safety
  change `paused`, whatever the mirror says, and a structure read is made due. Not for a read that was lost, `rate` or `transient` (contract 5.18).
  Not twice while such a pause is waiting. Other platforms: exactly as before.
- **Proof of what TADS built** (Q41.1574 point 5, Q41.1577 points 5 and 6), with the real wire and the speaker: a campaign that comes back `ENABLE`
  with its good answer lost; the same with an answer that differs; its pause lost twice; an ad group and an ad waiting under it meanwhile (reason
  `parent`); an ad found 20 minutes late (`created_twice`, nothing removed). A gap: `STATUS: BLOCKED` with the exact need, or, where one line closes
  it, that line under `Also changed:`.

## Done when

- `cases --step TADT2S10` passes: every case of `errors/approval.json` and `errors/different.json`
- `approval.test.ts`: each of the seven operations; a read; ten pauses with 40118: the account stays `active`; the task ends: the change is sent
  within the next run; another 40118: it waits again; 24 hours without an end: one try
- `failed-check.test.ts`: the campaign runs at TikTok though the mirror says paused: it is paused by the next claim, once; crash between the end and
  the pause is impossible (one transaction, a fault seam proves it); another platform as before
- `made-different.test.ts` as above; no text of TikTok in any row, alarm or log line
- KAD2 and KAD3 pass (`C proof KAD2`, `C proof KAD3`)
- these pass: `node autobuild/steps/tadt2-checks.mjs needs tads tadh tadk tadm tadr`, `node autobuild/steps/tadt2-checks.mjs contract`, `node
  autobuild/steps/tadt2-checks.mjs types`, `node autobuild/steps/tadt2-checks.mjs tests
  packages/server/test/advertising/platforms/tiktok/approval.test.ts packages/server/test/advertising/platforms/tiktok/failed-check.test.ts
  packages/server/test/advertising/platforms/tiktok/made-different.test.ts packages/server/test/advertising/changes`, `node
  autobuild/steps/tadt2-checks.mjs cases --step TADT2S10`, `node autobuild/steps/tadt2-checks.mjs proof KAD2`, `node autobuild/steps/tadt2-checks.mjs
  proof KAD3`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S10` exit 0; last,
  **builder only**, `node autobuild/steps/tadt2-checks.mjs save TADT2S10` ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and
  the lines `Rule 14:`, `Provides:`, `Failed check:`

## Out of scope

- The task itself and its text (TADM); unknown budgets (11).

## Review

By an agent that did not see the work, on Opus at high effort. Is there an order of events in which a campaign spends while we think it is paused, and
no pause is on its way? Can 40118 hold back a pause or an earlier end day? A reviewer does not run the full `pnpm verify` (contract section 1).
