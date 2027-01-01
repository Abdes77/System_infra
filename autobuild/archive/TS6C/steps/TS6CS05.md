# TS6CS05 · STOP until TS6A is in main; then integrate the first four steps on the merged code

**Needs TS6A in `main`, and `main` merged into this branch.** The orchestrator pauses the run before this step and
resumes it after the merge (`autobuild/SPEC.md`, "Where the build stops"), so this never fails; still run first:
`node autobuild/steps/ts6c-checks.mjs merged`. Only if it does fail: change nothing, report `STATUS: BLOCKED` with its output.

## Outcome

What was built before the merge works together with TS6A's code, and the later briefs name things as they are
now. They were written against TS6A's branch before its own merge with `main`.

1. **Compare.** `node autobuild/steps/ts6c-checks.mjs names` prints what the later briefs rely on and does not find. For
   each miss, find what took its place. Then read TS6A's and main's changes that no name shows: `git log --oneline` of the
   merge, the header comments of `registry.ts` and `queue.ts`, and whether a later track already took a migration number
   `302x` or did part of our work. Under `Names compared:` one line per difference, under `Plan changes needed:` the exact
   correction per brief, TS6CS14 and TS6CS15 included (old text, new text), or `none`. Do not edit a brief.
2. **Prove the seams**, in `packages/jobs/test/lanes-multi.test.ts` on target `multi`: `database_tenants` for `main` and `b`, and a
   worker whose list names both ids runs a job of a tenant in each database.
3. **Repair** what the merge broke in the code of TS6CS01 to TS6CS04, by its cause.
4. `node tools/checks/frozen.mjs` holds, with the merge record line for `docs/contracts/tenancy.md` if both sides changed it.

## Read

- autobuild/steps/TS6C-common.md (all of it)
- the output of `names`, and only the files it points at; the header comments of packages/db/src/registry.ts and queue.ts
- autobuild/reports/TS6CS01.review.md to TS6CS04.review.md
- packages/db/test/multi.ts (header, `multiEnv`, `createMultiTenant`); packages/jobs/test/worker-lanes.test.ts (its helpers)

## Owns

- packages/jobs/test/lanes-multi.test.ts (new); repairs in the files TS6CS01 to TS6CS04 own

## Do not change

- anything TS6A or another track brought: a fault there goes into the report under `Deviations:`
- packages/db/test/contract/**, migrations, autobuild/** except your report

## Done when

- `node autobuild/steps/ts6c-checks.mjs merged` and `names` were run, and every miss of `names` has its line in the report
- `cases` passes for TS6CS01, TS6CS02, TS6CS03, TS6CS05, and TS6CS04 if it was built
- `pnpm db:migrate --target multi` exits 0 twice; `node tools/checks/frozen.mjs` exits 0
- the report has the common lines, `Names compared:` and `Plan changes needed:`, with `Verify: exit 0` among them

The gate also runs `pnpm kpi:k1 --gate`.

## Out of scope

- Every new behaviour of TS6CS06 to TS6CS12.

## For the reviewer

- Pick five names of the later briefs that `names` does not hold and check them against the code. A wrong name missed here costs a step.
