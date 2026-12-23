# TADAS02b · Cases of platforms, split and budgets

- Mark: after TADK, TADS and TADW (contract file, section 2: `needs` first).
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1409 Q41.1410 Q41.1412 Q41.1411`

## Outcome

Some fifty cases say, with the arithmetic written out, which platforms are used, how the budget is split and what new campaigns
get.

## Read

- autobuild/steps/TADA-contract.md
- autobuild/steps/TADA-budget.md (all of it: it wins over the spec)
- packages/ads/src/{budget,funds,capabilities}.ts (comments); packages/server/src/advertising/limits/{split,months}.ts
- autobuild/specs/TADP/SPEC.md: Q41.1303 (the rules of pace, one per line)

## Owns

- packages/server/test/advertising/planner/cases/money/{platforms,split,budgets}.json,
  packages/server/test/advertising/planner/cases/money.ts, packages/server/test/advertising/planner/money-cases.test.ts

## Do not change

- The other folders of packages/server/test/advertising/planner/cases/.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- At least 17 of platforms, 18 of the split, 13 of budgets. An entry: `{ id, why, input, expected }`; `why` holds the working in
  numbers. The input has budget, ceiling and claim, from which the free amount is worked out, the other members of
  `choosePlatforms` (Q41.1409), and for the other two the plain facts of an account: limit, currency, rate, spent this month,
  running campaigns, first active, last raise or start, sum 48 hours ago, floors, limits of staff.
- **Platforms**: each edge of 1,000 and 3,000 dollars exactly and one cent under; **all judged on the free amount**: a budget of
  1,000 with a claim of 1 cent; a claim that takes a tenant from three platforms to two; a ceiling below the budget; a claim of
  0 (no port) equal to the case without it; a claim above what is left (free amount 0: none, `too_small`); `only`; a platform
  skipped for each `SkipReason` and the next in its place; goal `leads` without forms; `preparing` keeps nothing back; the call
  for TADM (every possible platform given as ready).
- **Categories a platform does not take** (`category-rules.ts`, TADAS06): Microsoft with housing, employment or credit is
  skipped with `category`, which stands before every other reason, and the next in the order takes its place. All platforms with
  an account, photos there:

| Business (kind, order) | Free amount | Lead forms | Used | Skipped |
| --- | --- | --- | --- | --- |
| roofing (`urgent`, housing: google, microsoft, meta, tiktok, linkedin) | 2,000 | none | google | microsoft `category`; meta, tiktok, linkedin `needs_form` |
| roofing | 2,000 | meta, linkedin | google, meta | microsoft `category`; tiktok `needs_form`; linkedin `count` |
| roofing | 4,000 | meta, linkedin | google, meta, linkedin | microsoft `category`; tiktok `needs_form` |
| staffing agency (`firms`, employment: google, linkedin, microsoft, meta, tiktok) | 2,000 | meta, linkedin | google, linkedin | microsoft `category`; meta `count`; tiktok `needs_form` |
| staffing agency | 4,000 | meta, linkedin | google, linkedin, meta | microsoft `category`; tiktok `needs_form` |
| mortgage broker (`urgent`, credit) | 500 | meta, linkedin | google | microsoft `category`; meta, linkedin `count`; tiktok `needs_form` |
| mortgage broker, `only` microsoft | 2,000 | any | none | microsoft `category` |
| mortgage broker, an account at Microsoft alone | 2,000 | none | none | microsoft `category`; the others `no_account` |
| plumber (`urgent`, no category), to compare | 2,000 | none | google, microsoft | meta, tiktok, linkedin `needs_form` |

  Which reason stands when several fit is settled here for all cases: `category`, `no_account`, `preparing`, `goal`,
  `needs_form`, `needs_photos`, `needs_video`, `too_small`, `count`.
- **Split**: 100, 60/40, 50/30/20 with remainders; a floor above a share (`split_open`); a limit of staff; two currencies,
  floors rounded up and results down; `null` after a lowered budget; the monthly floor against the worst case.
- **Split with a share**: a claim of 0; a claim; a ceiling below the budget, with a claim; a claim above what is left (nothing
  is shared out, floors stand, `open`); and a share that changes **during a run**: platforms chosen with the old claim, the
  split with the new one, then the figures of the run that follows from the cause `budget`, for a share that grew and one that
  fell.
- **Budgets**: a young account; a full one; 1.2 times the running sum; a raise 47 h and 48 h ago; a campaign in place of
  another; one that does not fit; none that fits (`too_small`); equal shares rounded down; the smallest budget in another
  currency rounded up.
- `money-cases.test.ts` checks the shape, that every reason and edge named here has a case, and works the sums of each `why` out
  from its input with plain arithmetic of its own, without calling the kernel or `pace.ts`.

## Done when

- `money-cases.test.ts` passes
- the report has `Doubts:` with every case where spec, list and kernel left room, and the DECISIONS lines
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS02b` passes, last of all your `save TADAS02b` (contract file,
  section 1); the report has `Rule 14:`, `Provides:`, `Doubts:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- The functions (TADAS06, TADAS07b, TADAS07c).

## Review

By an agent that did not see the work, on Opus at high effort. Work out every case yourself from the input before you look at
the answer. A wrong case is copied into the code.
