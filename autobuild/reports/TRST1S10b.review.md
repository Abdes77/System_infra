# TRST1S10b review

No changes needed.

What I checked (diff b04817f..159a10f, read with `git diff -w`, and the code around it):

- **Nothing weakened.** Apart from re-wrapped lines, the only removed lines are `it(` headers,
  closing `});` that now carry a timeout, two import lines, `HOOK_MS = 60_000` (raised to 120 s in
  `auth.test.ts`), and the four unscoped `auditRows()` counts in `cli.test.ts`. No assertion was
  removed or loosened. There is no `retry`, no `skip`, and `vitest.config.ts` was not touched.
  Every timeout is set per case or per hook.
- **The `afterEach` clean-ups only touch the file's own run copies.** `source.test.ts` uses the new
  `dropRunCopies(TAG)`; `snapshot-fake.test.ts` uses `listFakeRunCopies({ tag: MINE })` with
  `dropFakeDatabases`. `listFakeRunCopies` only returns `kind = 'run'` entries of that tag whose
  source is a configured database (`entriesOf` in `packages/db/src/snapshot-fake.ts`). So captures
  are kept, other tags are never touched, and a split run beside it is never touched either,
  because its sources differ. `dropRunCopies` closes pools with `closeSnapshot({ database })`, the
  same pattern as the product's `fake.ts` close. Its `support.ts` change only adds code; the
  existing exports are unchanged.
- **The scoped counts in `cli.test.ts`.** `ownAuditRows` counts the `tenantRestore.%` rows whose
  `staff_id` is one of the file's three staff members (each made fresh by `createStaffUser`, so no
  other file shares them), or whose target or detail names the case's tenant or run. That covers
  every row the refused calls could write: the CLI writes `target = 'tenant:<id>'`, and an unknown
  member is refused before any row. In SQL, `||` binds tighter than `LIKE`, so the pattern is
  right. Both cases still assert "equal before and after".
- **The copy cases outside the diff are covered.** I checked the cases in `guards`, `swap`,
  `dry-run`, `auth`, `procedures` and `cli` that keep the default timeout. None of them copies a
  database: they make requests only, change states by hand, or read results.
- **No product code, frozen contract or out-of-scope path changed.** No `erp_rst%` or `erp_trst1_%`
  database is left. The `- TRST1S10b:` line is at the end of `docs/DECISIONS.md`. No file was
  copied from elsewhere.

**`pnpm verify` failed in both of my runs (about 13 min 56 s each), on one case outside this
step.** The case is `packages/server/test/security/F-14-logo-only.test.ts` "F-14: an attachment id
of file_objects ..." (T03S18, files track). It hit vitest's default 5000 ms timeout. Run alone, it
passes (3/3 in 6.8 s). All 672 other test files passed, the restore tests included. The diff only
touches restore test files and adds no load, so this is the kind of flake outside the restore track
that the brief's "Out of scope" leaves alone. I did not change it, because the file is not owned by
this step. The builder's report records a passing `pnpm verify` (14 min 56 s).
