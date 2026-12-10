# Plan review notes, track TRST1

Written by the planning agent (10 December 2026). Critics append below.

## Warnings of `node autobuild/ab.mjs validate`

- "the last step should be kind accept": the documents step TRST1S13 comes after the acceptance
  step TRST1S12a on purpose (the spec's order and the planner's instructions: acceptance, then
  the documents refresh of Q38.20, which reports the acceptance readings). TRST1S13 changes no
  code, so nothing it does can change a reading.

## Deviations from the spec's step outline

- TRST1S12 ("review, accept") is split into TRST1S12 (the independent review, kind `harden`) and
  TRST1S12a (acceptance, kind `accept`): `review` is not a step kind, and the review must finish
  and its fixes pass before the acceptance commands run. The review's findings go in the step's
  own report `autobuild/reports/TRST1S12.md` (builder rule 11 lets a builder write only its own
  report), not `TRST1S12.review.md`.
- TRST1S07 depends on TRST1S05 and TRST1S06 (the spec: TRST1S05 only): its `auth` phase sits
  between the swap and `finishing`, so its real-run tests need the swap.
- TRST1S11 is kind `integrate` (the spec: build): it runs the whole flow and reports the briefs
  that no longer match.
- The job's first isolation entry moves from TRST1S10 to TRST1S08: once the job is registered,
  `packages/server/test/isolation/jobs.test.ts` (in `pnpm verify`) fails without an entry.
  TRST1S10 extends it.
- `.env.example` lines are added where the code first reads them (`RESTORE_SOURCE` in TRST1S03,
  the Neon variables in TRST1S04) instead of all in TRST1S08: `pnpm check` (`env-example`) fails
  otherwise.
- No step runs on Fable (owner, 9 December 2026): the independent reviews (TRST1S01, TRST1S06,
  TRST1S07, TRST1S08) and TRST1S12 run on Opus at high by an agent that did not see the work, and
  each gives one line for `autobuild/FABLE_OWED.md`, which the orchestrator adds (builders may not
  write under `autobuild/` beyond their report; they copy the line into it).

## Names checked against the code (10 December 2026)

- `pnpm kpi:k1`, `kpi:k2`, `kpi:k4` (all with `--gate`), `pnpm accept:run --only ... --strict`
  with the suite ids `verify`, `test:e2e`, `test:split`, `check:selftest`, `frozen:reviewed`,
  `e2e-gate:reviewed`, `kpi:k1`, `kpi:k2`, `kpi:k4`; `node tools/checks/frozen.mjs [--reviewed]`;
  `tools/checks/egress-allow.json`; `packages/db/test/tenant-rows.ts`; `pnpm test:contract`;
  `pnpm test:live <name>`: exist as named.
- `pnpm test:contract` alone runs every test (the pending list is empty); TRST1S01 runs it on
  `packages/db/test/contract`, the tenancy contract tests.
- The `split` target is reached with `pnpm test:split <paths>` (`ERP_TEST_ENV=split`); the
  coverage and KR tests are proven with both `pnpm test` and `pnpm test:split`.
- `objectStore()` is `@erp/server/adapters` (`packages/server/src/adapters/object-store.ts`),
  not part of `server-admin`.
- `overrides.set` of the spec is `overrides.setFeature` in the staff contract.
- `docs/HOWTO.md` has no section "Add a tenant table"; TRST1S13 adds it (and the outside-table
  section).
- `docs/HUMAN_TODO.md` already holds item 12.TRST1-1; the live test runs with
  `pnpm test:live restore-neon`.
- The staff permission matrix that covers the new procedures is
  `packages/server-admin/test/staff-roles/matrix.test.ts` (it walks the contract); `pnpm kpi:k2`
  measures the record permission matrices and must stay at 100 %.
- Definer functions need an entry in `packages/server/test/isolation-inputs/definer-functions.ts`
  (else the definer attack case fails) and the schema-qualified style of `docs/HOWTO.md` "How to
  add a definer function".
- `LOCAL_SUPERUSER` lives in `packages/db/src/testing.ts`, which only tests may import; the fake
  source gets the constant from a small `src` module that `testing.ts` re-exports.
- The first 12 hex digits of a `newId()` are its timestamp; run copies use the last 12.
- Tests that compare every row of a shared test database cannot run beside other test files;
  `other-tenants.test.ts` uses scratch databases (`erp_trst1_*`, as T12A's `scratch.ts`), and a
  capture records its source database so parallel tests never pick another database's capture.
- K3 "not worse than at the start" uses `node tools/kpi/k3-compare.mjs --base <parent of the plan
  commit>` after `pnpm kpi:k3`; K5 to K7 were at target at the start, so `--gate` is the
  "not worse" check.
