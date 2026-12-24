# TADSS13b · What advertising needs, and what is left for an account

- Mark: needs TADK. Exactly: `worstCase` of `@erp/ads`. Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from
  the specs") first; the merged code wins over this brief.
- Requirements: Q41.1135. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1135`

## Outcome

Lead finding knows what advertising may still need, and a binding knows how much of the money an account may still use, each from
the figures of the guard.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/server/src/advertising/limits/{guard-input,share,funds}.ts
- the hand-over of part 39, "TADS" 6: `git show 24c34d597:autobuild/specs/part-39/HANDOVER.md`
- docs/design/part-41.md lines 295 to 320; the requirement Q41.1164
- autobuild/steps/TADS-part-a.md, A: `ApplyFacts.account`

## Owns

- packages/server/src/advertising/limits/ads-needs.ts, limits/share-left.ts
- packages/server/test/advertising/limits/{ads-needs,share-left}.test.ts

## Do not change

- `limits/guard-input.ts` (TADSS13) but for an export.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `limits/ads-needs.ts`: `adsNeeds(tx)` word for word as in the hand-over (point 6): `git show
  24c34d597:autobuild/specs/part-39/HANDOVER.md`. From `budgetTotal`, `buildGuardInput` and `worstCase`, never from a sum of its
  own; **`budgetMinor` is 0 when no budget is in force** and is not lessened by the share; what cannot be computed is `unknown`,
  never 0. It takes the locks itself, from `ads_settings` on; the caller may hold none of a later table.
- `shareLeft(tx, { accountId })`: the account's share of the funds that are left, the amount the daily cap of Q41.1164 is computed
  from. Rounded down, never below 0; the shares of all managed accounts together never exceed what is left after `openMinor` of lead
  finding. **Null** for a connected account, without a funds row, or when anything is unknown. TADSS16 puts it into
  `facts.account.shareLeftMinor`; TADSS20b's cap uses this same function.
- What an account has spent is `accountSpent` (TADSS22a), the figures of level `account`; null there is null here.
- `shareLeft` takes the caller's transaction and locks what `budgetTotal` locks; it can be called from the daily job (TADSS20b) and
  from the record (TADSS16), both of which hold `ads_settings`. A test calls it from both.

**From the finished steps (23 December 2026, chain C):**

- `accountSpent(on, accountId, now)` takes `now` (TADSS22a).

## Done when

- `ads-needs.test.ts`: no budget in force, no account, a closed one, no funds row, no rate, a limit above and below what was spent
- `share-left.test.ts`: two accounts with shares 3 to 1: together never more than what is left; connected, unknown, no funds: null;
  what lead finding holds open lowers it
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/limits/ads-needs.test.ts
  packages/server/test/advertising/limits/share-left.test.ts` passes, and so do the other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS13b` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS13b` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Proposing the cap (TADSS20b).

## Review

By an agent that did not see the work, on Opus at high effort. Find a state in which either figure is higher than the money. A
reviewer does not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS13b | second look at `adsNeeds` and `shareLeft` (money) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS13b'` |
```
