# TADMS13b · Which accounts to open: the rules

- Mark: free. It needs nothing that TADS, TADK, TADH, TADT or TADY bring, and leaves `main` of 22 December 2026 green on its own
  (contract section 2).
- Requirements: Q41.1217. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1217`.
- Beside: TADMS11a

## Outcome

From what is known about a tenant it is decided, always the same way, which platforms count as ready, in preparation or impossible,
and which accounts are opened, never more than there are places.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 7.rules
  7.choose-rules 8`
- with `req`: Q41.1217, points 2, 4 and 5
- `packages/server/test/advertising/managed/expected/{choice.json,read.ts}` (TADMS02b)
- `packages/server/src/advertising/managed/rules.ts` (TADMS06a)

## Owns

- `packages/server/src/advertising/managed/choose-rules.ts`
- `packages/server/test/advertising/managed/choose-rules.test.ts`

## Do not change

- `packages/server/test/advertising/managed/expected`: protected in this step. When it is wrong, report `STATUS: BLOCKED` with what
  is wrong.
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- Pure: no database, no clock, no name of another track. Input and output are the types of contract section 7 (`choose-rules.ts`),
  the same that `choice.json` uses.
- `platformStates(input)` → the entries of point 2 (`ready`, `preparing`, `not_possible`; the rest left out), with who is passed
  over and since when: 24 hours for `slot`, `quota`, `manager`, `by_hand` or `waitsFor` `staff`, 7 days for `waitsFor` `tenant`,
  from `waitingSince`; when every platform that can be opened is passed over, none counts as passed over.
- **To settle here: Google and Microsoft are the only platforms that can be opened, and both are passed over** (TADMS02b, open point
  3). Q41.1217 says "none counts as passed over" (then the first, Google alone) and "when both are passed over, both". The default,
  unless the spec's words speak against it: whether a platform waited too long is judged from `waitingSince` **before** that
  correction. So `states` show neither as passed over, `passedOverAt` is null for both, and `open` is both, Google first. With one
  place that opens no two accounts: the first that becomes `ready` is made, the other ends before its claim. The other answer would
  let a tenant that pays wait for Google alone. The case goes into `choose-rules.test.ts` (`expected` is protected), the choice into
  `docs/DECISIONS.md`.
- `accountsToOpen(input)` by points 4 and 5. `mayStillSend(input, platform)` is the test the claim makes again under its locks: a
  request that nobody asked for with `wantAccount` goes only while `filled` < `places`.
- Whether a platform **can** be opened, and everything that reads a row or asks the kernel, is TADMS13c.

## Done when

- `choose-rules.test.ts`: all twelve tenants of `choice.json`, with and without a provider, unchanged
- both passed over and nothing else open: both in `open`, the same answer an hour and a month later, one account at the end
- property: a second call with the answer carried out opens nothing new and leaves nothing (no loop); an account that is `made` or
  `open` is never in `leave`
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs free`, `node autobuild/steps/tadm-checks.mjs
  contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/choose-rules.test.ts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS13b`
  exit 0; the report has the lines `Rule 14:`, `Provides:`. **In a worktree (contract section 3) you do not run `save`**: the
  orchestrator runs `node autobuild/steps/tadm-checks.mjs save TADMS13b --report` when your work is joined. Only when you are told
  to work on in the main checkout do you run `node autobuild/steps/tadm-checks.mjs save TADMS13b` yourself, last, and copy its line
  `Verify: exit 0 in <s> s`

## Out of scope

- `canOpen`, `accountStates(db)`, `registerWantedPlatforms`, `wantAccount` (TADMS13c).

## Review

By an agent that did not see the work, on Opus at high effort. Find a tenant for which a request ends and begins without end, one
that gets a second account months later, and one that pays and waits unseen. A reviewer does not run the full `pnpm verify`
(contract section 1).
