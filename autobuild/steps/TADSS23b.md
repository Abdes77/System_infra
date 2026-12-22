# TADSS23b · Going on after a safety pause

- Mark: needs TADK and TADH. Exactly: `guardChanges` of `@erp/ads`. Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that
  differ from the specs") first; the merged code wins over this brief.
- Beside: one step at a time, unless the chain session decides otherwise.
- Requirements: Q41.1177. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1177`

## Outcome

A safety pause ends by itself when its cause has ended, one campaign after another, and never flaps.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/server/src/advertising/watch/*.ts, changes/{resume,claim}.ts

## Owns

- packages/server/src/advertising/watch/resume.ts
- packages/server/test/advertising/watch/resume.test.ts

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Q41.1177 as a table cause → who may end it. Each start is a change with basis `runner`, judged by the claim; a start refused with
  `total_cap` in two months waits as `month_turn`.
- At most one start by itself per account in 6 hours; `changed_outside` and a stop by staff never by itself; `stopped`: TADSS19c.
- A campaign without an end day ahead gets one first.

## Done when

- each cause ends as the table says, on the set clock over 40 days
- a limit that fits two of three campaigns: two start
- no more than 4 starts of one account in a day; never within a month after `limit` without more room
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/watch` passes, and so do the other commands of the
  plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope` exit 0;
  last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS23b` (the full `pnpm verify`; contract section 1) ends
  with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`

## Review

By an agent that did not see the work, on Opus at high effort. Make it flap. A reviewer does not run the full `pnpm verify`
(contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS23b | second look at starting again after a safety pause (money path) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS23b'` |
```
