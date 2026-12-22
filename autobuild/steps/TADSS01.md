# TADSS01 · Check what was merged

- Mark: needs TADK and TADH. Exactly: every name of the table "What must be in `main`" of autobuild/SPEC.md; `packages/ads` with
  `budget.ts`, `simulate/`, `test/kad1/`; `advertising/transport/index.ts`; migrations 4100 and 4101; the feature keys
  `advertising.*`. It does not start before both are in `origin/main` and `main` is merged into this branch.
- Beside: one step at a time, unless the chain session decides otherwise.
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
- packages/db migrations are not touched; packages/server-admin, api-contract-admin and i18n only to join a shared list the merge
  broke

## Do not change

- Any brief or the plan: name the change under `Plan changes needed:`; the chain session replans.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report.

## Interfaces and what is settled

- A small script in `.tmp/` (deleted after use) imports each module and prints the names it lacks and the shape of each function's
  first example. The report holds its output.
- Check each of the fifteen differences of TADSS07a: still so, or not. Check that the four free lists survived the merge (contract
  file, section 5), that `advertising.manage` stands before TADH's two names, and run `pnpm test packages/db
  packages/api-contract-admin packages/server-admin/test/staff-roles`.
- Read how the door judges a request (`accounts.ts`, `request.ts`) and write one line per platform: what a request of the simulated
  platform must look like to pass.
- Read `test/kad1/pipeline.ts` and write which of its rules for the server the briefs TADSS13 to TADSS23b do not have.
- Say which of these are in `main`: `@erp/ads-text`, `advertising/funds/`, each `packages/ads-wire-*`, TINT.
- A name is missing and nothing does the same thing, or a behaviour differs: `STATUS: BLOCKED` with the exact text. Never write a
  replacement.

## Done when

- the report has `Names:` (all found, or the list), `Differs:`, `Plan changes needed:` with the brief and the corrected sentence,
  `In main:`
- docs/DECISIONS.md has a line per difference
- `node autobuild/steps/tads-checks.mjs needs tadk tadh` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope` exit 0;
  the report has the lines `Names:`, `Differs:`, `Plan changes needed:`, `In main:`

## Out of scope

- Code.
