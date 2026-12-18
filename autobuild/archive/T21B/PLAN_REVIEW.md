# Plan review notes, track T21B

Written by the track session (17 December 2026, chain B) after one review round.

## Critics

Three read-only critics ran in parallel, all on Opus at high (no Fable, owner 9 December 2026):
completeness and architecture (owed to Fable, line in `autobuild/FABLE_OWED.md`), step design,
model/effort/cost. They returned 4 MUST and about 30 SHOULD findings; one round was enough.

## Warnings of `node autobuild/ab.mjs validate`

- "the last step should be kind accept": the documents step T21BS07 comes after the acceptance
  step T21BS06 on purpose (the spec's order): the documents report the recorded readings, and
  T21BS07 changes no code, so nothing it does can change a reading.

## Round 1: applied

- Plan: `models` without fable (the retry ladder stops at opus/high); `verify_timeout_s` 1000 (the
  owner's cap, never raised); check timeouts lowered to the recorded times with headroom.
- S01: `offline.use` excluded from the test plans (`packages/server/src/testing.ts`,
  `packages/server/test/billing/support.ts`) so the new key starts off; builder sonnet/high; protect
  list covers every applied migration.
- S02/S03 (MUST): the billing-stage matrix test's list of reads gains the four read procedures.
- S02: the working-set filter check is a new `filterIssue` (`packages/records/src/store/filter-check.ts`)
  that resolves fields the way `records.list` does; `compileCondition` is not touched. A filter
  naming a field hidden by a role that may read the type is refused. Support sessions are refused
  on the three settings writes. The members tests join the step's checks.
- S03: B's device id joins `ownIds`; `forbiddenDataSchema` named; `pnpm check:contract`; device
  lists put active devices first; `offline.deviceRevoke` is lock-exempt; a short run of existing
  browser specs; the ARCHITECTURE rows given word for word.
- S04: builder sonnet/high; `faults.ts` import; two more cases (active device stays listed past
  510 revoked rows; support session refused on settings writes); K2 dropped from S04/S05.
- S05: open items for T21C recorded (device rows outlive member removal; feature off revokes
  nothing).
- S06: cheap greps first, `skip_verify` (accept:run runs verify), block at once on a retry of a
  gate failure it cannot repair, the five owed Fable looks named under "Not verified".
- S07: FORBIDDEN `data.reason` documented; RUNBOOK lines on what revocation and the switch do;
  report rows of changed readings may be updated in place; DECISIONS lines for each deviation.
- SPEC.md: the attack-case path is `packages/server/test/isolation/offline.test.ts`.

## Round 1: not applied

- Merging S04 and S05 into one step: kept apart as the spec outlines (tests to a full list first,
  then an independent read against design 4.2/5.4); S04's builder moved to sonnet instead.
- Splitting S02's reuse refactors into a step of their own: the refactor that touched permission
  code (`compileCondition`) was dropped; the two that remain are small and named in the reviewer
  focus of S02.
