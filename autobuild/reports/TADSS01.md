STATUS: DONE

Verify: exit 0 in 3644 s (2553 test files, 111901 tests)

The merged tree (branch at `c491b351b`, `main` at `fccd63fb6`) has the names the briefs use, both sides of the shared lists are
in it, and the free half is green. One line had been lost, a comment; it is back.

Names: nothing missing. A script in `.tmp/` (deleted) imported 44 names from 13 modules of the table "Names" and found the 8 feature keys; a second one, compiled with `tsc`, checked the types.
Differs: the rows of the table, in nine lines of docs/DECISIONS.md under "TADS: names that differ from the specs", and one new difference: `fundsNeededMinor` is a member of `GuardVerdict.worstCase`, not of the verdict itself, and `worstCase` can be null.
Plan changes needed: two points. (1) TADSS15c, the line "Exposure (Q41.1136)": read the figure as `worstCase.fundsNeededMinor`; it is null without managed accounts, and `worstCase` itself is null when it cannot be computed, so the brief should say what each means for the exposure. (2) Contract section 1: a full verify took 3,644 s here, not 1,150 to 1,900 s, so a builder waits about an hour for `save`.
In main: none. `git ls-remote origin main` still answers `fccd63fb6`, so nothing moved after it and the diff of the named paths is empty.

## Done when

1. **The test runs.**
   - `node autobuild/steps/phases.mjs pnpm test packages/db packages/api-contract packages/api-contract-admin packages/server-admin`:
     exit 0. Typecheck 70 s, lint 32 s, check 108 s, tests 468 s: 336 files passed, 3 skipped; 6,806 tests passed, 8 skipped.
   - `pnpm test packages/server/test/advertising packages/server/test/connectors packages/server/test/isolation`: exit 0 in 509 s,
     135 files, 6,508 tests. `locks.test.ts`, `linear.test.ts` and `uses.test.ts` are among them.
   - `pnpm test packages/db/test/ads-platform-state.test.ts packages/db/test/ads-routes.test.ts`, with nothing beside them: exit 0 in
     14 s, 2 files, 88 tests.
2. **Migrations and K1.**
   - All ten local databases were dropped, then `pnpm db:setup`, `pnpm db:migrate` and `pnpm db:migrate --target test`: exit 0, and
     each target ends with `migrate: ok, 207 file(s) applied`. Done twice, the second time just before the full run.
   - `pnpm kpi:k1 --gate`: exit 0 in 372 s. `K1: 0 leaks (3941 cases, 0 failed; tenant tables covered 142 of 142; tenant procedures
     covered 306 of 306; tenant jobs covered 69 of 69)`.
3. **docs/DECISIONS.md** has its lines at the end; this report has the four labels above.
4. `node autobuild/steps/tads-checks.mjs needs tadk tadh`: `tads-checks needs: ok`.
5. `node autobuild/steps/phases.mjs`: exit 0 (typecheck 1 s, lint 20 s, check 85 s). `tads-checks.mjs scope`: `ok`. Last,
   `tads-checks.mjs save TADSS01`: the line `Verify:` above. No code changed after it.

Skipped tests: 63 of the full run were not run (111,838 passed). 41 files have such tests, among them the live tests and the
KPI tests. This step skipped none and changed none of those files. I did not look into the reason of each.

## The shared lists

A script counted every line of the 34 files that both sides changed, in the merge base, in our side (`b302a2a51`), in `main` and in
`HEAD`. Every count that differs from "ours + main - base" was read:

- `packages/server/test/isolation/definer-temp-types.test.ts`: our comment above the `bigint` values was gone. Put back; the values
  themselves were there.
- Lines both sides had added alike (`bigint` in the isolation inputs, `OAUTH_STATE_LIMIT`, the KPI sample test) stand once, as they should.
- Counts that had to be joined are joined: `tenant-tables.test.ts` (64 of `main` and our 12 make 76 `keep`), `base-tables.test.ts`
  (the condition of both sides), the import line of `export-delete.test.ts`, commas in two lists.
- Our lines of `procedures/delete.ts` stand in `lifecycle/delete.ts`. Our own `for update` there is replaced by `lockTenant` of
  `main`, which runs earlier (DECISIONS, "TADS merge of main").
- "Only added lines" against `origin/main` does not hold to the letter: seven files show one to four removed lines, each the old form
  of a joined line. No line of `main` is lost.

`AdsPlatformKey` has one definition (`ads-lists.ts`), exported by `contract.ts`. `ads_accounts` was already registered in
`connectors/uses.ts` by the merge, so that file did not change.

## From the review of the merge

- docs/ARCHITECTURE.md, "One order of locks": the purge of a tenant is described as it runs now, in batches first and then
  `purge_tenant` for what was written meanwhile. Checked against migration 1135, `lifecycle/delete.ts` and the new database: no foreign key
  from or to a table `ads_*` of the tenant schema, and `purge_order` gives them by name, `ads_settings` last.
- `advertising/wire.ts`, lines 1 to 86, still doubles `transport/wire-types.ts`. `AdsPlatform` is the same type in both, in the
  kernel and in `AdsPlatformKey` (compiled). TADSS07b ends the doubling; nothing was changed here.
- Q41.1101 and Q41.1197 are not finished by this step: the re-export of `wire-types.ts` is TADSS07b's, and no test of the two lists of
  text lengths was written here.

Deviations: the change in `definer-temp-types.test.ts` is one comment line in a list the brief names. A7-4 and A7-5 were not tried again, as the brief says they are settled.
Skipped: none. The step has no live check.
Rule 14: nothing searched and no package added; the step writes no code.
Provides: none, no new exported name.
Size: 0 code + 1 comment line in a test; documents: 10 lines in DECISIONS, 7 for 3 in ARCHITECTURE.
