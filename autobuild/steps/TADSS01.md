# TADSS01 · Check what was merged

- Mark: needs TADK and TADH. Exactly: every name of the table "What must be in `main`" of autobuild/SPEC.md; `packages/ads` with
  `budget.ts`, `simulate/`, `test/kad1/`; `advertising/transport/index.ts`; migrations 4100 and 4101; the feature keys
  `advertising.*`. It does not start before both are in `origin/main` and `main` is merged into this branch.
- Requirements: Q41.1101, Q41.1197. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1101 Q41.1197`

## Outcome

It is known, name by name, what TADK and TADH really gave, where it differs from the spec, from the briefs and from the list of
TADSS07a, and what else is in `main`.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- autobuild/SPEC.md: "Where the track starts"; autobuild/steps/TADSS07a.md, "Differences"; docs/DECISIONS.md, section `## Final
  build, track TADS`
- packages/ads/src/index.ts, src/simulate/index.ts, src/budget.ts, src/item.ts, test/kad1/ (exports and comments);
  packages/server/src/advertising/transport/{index,fake,pacing,accounts,page,managed}.ts (exports and comments)
- docs/DECISIONS.md: `grep -n "^- TADK\|^- TADH" docs/DECISIONS.md | grep -i "tads\|server"`; autobuild/archive/TAD{K,H}/reports,
  lines `For TADS:`; autobuild/specs/part-41/NOTES.md section 8, what was added after 22 December 2026

## Owns

- docs/DECISIONS.md: "TADS: names that differ from the specs" (one line per difference)
- a shared list the merge broke (contract file, section 5), only to join both sides; no migration, no other code

## Do not change

- Any brief or the plan: name the change under `Plan changes needed:`; the chain session replans.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- A small script in `.tmp/` (deleted after use) imports each module and prints the names it lacks and the shape of each function's
  first example. The report holds its output.
- Check each of the fifteen differences of TADSS07a: still so, or not. Check that our lines in the shared lists survived the merge
  (contract file, section 5), and run `pnpm test packages/db packages/api-contract-admin packages/server-admin/test/staff-roles`.
- Read how the door judges a request (`accounts.ts`, `request.ts`) and write one line per platform: what a request of the simulated
  platform must look like to pass.
- Read `test/kad1/pipeline.ts` and write which of its rules for the server the briefs TADSS13 to TADSS23 do not have.
- Say which of these are in `main`: `@erp/ads-text`, `advertising/funds/`, each `packages/ads-wire-*`, TINT.
- A name is missing and nothing does the same thing, or a behaviour differs: `STATUS: BLOCKED` with the exact text. Never write a
  replacement.
- Two attack cases follow rules TADK did not have when they were written (TADSS02a): **A7-4** (a connected campaign without an end
  day: the month after counts 31 days) and **A7-5** (`total_cap` while accounts stand in two months). Run both states through the
  merged `guardChanges` and write under `Differs:` what it answers. The cases are not changed to fit; a kernel without the rule is
  `Plan changes needed:` for TADSS13 or TADSS15c.
- The kernel's basis `test` has a free text `testId`: check it, TADSS15b relies on it.
- **Part A of the bindings** (autobuild/steps/TADS-part-a.md): compare it with `autobuild/specs/TADR/SPEC.md` in `main`, or on
  `origin/claude/specs-bindings` while it is not merged; a difference goes under `Plan changes needed:` with the brief (TADSS07b to
  17b). Check that `@erp/ads` exports a rule for "lowers" (`isLowering` stands inside `guard.ts` on its branch and is not exported):
  TADSS10c needs it; else name it there.
- `@erp/ads-text` (TADW) is expected in `main` too: name what `checkAdText`, `lengthRules` and `textLength` take and give, and
  whether `T('ads-text')` and the dependency of packages/server exist. **Run the comparison of Q41.1197 now** (first rule per field,
  `min`, `max`, `chars`, and how each side counts a wide character) and write every difference under `Differs:`. On 23 December
  there were two: Meta `feed` `primaryTexts` 1,024 there and 2,200 in `CAPABILITIES.texts`, LinkedIn `feed` `businessName` 100 there
  and 25. TADW's data is the source; a difference that is left is a finding for the chain session, never changed here.

**From the finished steps (23 December 2026, chain C):**

- The merge of `main` (chain session, 24 December 2026; `main` was 3dc414200 then, with pull requests 155, 158, 159, 170): (1) tests that call the audit or schedule procedures need the new input `calendarBusy`; (2) every list of limits, field types, restore kinds and connection uses takes `main`'s new entries beside ours (`webhooks.deliveries_month`; restore kinds then: 56 restore, 59 keep, 2 counters, 3 transient, 3 guard, plus ours; `connectors/uses.ts` names every table with a `connection_id`, so our advertising tables with one belong there; field type `legalEntity`); (3) a fake that is closed gives the shared one back; (4) `docs/contracts/tenancy.md` has 6.8 and 6.9 now; (5) the after-answer rule holds for every mail of the sign-in; (6) `pnpm lint` refuses a promise in test code that is neither awaited nor returned; (7) `.dependency-cruiser.cjs` has one rule for each folder: keep `main`'s structure, our entries go into the folder's rule; (8) a changed `isolation/world.ts` keeps both sides, a new isolation file goes into a list of `tools/kpi/k1-selftest.mjs` or into LEFT_OUT with a reason, then `pnpm kpi:k1 --gate` once. After the merge run ALL tests of `packages/server` from the root on a rebuilt `erp_test`.
- TADH-F8 (a pause of a connected account whose token has run out) is taken by chain A in its repair batch 4: look whether it is in `main`; until then contract section 10 holds.

## Done when

- the report has `Names:` (all found, or the list), `Differs:`, `Plan changes needed:` with the brief and the corrected sentence,
  `In main:`
- docs/DECISIONS.md has a line per difference
- `node autobuild/steps/tads-checks.mjs needs tadk tadh` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope` exit 0;
  last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS01` (the full `pnpm verify`; contract section 1) ends with
  exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Names:`, `Differs:`, `Plan changes
  needed:`, `In main:`

## Out of scope

- Code.

## Review

By an agent that did not see the work, on Opus at high effort. Check ten names yourself, among them every one marked "differs"; read
every line the step joined. A reviewer does not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS01 | second look at the joined shared lists after the merge of TADK and TADH (permissions, isolation inputs) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS01'` |
```
