# TADSS20a · When the guard refuses

- Mark: needs TADK and TADH. Exactly: `largestBudget` with `endDay` of `@erp/ads`. Read what TADSS01 wrote in docs/DECISIONS.md
  ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Beside: one step at a time, unless the chain session decides otherwise.
- Requirements: Q41.1157. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1157`

## Outcome

After a refusal of its own changes the runner takes the next safe step by itself, and shows every other refusal without touching it.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/ads/src/budget.ts (comments)
- packages/server/src/advertising/changes/{claim,write,journal}.ts

## Owns

- packages/server/src/advertising/changes/refused.ts
- packages/server/test/advertising/changes/refused.test.ts

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `afterRefusal(db, actor, changeId, now)` for basis `runner` and `policy`: the table of Q41.1157 as data. `largestBudget(input,
  accountId, objectId, endDay?)`: with the wanted end day, so that both changes fit on one day; 0 or below the platform's smallest
  budget: a pause.
- One follow-up per refused change and day; its key holds the day, so a loop ends the same day.
- `month_turn` is no refusal: nothing is lowered for it, nobody is paused because a month turns.
- A nearer end day refused at Google: the end day stays, the pause of TADSS20b does the work.
- Basis `plan` and `staff`: only shown.

## Done when

- each row of the table on a simulated platform, and that the worst case after it is lower than before
- a refusal that repeats for 30 days makes at most one change a day
- basis `plan`, `staff`: nothing written
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/changes/refused.test.ts` passes, and so do the other
  commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope` exit 0;
  last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS20a` (the full `pnpm verify`; contract section 1) ends
  with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`

## Out of scope

- The end days themselves (TADSS20b).

## Review

By an agent that did not see the work, on Opus at high effort. Find a refusal after which more can be spent. A reviewer does not run
the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS20a | second look at what follows a refusal (money path) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS20a'` |
```
