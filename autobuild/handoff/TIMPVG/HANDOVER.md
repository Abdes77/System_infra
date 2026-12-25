# Hand-over: track TIMPVG (Google Sheets and Google Contacts as import sources)

Branch `claude/final-build-timpvg`. Chain session: `session_01Mqro95Ett8VU4D2ZEMwCTN`, which opens and merges the pull request.

## Where it stands (25 December 2026)

- All 16 steps are built, each reviewed by an agent that did not see the build. The run is in `autobuild/archive/TIMPVG/` (plan, state, steps, reports). The build report has a section "Final build, track TIMPVG".
- Full `pnpm verify`: exit 0 in 3,269 s on main fccd63fb6 (111,300 passed, 0 failed, 65 skipped). After it only documents and one printed figure of the live test changed, and main f4948a84c was merged (ae6c18b10); typecheck, lint, check 0 and K1 with --gate 0 leaks (3,831 cases) on that merge.
- Not run by the track: the browser suites (`pnpm test:e2e`); no page and no screen changed. K6 ran.

## Next

1. The chain runs K1 on the pushed head and opens the pull request. The track neither merges main nor pushes until the chain writes "at the head, merge main".
2. Then: merge main, typecheck, lint, check, tests of intake, connectors, egress, config, i18n and api-contract, `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`, push, tell the head.
3. When the chain says "merged": delete the check-in of the track session.

**Pull request 234 carries 238 (TIMPVM) too: read `BUNDLE.md` and `BUNDLE.review.md` beside this file.** TIMPVM's own Deploy line is in its hand-over.

## Deploy line

Nothing to migrate, no new variable of the server, no start-up check. Two feature keys that start off: `intake.google_sheets` and `intake.google_contacts` are granted to no workspace before TIMPVH is in main. The two `INTAKE_GOOGLE_*` variables of `.env.example` are for the live test only.

## For other tracks

- TIMPVW (screens and the job): `autobuild/handoff/TIMPVG/NOTICES.md` holds every notice code, its text key and what to do; `connectors:google_sheets.importNote` belongs beside the import. A read stopped by `too_large` in the middle is started again with the stopped read's `size`.
- TIMPVH: the refusal of `import_*` from a workflow step (the tests marked "GAP until TIMPVH" turn round), `sources: ['import']` on every `import_*`, a pace over all workspaces (one Google project, one quota).
- The owner of `connectors/types/google-calendar.ts`: its `revokeUrl` and the same Google app may end a person's Sheets and Contacts connections when a calendar connection is removed (from memory).
- Chain F: the retry after a token was refreshed during a call is theirs (order 670); this track built none.
- Open findings TIMPVG-F1 and F3 to F7: `autobuild/FINDINGS.md`. HUMAN_TODO: `12.TIMPVG-1` to `-8`.

## Not verified

Nothing was ever checked against the real Google: every fact is from the notes of part 40, the types of the npm packages or memory.

## Rules for a merge

A real merge commit, no squash, no rebase. For each file in conflict read `git diff origin/main HEAD -- <file>` for lines removed from main's side. The features, the connector list and the title in `contract.test.ts` keep both sides, main's first.
Test F-3731 in packages/server/test/connectors/registry.test.ts and TIMPV1's repair of TIMPVM-F1 in `runRead` stay.
