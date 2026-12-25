# TADMS19a · What the guard sees of money that lies at TikTok

- Mark: after TADS, TADK. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1240. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1240`.

## Outcome

Money that lies unused at TikTok cannot be spent a second time elsewhere, and TikTok may still use its own. The prepaid
balance of a managed TikTok account is its hard limit, and an account whose balance is not known starts nothing.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4
  7.deposit-amount 8`
- with `req`: Q41.1240, "The other platforms must see the money too"
- `packages/server/src/advertising/limits/guard-input.ts` and every caller of it (`grep -rn buildGuardInput
  packages/server/src/advertising`)
- `packages/server/src/advertising/managed/{deposit-amount,deposit-facts,deposit-store}.ts`
- docs/HOWTO.md: "Read a failing KAD2 history" (TADS)

## Owns

- `packages/server/src/advertising/limits/guard-input.ts` (one port, `registerHeldFunds`),
  `packages/server/test/advertising/limits/guard-input.test.ts` (added cases)
- `packages/server/src/advertising/managed/balance-port.ts`, `packages/server/test/advertising/managed/balance-port.test.ts`
- `packages/server/src/advertising/managed/held.ts`, `packages/server/test/advertising/managed/held.test.ts`
- `packages/server/src/jobs/index.ts`, `packages/server-admin/src/jobs/index.ts` (one line each)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- The port and the three rules of Q41.1240 word for word: judging a change, `fundedUntil`, `watchSpend`. The builder computes `held`
  itself from its own figures with `heldMinor`.
- The provider is registered at the start of the client app, the worker and the staff app; without one nothing changes.
- One place in the builder, no other line of it changes.
- **The prepaid balance as the hard limit** (asked by TADS on 25 December 2026, its step 07d; the merged code wins over the name):
  this track fills `registerBalance(platform, read)` for `tiktok`, in the same processes. `read` answers from the account's own
  stored reading (`ads_balances`); it sends nothing. It answers "not known" and never a number, 0 or the last good value, when:
  there is no reading; the reading is older than the port or the spec allows; it was asked for before the last deposit or money
  back ended; the account is unreadable or suspended; the account is in a payment portfolio (NOTES of part 41, TADT point 3);
  the currency is not the account's; the account is not a managed one of this tenant. A tax TikTok takes lowers the balance, so
  the limit falls with it and is never put back by our own count. While it is not known, TADS's claim starts and raises nothing
  (`limit_unknown`) and lets every pause and every lowering through.
- **The port's form** (TADS, 25 December 2026, its steps 07d and 15c; planned, the merged code wins): `registerBalance(platform, {
  read, refresh })`. `read(db, accountId)` answers `{ leftMinor, askedAt }` or null for "not known". TADS takes a balance up to 60
  minutes after `askedAt`; an older one or null **holds** the change and never refuses it for the day. `refresh(tx, accountId)` is
  ours: it makes our job `advertising.deposits` due and sends nothing; TADS calls it any number of times, in the transaction
  that holds a change, never for a pause or a lowered cap.

## Done when

- `held.test.ts`: the worked states of `money.json` through the real builder and guard; several changes at once; an extended
  campaign
- without a provider the builder's output is byte for byte as before, over TADS's expected inputs
- `balance-port.test.ts`, through TADS's real claim: `the balance cannot be read: nothing starts` (one case for each reason above:
  a start and a raise are refused with `limit_unknown`, a pause and a lowered cap go out); a known balance of 0 starts nothing; a
  fresh reading opens it again on the same day; another tenant's account id gives nothing; no other platform is registered
- a planted fault (the last good value instead of "not known") turns a test red
- `an old balance holds a change and does not refuse it`: 59 and 61 minutes; `refresh` called twice in one transaction and in two at
  once makes one due row; nothing is sent inside the transaction; a rollback leaves no due row
- KAD2 passes with and without the provider; `T` and TADS's tests of `limits/` pass
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadk`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/held.test.ts packages/server/test/advertising/managed/balance-port.test.ts packages/server/test/advertising/limits`, `node
  autobuild/steps/tadm-checks.mjs proof KAD2`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS19a`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS19a` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- The jobs that move money (TADMS19b).

## Review

By an agent that did not see the work, on Fable at high effort (contract section 1). Find a raise that the guard now allows and should not, and a paused
campaign that its own account's money could pay and that is refused. A reviewer does not run the full `pnpm verify` (contract
section 1).

## From steps that were built before

- TADMS20b (review): the base of a month can be too high, and the customer's month limit is then passed until the figures arrive, at most 24 hours. It was in about 280 of 40,000 histories. Causes: the last reading of the old month finds the account suspended (balance 0); money back by hand is read or settled only after the turn; money we asked back moved after its silence and is found after the turn. Store no `out_minor` from a reading of a suspended or unreadable account, and lower `base_minor` when such money back is found.
