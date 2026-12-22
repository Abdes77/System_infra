# TADAS02c · Bad plans first

- Mark: after TADK, TADS and TADW (contract file, section 2: `needs` first).
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1431 Q41.1417 Q41.1420`

## Outcome

Sixty faulty ideas and plans, each with the one thing wrong with it and who must refuse it, stand as data for the builders of
the plan and its check.

## Read

- autobuild/steps/TADA-contract.md
- packages/ads/src/{model,plan}.ts; packages/ads-text/src/types.ts; packages/server/src/advertising/planner/ask.ts (`PlanIdeas`)
- packages/server/test/advertising/planner/cases/load.ts; two businesses

## Owns

- packages/server/test/advertising/planner/cases/bad/*.json (60), packages/server/test/advertising/planner/cases/bad.ts (its
  reader), packages/server/test/advertising/planner/bad.test.ts

## Do not change

- packages/server/test/advertising/planner/cases/{businesses,holes,hostile}/**.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- An entry: `{ id, group, business, on: 'answer' | 'plan', change: { path, value }[], refusedBy: 'schema' | 'checkPlan' |
  'checkAdText' | 'assemble' | 'guard', code }`: a small change to a good answer or plan of that business (one good answer and
  one good plan stand beside them), so the file stays readable.
- Groups of Q41.1431: a budget member in the answer; an address of another domain; a place nobody named; no place; a forbidden
  claim; a wrong length; ages with `credit`; negative words at Meta; a key used before; a political theme; another tenant's
  file; a radius at LinkedIn; instructions hidden in a fact, a page or a review. At least four each. **None about a budget over
  a limit**: those wait for TADAS14d.
- `bad.test.ts`: every entry differs from the good one in just its change; those for `schema`, `checkPlan` and `checkAdText` are
  refused now with that code, and the good ones pass both checkers. The others run in TADAS09c and TADAS11a.

## Done when

- `bad.test.ts` passes; the report lists the entries per group and which step runs those left
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS02c` passes, last of all your `save TADAS02c` (contract file,
  section 1); the report has `Rule 14:`, `Provides:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- The other 140 (TADAS14d).

## Review

By an agent that did not see the work, on Opus at high effort. For each group: is the entry wrong for the reason it names, and
only for that?
