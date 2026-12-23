# TADAS06 · Platforms

- Mark: after TADK, TADS and TADW (contract file, section 2: `needs` first).
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1409`

## Outcome

A rule without the AI says which one to three platforms a tenant uses, which it would use, and why each other is skipped.

## Read

- autobuild/steps/TADA-contract.md
- autobuild/steps/TADA-budget.md; packages/server/test/advertising/planner/cases/money.ts;
  packages/server/src/advertising/planner/{trades,forms,media,state}.ts
- packages/server/src/advertising/binding.ts, accounts/rows.ts; `ads_planner_settings` in packages/db/src/contract.ts
- docs/DECISIONS.md, "TADA: names that differ" (is `advertising/managed/` in `main`?); autobuild/specs/TADM/SPEC.md, Q41.1217
  and Q41.1222

## Owns

- packages/server/src/advertising/planner/platforms.ts, packages/server/src/advertising/category-rules.ts (when TADB2 has not
  brought it)
- packages/server/test/advertising/planner/platforms.test.ts, packages/server/test/advertising/planner/wanted.test.ts (only with
  TADM), packages/server/test/advertising/category-rules.test.ts

## Do not change

- packages/server/test/advertising/planner/cases/**.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- `choosePlatforms` and `SkipReason` of Q41.1409 word for word, pure; `budgetUsdCents` is **the free amount** of TADA-budget.md
  in US cents, rounded down, given by the caller (`moneyForAds`, TADAS07b): nothing here reads a row for it. 0 or too little for
  the smallest platform: `use` is empty, each `too_small`. `PlatformOrder`: one list per `BusinessKind`; the default order is a
  constant here; `readOrder(settings)` takes staff's or the default and never lets a list without one of the five platforms,
  with one twice or with Amazon through.
- **`category-rules.ts`**, beside `pace.ts` and like it one text for two tracks, owned by this one:
  `CATEGORIES_NOT_TAKEN: Readonly<Partial<Record<AdsPlatform, readonly Category[]>>>` =
  `{ microsoft: ['housing', 'employment', 'credit'] }` and `takesCategories(platform, categories): boolean`. It imports types of
  `@erp/ads` and nothing else, so that a binding below `platforms/` may read it: TADB2's binding imports
  `CATEGORIES_NOT_TAKEN.microsoft` in place of a list of its own. Whoever is merged second takes the file from `main`.
- `choosePlatforms` skips such a platform with `category`; the next in the order takes its place. `only` is honoured: then none.
- `accountsFor(db, …)` makes `accounts` from TADS's rows: `ready` when active, usable, payable, with an identity where the
  platform needs one and a binding; with TADM from `accountStates(db)`.
- **`use` alone is TADM's list** (NOTES section 8): `registerWantedPlatforms` gets a provider that calls `choosePlatforms` with
  the inputs of the last run (its free amount too: a changed share makes a new run) and every platform that is not
  `not_possible` given as `ready`, an account that does not exist with an empty `id`; it answers `use`'s platforms in order,
  null before the first run, and never `use` plus `wanted`.
- TADM is not in `main`: export the provider as `wantedPlatforms(db)`, connect nothing, and write one line for TADM in
  docs/DECISIONS.md with the call it adds. TADM is there: connect it, with one test through both.

## Done when

- `platforms.test.ts` runs every case of `platforms.json`; 2,000 generated inputs: never more platforms than the budget allows,
  never Amazon, `only` honoured or none, every platform stands in `use`, `wanted` or `skipped`
- the provider's list is never longer than the number the budget allows
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS06` passes, last of all your `save TADAS06` (contract file,
  section 1); the report has `Rule 14:`, `Provides:`, `For TADM:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- Opening accounts (TADM). The order's procedure (TADAS13).

## Review

By an agent that did not see the work, on Opus at high effort. The call for TADM and the call for the plan side by side: can
either open or use a platform beyond the number?
