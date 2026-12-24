# TADMS19a · What the guard sees of money that lies at TikTok

- Mark: after TADS, TADK. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1240. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1240`.

## Outcome

Money that lies unused at TikTok cannot be spent a second time elsewhere, and TikTok may still use its own.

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

## Done when

- `held.test.ts`: the worked states of `money.json` through the real builder and guard; several changes at once; an extended
  campaign
- without a provider the builder's output is byte for byte as before, over TADS's expected inputs
- KAD2 passes with and without the provider; `T` and TADS's tests of `limits/` pass
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadk`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/held.test.ts packages/server/test/advertising/limits`, `node
  autobuild/steps/tadm-checks.mjs proof KAD2`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS19a`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS19a` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- The jobs that move money (TADMS19b).

## Review

By an agent that did not see the work, on Opus at high effort. Find a raise that the guard now allows and should not, and a paused
campaign that its own account's money could pay and that is refused. A reviewer does not run the full `pnpm verify` (contract
section 1).

## From steps that were built before

- TADMS20b (review): the base of a month can be too high, and the customer's month limit is then passed until the figures arrive, at most 24 hours. It was in about 280 of 40,000 histories. Causes: the last reading of the old month finds the account suspended (balance 0); money back by hand is read or settled only after the turn; money we asked back moved after its silence and is found after the turn. Store no `out_minor` from a reading of a suspended or unreadable account, and lower `base_minor` when such money back is found.
