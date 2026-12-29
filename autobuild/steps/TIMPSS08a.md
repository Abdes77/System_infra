# TIMPSS08a · May this load start

## Outcome

One function says whether a load may start, refuses in a fixed order, names what the person has not confirmed, and starts it once.

## Read

- autobuild/steps/_common.md, "The procedures, exactly"; autobuild/SPEC.md, the lines Q40.135, Q40.139, Q40.145; the design C7, C14, 4.4 "Quotas", 5.4 first paragraph; reports/TIMPSS01.md (`## Quota`), TIMPSS04.md, TIMPSS08b.md
- packages/server/src/intake/store.ts (`startIntakeRun`, `RUN_JOBS`), plan.ts (`checkPlan`), unused.ts, known.ts; limits/quota.ts; procedures/intake/projects.ts (`ownProject`)

## Owns

- packages/server/src/intake/load-start.ts, packages/server/test/intake/load-start.test.ts (new). Nothing else

## Do not change

- store.ts; the contract (S09b).

## Interfaces

- `startLoad(t: TenantContext, input)` → `{ runId }`, throwing the intake's own errors, which S09b maps. Refusals and their order: `_common.md`.
- **A preview is used once**: the commit that makes the run also sets `preview_run_id` to null. After a load, however it ended, a new preview decides.
- **Quota**: `checkQuota(…, 'records.count', rows to create)` alone, and only when there are rows to create: with 0 it still refuses a workspace over its limit. No `meta.quota` and no line in `QUOTA_SITES`: the gate would refuse a full workspace before `NOT_FOUND`, and a load that only updates.
- **`imports_off`**: `records.csv` is not among the context's features; the gate asks for `intake.core` only.
- **Unused**: `unusedOf` is read **now**, not from the preview. An unmapped table is confirmed by its key in `unusedTables`, a column by table and column. Never a silent drop.
- **A support session** may not start a load: the records would carry only the person's name.
- The run keeps its copy of the plan with its version, `sets_off`, `leave_out`, `noHome` in its counts, and `loadMark` in its cursor. The same commit queues `LOAD_JOB`.

## Done when

- `pnpm test packages/server/test/intake/load-start.test.ts packages/server/test/limits` passes: each refusal, and for each neighbouring pair that the earlier one wins; one preview used twice, after a load that ended `done`, `cancelled` and `outdated`, is `preview_outdated`; two starts at once make one run; a full workspace, and one over its limit (`limits.enforce` = 1, else nothing is refused): updates only is accepted, one new record is refused, an unknown project is `NOT_FOUND`;
  an unused column and a products table outside the plan refused, then named, then settled; `setsOff` changed after the start leaves the run's copy
- typecheck, lint and check pass; `node autobuild/steps/timps-gate.mjs owns TIMPSS08a` passes
- Reviewer's faults, each red: `preview_run_id` kept; `sets_off` not copied to the run; `checkPlan` left out; the unused table not asked; the staff session let through; quota counted with the updates, or asked with 0. A reviewer never runs the full verify

## Out of scope

- The full verify: S09b's run covers this step. The procedure (S09b), the job (S08).
