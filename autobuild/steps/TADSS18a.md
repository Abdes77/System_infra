# TADSS18a · Plans: save and preview

- Mark: needs TADK and TADH. Exactly: `checkPlan`, `planHash`, `planVersionProblems`, `planChanges`, `CAPABILITIES`; `checkAdText`
  of `@erp/ads-text` when it is in `main`. Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the specs")
  first; the merged code wins over this brief.
- Requirements: Q41.1162. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1162`

## Outcome

A plan is stored as a version with everything that is wrong with it, and anyone can see what it would change without changing
anything.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/ads/src/{plan,diff}.ts (contracts)
- packages/server/src/custom-domains.ts, src/knowledge/sources.ts (the tenant's domains)
- packages/server/src/advertising/limits/guard-input.ts, changes/write.ts

## Owns

- packages/server/src/advertising/plans/{store,preview,context,text}.ts
- packages/server/test/advertising/plans/{store,preview}.test.ts

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `savePlan` as Q41.1162. Files named in the plan are this tenant's `clean` files, else an error on their path.
  `planVersionProblems` against **every** version saved before, not only the last.
- **`dates` for a campaign that goes on** (NOTES section 8, asked by TADP and TADA; a DECISIONS line): `checkPlan` calls a start day
  before today an error, so every later version of a plan would fail from the next day. `savePlan` passes over exactly that `dates`
  problem of a campaign whose key **and** start day stand in the version before. Every other error, a new campaign, or a changed
  start day keeps it. `savePlan` never touches `running_version`.
- Without `@erp/ads-text` in `main` every ad has the error `text_check_missing`; nothing goes round it, in tests either: they plant
  a checker through one seam named `setTextCheckForTests`.
- `previewPlan(db, { planId, version, now })` for a saved version, or `previewPlan(db, { plan, now })` for a plan that is not stored
  (TADA asks the guard before it saves): the same path but for where the plan comes from. It writes nothing (a test compares every
  table), shows worst cases and the verdict per change, and **names each refused change by the key of its campaign**. For Google it
  also shows `largestMovableDaily` for the plan's limit when a budget is above it: the end day could not be moved then.
- The same plan again makes no version.
- From TADSS03b: `ads_plan_versions` cannot be read `for update` (no app role has UPDATE): lock the row of `ads_plans`. A draft has
  no `running_version`; `problems` and `facts` have no default.
- **Lengths of ad texts come from `@erp/ads-text` alone** (its `length.<platform>.json`), never from design 14.7, which is wrong in
  six places, and never from a number in our code. `text_check_missing` stays as a guard for a build without the package; with it in
  `main` no plan ever has it.

**From the finished steps (23 December 2026, chain C):**

- Every new "for update" goes into LISTED of test/advertising/locks.test.ts, a new table into its ORDER, and every new path that locks or writes two of the tables gets a case there, also when it locks by an update alone. (Review of TADSS00.)
- previewPlan takes the locks and rolls back (TADSS13); "writes nothing" is proven by comparing the tables, the frozen rates of ads_months among them. (Review of TADSS00.)

**Replan of 25 December 2026** (it wins over the lines above):

- `checkPlan` and `checkAdText` both run on every version, and either can refuse: the second rules of a field (Performance Max 15 and
  60, Demand Gen 30) stand only in `@erp/ads-text` (TADSS02c has the numbers and pages).
- A list of problems can be very long (TADK, point 7) and `problems` holds 64 KiB: at most 200 are kept, errors first, in the plan's
  order, with the number left out.
- The preview shows the worst case of next month as the exported `worstCase` gives it; the figure of a verdict counts a person's
  campaign without an end as the dearest month (18). Its answer has the members of TADSS25a (`from`, `to`, `figures`, `worstCase`,
  `problemsLeftOut`).
- For Google `largestMovableDaily` holds for a campaign alone in its account whose budget does not change in that month (2): say "at
  most", never "you can".
- `checkAdText` alone is called; `writeAdTexts` is not (contract section 4).

## Done when

- a plan with 3,000 problems is stored with 200 and the number of the rest; a Performance Max ad without a headline of 15 characters is
  refused by the text check alone
- the same plan, stored and not stored: the same preview; a plan with a file, account or domain of another tenant is refused in both
- each error stored with its path; a version with an error can be saved and not launched
- domains from the three places, a foreign one refused
- `dates`: a campaign that goes on is saved the next day and after a month; with another start day, under another key, or with an
  end before its start it is an error
- the preview equals what `planChanges` gives for the same rows
- another tenant's plan, file, account: not found
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/plans/store.test.ts
  packages/server/test/advertising/plans/preview.test.ts` passes, and so do the other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS18a` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Launch and end (TADSS18b).

## Review

By an agent that did not see the work, on Opus at high effort. Save a plan that looks clean and is not. A reviewer does not run the
full `pnpm verify` (contract section 1).
