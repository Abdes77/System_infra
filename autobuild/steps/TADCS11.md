# TADCS11 · Good before won, and what bidding may believe

- Mark: **after TADI** (with TADS, TADK, TADH) in `main`, merged here. **Written before that merge**: first run `node
  autobuild/steps/tadc-checks.mjs names`: it prints what TADCS01 found to differ; the merged code wins over this brief. A
  behaviour that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in.
- Requirements: Q41.1709, Q41.1715. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1709 Q41.1715`

## Outcome

For every sale the platform hears "good" before "won", at one place; and an account is offered for bidding on results only when
it really has them.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 3 4.7 4.8 4.16 4.23 4.26 4.32 4.38` (of
  `autobuild/steps/TADC-common.md`; "section" and "default" below mean its sections and the points of its section 4)
- with `req`: Q41.1709, Q41.1715 (from "What TADA may bid on")
- `packages/server/src/advertising/results/{scan,rules,targets,targets-rules,bidding-rules}.ts`
- `packages/server/src/advertising/core/assets.ts` (`noteConversion`)
- autobuild/specs/TADA/SPEC.md Q41.1417 and autobuild/specs/TADP/SPEC.md Q41.1315 (the two readers of the row)

## Owns

- `packages/server/src/advertising/results/order.ts`
- `packages/server/src/advertising/results/bidding.ts`
- `packages/server/src/advertising/results/scan.ts`
- `packages/server/test/advertising/results/order.test.ts`
- `packages/server/test/advertising/results/bidding.test.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- `order.ts`, asked by the scan now and by the claim later, on rows read in the same transaction:
  - `wonMayGo(won, qualified, now)`: `qualified` not at an end (`waiting`, `ready`, `sending`, `doubt`): `waiting`, `order`,
    **but for default 38: it waits only for staff to choose or for a refused tie, is not in question, and 24 hours have passed
    since `readyAt` of `won`: go** (its target or tie row is an input); at an end, whichever, or no such row: go.
  - `placeOfWon(won, qualified)`: default 8. Platform and account of the `qualified` row in whatever state; no active account
    with that platform and `external_id`: `account_gone`; at Meta and TikTok the target the `qualified` went to, gone:
    `target_gone`; the `qualified` row erased: `erased`.
  - `qualifiedMayGo(qualified, won)`: its `won` has `first_sent_at`: `skipped`, `after_won`.
  - When a `qualified` row ends, its `won` is due at once (`wakeWon`).
- `bidding.ts`, `noteBidding(env, accountId, now)`, once a day per account (called by TADCS13a's daily slice): counts, for the
  ends of the last 14 days in the account's zone, the `qualified` rows by `won_at` in the 30 days before and those with
  `sent_at` up to it, in one statement; the numbers from `ads_results_settings()`; `showsResults`; `noteConversion(tx, {
  accountId, externalId, label, state, data: { source: 'results', kind: 'qualified' }, now })`. Rows without an account are
  nobody's. **Google only**: at LinkedIn and the others no such row is ever written (TADL2 relies on it).
- The conditions of TADA and TADP are run as they stand in their merged code; where a track is not in `main`, the test reads the
  mirror the way its spec says, and the report names it for the chain session. **Nothing of theirs is changed.**
- **Verify again once merged**: `noteConversion` refuses a closed account and another tenant's; a structure read leaves the row
  alone.

## Done when

- `order.test.ts`: every state of `qualified` against `won`; consent given while `won` waits; `qualified` waiting for staff and
  for a refused tie, 23 and 25 hours, and in question; the first account closed, connected again, gone; Google in April, Meta in
  May, won in June: both at Google; `qualified` erased
- `bidding.test.ts`: a target and no result, 29, 30, 30 of 60; 13 and 14 days below; the two settings changed; the other four
  platforms never
- the same with the conditions of the planner and the policies, where they are in `main`
- these pass: `node autobuild/steps/tadc-checks.mjs needs tadi`, `node autobuild/steps/tadc-checks.mjs tests
  packages/server/test/advertising/results/order.test.ts packages/server/test/advertising/results/bidding.test.ts`, `pnpm exec
  vitest run packages/server/test/advertising/planner packages/server/test/advertising/policies --passWithNoTests`, `node
  autobuild/steps/tadc-checks.mjs attacks TADCS11`, `node autobuild/steps/tadc-checks.mjs scope TADCS11`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Rule 14:`, `Provides:`,
  `Deviations:`, and no line `Verify:`: **the full `pnpm verify` is made after you by the track session (section 1), never by
  you**

## Out of scope

- The claim that asks these functions (TADCS12a), the daily slice (13a), `setBidding` (14b).

## Review

By an agent that did not see the work, on Opus at high effort. Find a sale whose two results reach two platforms or two
accounts, or arrive in the wrong order; and an account without results that TADA would bid on. Do not run the full `pnpm verify`
(section 1).
