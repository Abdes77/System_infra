# TFX1S04 · background/cron.test.ts made deterministic (it failed again after T02A's repair)

## Outcome

`packages/server/test/background/cron.test.ts` passes every time because what it races against is
found and removed (QFX1.1): the failure was made to show on the old code, the cause is named, and
the file passes 20 runs in a row while the server and database suites run beside it.

What is known: failed at T14P closing; repaired by T02A (a cursor per test file, commit f7c820b);
failed once more at T01A closing, so that repair did not remove every cause. No output was kept.
The file passes alone in about 4 s; it failed in full runs, where many files run in parallel on
the one test database `erp_test`.

**Leads to confirm, not to assume.** The route walks every tenant of the shared database while
other files create and purge tenants: a tenant created or purged during the walk; the walk's
`done`; the budget arithmetic of "two calls with a small budget together process every tenant
once" (`visits.length - seen <= 3`, `calls < 20`, the injected clock); the outbox delivery of
"a second call delivers nothing twice" (`drain: false`, the outbox of the test tenants, other
files' events).

**How.**

- **TK4 first.** Track TK4 changes the job worker and the outbox. Run `git fetch origin main`
  (read only), then `git log --oneline HEAD..origin/main -- packages/server/test/background packages/server/src/cron.ts packages/server/src/routes/cron.ts packages/jobs`.
  If `main` changed them, read the change, build on it where it is sound, and say in the report
  what `main` did. Do not merge `main` (the track session does).
- **Reproduce on the old code**, under load:
  `node autobuild/steps/tfx1-proof.mjs proof cron-old --runs 50 --load --exclude cron.test.ts -- pnpm test packages/server/test/background/cron.test.ts`.
  Record the command, runs, failures and the message.
- **Repair the cause**: scope what the test reads to what it owns (its tenants, its cursor, its
  events), the way T02A gave it its own cursor, or repair the route if the walk itself is wrong
  (a product bug, with a test). **Waiting in vitest:** await the promise or handle of the write
  itself (the commit's promise, the route's answer); if polling is truly unavoidable, use
  `vi.waitFor(fn)` or `expect.poll(fn)` with their defaults only (a 1 s ceiling), never with a
  number or an options object.
- Not allowed (the gate's guard refuses them in added lines): a longer limit, `setTimeout` or a
  sleep, `retry`, `skip`, `todo`, a `timeout:` option, a numeric limit argument, a vitest setting,
  dropping an assertion; in `src`, a sleep, a delay or a retry.
- Rule 14 of `autobuild/RULES.md`: no generic code is expected; add no dependency.

## Read

- `packages/server/test/background/cron.test.ts` (all)
- `packages/server/src/routes/cron.ts`, `packages/server/src/cron.ts`
- `packages/db/src/testing.ts`: `createTestTenant`, `purgeTenant` (lines 77 to 130)
- `autobuild/steps/tfx1-proof.mjs` lines 1 to 22 (how the proofs and guards work)

## Owns

- `packages/server/test/background/**`
- For a real product bug only: `packages/server/src/**`, `packages/jobs/**`, with a test
- `docs/DECISIONS.md`: lines `- TFX1S04: …` at the very end, only for a choice you made

## Do not change

- Config and environment files, `tools/**`, `autobuild/steps/tfx1-proof.mjs`; frozen contract
  files; migrations; `packages/db/**`, `packages/permissions/**`; the other flaky tests.

## Interfaces

- Consumes and keeps: `cronRoute`, `CRON_CURSOR`, `outboxJob`, `enqueueJob`; their signatures stay.
- Provides: for TFX1S08, in your report, one sentence on the cause and the repair.

## Done when

- `pnpm verify` exits 0.
- The failure was made to show on the old code (command, runs, failures, message in the report).
- `node autobuild/steps/tfx1-proof.mjs proof cron --load --exclude cron.test.ts -- pnpm test packages/server/test/background/cron.test.ts`
  prints `20 runs in a row passed under load`.
- `node autobuild/steps/tfx1-proof.mjs owned TFX1S04 && node autobuild/steps/tfx1-proof.mjs loosen TFX1S04 && node autobuild/steps/tfx1-proof.mjs kept TFX1S04` exits 0.
- The report has: what `main` did (or "nothing"), the reproduction, the cause, the change,
  product bug yes or no, the proof's summary line.

## For the reviewer

Put the old version of each changed file back (`git show HEAD^:<file> > <file>`), run the
reproduction and confirm it fails as the report says; restore (`git show HEAD:<file> > <file>`);
run the 20-run proof above once more.

## Out of scope

- The other tests of this track; any other flaky test (name it for the chain session).
