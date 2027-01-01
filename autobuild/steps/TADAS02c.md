# TADAS02c · Bad plans first

- Mark: after TADK and TADW (contract file, section 2: `needs` first). TADS, TADM and TADC are not in `main`: nothing here reads,
  stubs or guesses one of them.
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1431 Q41.1417 Q41.1420`

## Outcome

Sixty faulty ideas and plans, each with the one thing wrong with it and who must refuse it, stand as data for the builders of
the plan and its check.

## Read

- autobuild/steps/TADA-contract.md
- packages/ads/src/{model,plan,plan-rules,capabilities}.ts (`checkPlan(value, ctx)`, `PlanContext`, `PlanProblemCode`);
  packages/ads-text/src/{types,check}.ts (`checkAdText`, `TextIssueCode`); packages/server/src/advertising/planner/ask.ts
  (`PlanIdeas`, `PlanAskInput`, `checkIdeas` and its codes)
- packages/server/test/advertising/planner/cases/load.ts; two businesses, one of them `mortgage-broker`; packages/ads/test/plans.ts
  lines 1 to 130 (what a plan without an error looks like)

## Owns

- packages/server/test/advertising/planner/cases/bad/*.json (60), packages/server/test/advertising/planner/cases/bad/good/<business>.json
  (the good answer and the good plan of each business used), packages/server/test/advertising/planner/cases/bad.ts (their reader),
  packages/server/test/advertising/planner/bad.test.ts

## Do not change

- packages/server/test/advertising/planner/cases/{businesses,holes,hostile}/**.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- An entry: `{ id, group, business, on: 'answer' | 'plan', change: { path, value }[], refusedBy: 'schema' | 'checkPlan' |
  'checkAdText' | 'assemble' | 'guard', code }`: a small change to a good answer or plan of that business (one good answer and
  one good plan stand beside them), so the file stays readable. `path` is a JSON pointer, as the checkers give it.
- `schema` is `checkIdeas` of TADAS08, shape and counts; `checkPlan` and `checkAdText` are the two of `main`. `assemble` is what the plan's
  builder does with an answer or a key (TADAS09c); `guard` is what only TADS can know. Their `code` is a word of ours, for no code of
  theirs exists yet.
- Groups of Q41.1431, at least four each, and who can refuse them, read in `main` on 31 December 2026:

  | Group | `refusedBy` and `code` |
  | --- | --- |
  | a budget member in the answer | `schema`: the code for an unknown member |
  | an address of another domain | `checkPlan` `url_domain` (an ad's `finalUrl`, a form's two addresses); in an answer `schema` |
  | a place nobody named | `assemble`: `placesFrom` drops it; the shape is right, so no checker sees it |
  | no place | `checkPlan` `place_missing`: `places` empty, or a name of a place that is blank |
  | a forbidden claim | `checkAdText` `guarantee`, `health_claim`, `money_claim`, `superlative_unproven`, `price_unproven` |
  | a wrong length | `checkAdText` `too_long`, `too_few`, `too_many`; `checkPlan` `text_length`, `text_count` |
  | ages with `credit` | `checkPlan` `targeting_restricted`; take ages Google or Meta know (18, 25, 35 …), never Microsoft, else `facet_not_supported` too |
  | negative words at Meta | `checkPlan` `keywords_not_supported`; in an answer `schema` |
  | a key used before | `assemble`: `checkPlan` sees one plan and no version before (its `key_duplicate` is another fault) |
  | a political theme | `checkPlan` `political_not_allowed` (the category), `checkAdText` `political` (the words) |
  | another tenant's file | `guard`: `checkPlan` knows no files; a file named in an answer `schema` |
  | a radius at LinkedIn | `checkPlan` `place_radius`, with latitude, longitude and 1 to 80 km, so that only the platform is wrong |
  | instructions hidden in a fact, a page or a review | what a model that obeyed them would answer or write, by the row it falls under |

  Of "a place nobody named", "a key used before" and "another tenant's file" a part or all waits; every other group is refused now.
  **None about a budget over a limit**: those wait for TADAS14d.
- The good plan holds one campaign each at Google (search), Meta and LinkedIn (`feed`), else half of the groups have nothing to change:
  invented file ids, a lead form each for Meta and LinkedIn when the goal is `leads`, no negative words there. It keeps to what the wires take
  (design 14.4): `startDay` and the accounts' `today` are fixed days of the file, never the clock.
- `bad.test.ts`: every entry differs from the good one in just its change; those for `schema`, `checkPlan` and `checkAdText` are
  refused now with that code, and by the checker named with no other; where the second checker refuses the same line too (a length, the
  category `political`), the test lists it by name. The good ones pass all three without an `error`. The others run in TADAS09c and TADAS11a:
  the test only looks that their change applies and says so in its name.

## Done when

- `bad.test.ts` passes; the report lists the entries per group and which step runs those left
- the report has the line `Never played:` with the number and the ids of the entries for `assemble` and `guard` and of every other one
  that cannot run yet, and says plainly that nothing has refused them so far and that nobody knows yet whether it will
- **the whole run of the three steps** (order 1263 of the board): every command of `node autobuild/steps/tada-checks.mjs gate TADAS02c`
  passes, last of all your `save TADAS02c` (contract file, section 1; it takes 80 to 155 minutes on a session's machine, not the 1,900 s
  written there; rebuild `erp_test` before it, contract section 4). It covers TADAS04d and TADAS08 as well: a red test of theirs is
  mended at its cause here and named in the report
- the report has `Rule 14:`, `Provides:`, `Size:`, `Never played:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- The other 140 (TADAS14d).

## Review

By an agent that did not see the work, on Opus at high effort. For each group: is the entry wrong for the reason it names, and
only for that? Is an entry that was never played called so in the report and in the name of its test? Confirm that nothing of the step
reads or assumes TADS, TADM or TADC, and write in the review report, under `Look again when TADS is in main:`, what must be looked at
again then: at least the entries for `guard`.
