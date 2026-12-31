# TS10BS28e · a part of the lifecycle tick counts its time from its own start

Found by the session after the review of TS10BS28d, which repaired the same mistake in `export.ts`.

## Outcome

`tick.ts` makes one context for all parts of a tick, so `ctx.now` is the time the tick began. `archive.ts` works out "now" as `ctx.now` and what `ctx.left()`
lost since its own first look, and takes that first look only after it has asked for the databases. What ran before it in the tick is missing. So the
lease it writes ends earlier than the minute it means, and `hold()`, which measures with the same clock, saves too late: another worker may take the run
over while this one takes its lease for young.

After this step every part gets the time at which it starts, and the archive slice's clock runs from before its first wait. The hour slot of the hourly
parts stays the one of the tick (one slot per hour, also when a tick runs over the full hour).

No month can be lost by the mistake: the review in `autobuild/reports/KEEPERARCHIVE.review.md` stopped workers past their lease before every call. It costs
work done twice and slices that end `lease_lost`.

## Read

- `packages/server-admin/src/lifecycle/tick.ts`: `startRun`, `runLifecycleTick`, `runPart`; `operations.ts`: `LifecyclePartContext`
- `packages/server-admin/src/lifecycle/archive.ts`: `createArchiveSlice` (`startLeft`, `at`, `hold`), `claimRun`
- every other part of the tick that uses `ctx.now`: which of them mean the start of the tick, and which mean now?
- `packages/server-admin/src/lifecycle/export.ts`, `run`: the repair of TS10BS28d; `test/lifecycle/{tick,archive,archive-keep}.test.ts`: how clocks are played

## Owns

- `packages/server-admin/src/lifecycle/{tick,archive}.ts`; the comment of `LifecyclePartContext` in `operations.ts`; another part only when it is wrong by
  the same mistake, named in the report
- tests in `packages/server-admin/test/lifecycle` (existing files: new cases only); lines `- TS10BS28e: ...` in the section of track TS10B in `docs/DECISIONS.md`

## Requirements

1. Red first, each of the three titles of the plan's check:
   - "a slice of the archive that starts late in a tick holds its run for the whole lease": the tick's clock has moved 40 s before the archive's part; the
     lease in the row ends 60 s after the claim.
   - "a worker of the archive that stood still before its claim saves before it writes": the wait is in the question for the databases.
   - "every part of a tick is given the time at which it starts": hourly parts and parts of every tick; the hour slot is the tick's.
2. The smallest change that does it. No new setting, no new write to the database.

No package search: the step is specific to this platform.

## Do not change

- Migrations, contracts, frozen test files, any existing assertion; nothing under `apps/`; `export.ts`, `ops-store.ts`, `retained.ts`.
- The repository is public: a fault of code in `origin/main` that stays open goes into your final message only.

## Done when

- `pnpm test packages/server-admin/test/lifecycle` passes with the three titles
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/ts10b-suites.mjs TS10BS28e` exits 0 (in the
  background with `timeout` 7200000; no code changes after it). No full `pnpm verify`: the session sees to it.

`pg_ctlcluster 16 main start` before any database command; leave no process of yours running.

## For the reviewer

Go through every use of `ctx.now` in the parts of the tick: is the start of the tick or the start of the part meant, and what changes for each?

## A refused command (chain F, 31 December 2026)

When the permission control refuses a command, do not make the same change by another way, not even when it looks harmless. Leave it out and go
on with what does not need it; when the step cannot be done without it, stop with `STATUS: BLOCKED`. Name the refused command and the reason given in
the report. The session decides.
