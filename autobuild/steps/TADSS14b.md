# TADSS14b · What others changed

- Mark: needs TADK and TADH. Exactly: `itemAfter` of `@erp/ads`. Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that
  differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1161. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1161`

## Outcome

What a person changed at the platform is noticed, treated by who owns the account, and never silent: a budget nobody can read has a
name and a way to end it.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/server/src/advertising/sync/structure.ts, changes/{stop,journal}.ts, core/{objects,alarm}.ts
- autobuild/steps/TADS-part-a.md, E (Q41.1576, 4), C (Q41.1590, 3), D (Q41.1546, 3 and 6)

## Owns

- packages/server/src/advertising/changes/outside.ts, sync/structure.ts (the call)
- packages/server/test/advertising/outside.test.ts

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `changes/outside.ts` (Q41.1161): managed: cause `changed_outside`, `stopIn` for the account (TADSS15b), alarm. Connected:
  accepted, the new budget put in with `itemAfter`, `paused_by = 'platform'`, the watchdog made due now.
- No reason for `changed_outside`: LinkedIn's empty group that is not ours (the conditions of TADSS13, the same function), the
  fraction a currency loses when a budget is read back (at most the binding's `billedUnitMinor`, never a list of platforms), a `conversion`.
- The end day compared is `campaignEndDay` (TADSS13), so an ad set without an end that a person added counts.
- **A budget that cannot be read**, of an active campaign, ours or a person's, at any platform (the guard then refuses every raise
  of the tenant with `unknown_budget`): the need `budget_unknown` names the campaign and how to end it, a fixed daily budget or a
  pause; `budgetNeeds(db)` answers them from the mirror, to the tenant for a person's campaign (TADSS25c shows it). The alarm
  `budget_unreadable` once a day and campaign (`budget_alarm_on`), our own campaigns too. Both end with the first read that shows a
  budget or a pause. One name at all platforms.
- **A second object that shows up late** under the marker of a create that is `applied`: alarm `created_twice`, once; **nothing is
  removed or paused**, and it is not `ours`: a copy made by a person carries our marker.
- **The landing address of an ad that has a lead form is not compared**: the platform answers one of its own (Meta
  `https://fb.me/`). The rule goes by the form, not by the platform's name; every other field of that ad is compared.
- `paused_by` may stand on an active object in the table: `platform` after a person changed a budget. Read it only together with
  `status`.

**From the finished steps (23 December 2026, chain C):**

- Every statement over many rows gets a case in test/advertising/linear.test.ts. It joins nothing row by row: what it needs is read into an array or a hashed "in". (Review of TADSS00.)

## Done when

- after a read that failed (wrong digits, an unknown currency, a lost answer) neither `budget_unknown` nor `budget_unreadable` comes; after an answer without a budget word both do
- managed and connected treatment of a changed status, budget and end day
- an ad with a lead form and another address: no difference, with another status: one; an ad without a form and another address:
  one; a budget whose word vanishes at one platform: need and alarm within one structure read, one alarm a day over three days, both
  gone with the word back
- a second campaign with our marker 20 minutes late: one alarm, both run on, the newer one is an item of somebody else
- the attack cases of TADSS14 on changes by others are run here (contract section 4: their `step` moves)
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/outside.test.ts` passes, and so do the other commands
  of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS14b` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- The raises that wait for it (TADSS15c).

## Review

By an agent that did not see the work, on Fable at high effort. Raise the spending of an account by hand in five ways and see who hears
of it. Then let a read fail and see whether anybody is told that a budget is missing. A reviewer does not run the full `pnpm verify`
(contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: changes by others, budgets nobody can read, a late second object (what the guard believes; money). The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS14b | second look at changes by others, budgets nobody can read, a late second object (what the guard believes; money) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS14b'` |
```
