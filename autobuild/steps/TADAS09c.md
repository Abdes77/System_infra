# TADAS09c · Ideas to a plan

- Mark: after TADK, TADS and TADW (contract file, section 2: `needs` first).
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1417 Q41.1406 Q41.1408`

## Outcome

Ideas, brief, texts and given daily amounts become a plan the kernel accepts, in which every campaign that goes on stays byte
for byte as it was.

## Read

- autobuild/steps/TADA-contract.md
- packages/server/src/advertising/planner/{brief,ask,media,forms}.ts; packages/ads/src/{model,plan,plan-rules,capabilities}.ts
- packages/server/test/advertising/planner/cases/bad.ts; autobuild/specs/part-41/NOTES.md section 8: "From TADL", "From TADG",
  "From TADB", "From TADT"

## Owns

- packages/server/src/advertising/planner/assemble.ts (packages/server/src/advertising/planner/keys.ts when it grows)
- packages/server/test/advertising/planner/assemble.test.ts

## Do not change

- packages/server/test/advertising/planner/cases/**.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- `assemblePlan(input): { plan: AdPlan; facts: Record<string, string[]>; left: { path; why }[] }`, pure: no clock, no database.
  `input` holds `goal`, the brief, accounts `{ id, platform, today, hasConversion }`, per account the ideas and the texts per ad
  group, `dailyMinor` per new campaign (**given; nothing here computes or judges an amount**), media, forms, `running`
  (campaigns that go on) and `usedKeys` (of all versions before).
- Services, pages and areas come from the gathered lists stored in `work`, never read anew.
- A radius staff set is at least 25 km in a restricted trade (Q41.1408): a smaller one is raised to 25 and noted in `left`; at a
  platform without radius the city stands instead.
- Every bullet of Q41.1417 is a rule with a test. `facts` says from which facts each campaign came (for Q41.1425).
- Keys of ad groups and ads too are never used again. A second campaign with the same theme gets a number.
- `finalUrl` from the page's number; a page that is gone or on another host: the home page.
- A campaign without an ad group, a group without an ad, are left out and stand in `left`; nothing is made up to fill a gap.
- Names are cut at a character, never inside one; 180 bytes at LinkedIn.

## Done when

- `assemble.test.ts`: a plan per platform and kind for five businesses in both languages passes `checkPlan` without an error;
  one test per bullet; a radius of 10 km with `housing` becomes 25; the entries of `cases/bad` with `refusedBy` `assemble`
- a running campaign is equal byte for byte in the canonical form `planHash` uses; 500 generated inputs: no key twice, no empty
  targeting, no place the brief does not hold
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS09c` passes, last of all your `save TADAS09c` (contract file,
  section 1); the report has `Rule 14:`, `Provides:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- Amounts (TADAS07c), texts (TADAS09b), the check (TADAS11a).

## Review

By an agent that did not see the work, on Opus at high effort. Take the wires' refusals from the notes and see that no plan of
this function would meet one.
