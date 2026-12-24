# TS7B: hand-over, 24 December 2026

The account that built this track pauses until Tuesday 29 December 2026, 16:00 UTC. Nothing is half done in the tree; every step (21 of 21) is built, reviewed and archived here.

## Where it stands

- Pull request 192, branch `claude/final-build-ts7b`. The code that was tested is `df2c7eac8`; it holds `main` `cc463122`. Commits after it change only documents and readings.
- Not in the lane yet when this was written: the chain session puts it there.

## Measured on df2c7eac8

- K1 0 leaks of 3,421 (205 s); K2 19,594 of 19,594; K4 0 failed of 5,110 requests. GitHub on `df2c7eac8`: static, both other test jobs and the three browser jobs green; `tests (2)` red on one test, `packages/server/test/inbox/ai/kpi.test.ts` KINB9 ("expected [] to have a length of 10"), 23,274 passed. That test is unstable on `main` too (its own run 50939730069; FINDINGS: T13F, TADF-close-1, TIMPD1-F4, T09E-F2) and passed alone here (20 s). The push of this file starts a new run: that one counts.
- One merge earlier (`1eebd4622`, `main` `70fff32f`): full `pnpm verify` 84,393 passed, 0 failed; browser suite 191 passed.
- Two merges earlier (`main` `9139aec1`, step TS7BS18): K3, K5, K6, K7, the PWA suite, the slow standby tests.

## Not done

- No independent review of the last small merge (`main` `cc463122`; no conflict in product code). In `packages/server/src/auth/instance.ts` git joined `main`'s `sameCodeRefusal` and this track's handling of a lost connection at an invitation without a conflict: look at it when `main` is merged at the head of the lane.
- The fourth security review (`reports/TS7B-security-review-4.md`) had 25 minutes: nothing above low, but no rule was taken out on trial.
- Nothing hosted (Vercel, Neon, DNS), nothing with TS6B.

## What the next session does

1. At the head of the lane: merge `main`, by the rules of `autobuild/CHAIN.md` and what the reports `TS7B-merge-main-1.md` to `-3.md` checked: every new client pool, loop over tenants or databases, way to sign in, open webhook route and one-region assumption. `node tools/checks/region-sweeps.mjs` and `packages/server/test/isolation/regions.test.ts` say most of it. Tell TS6B the new head.
2. Before the release: the read-only query of docs/HUMAN_TODO.md 9.TS7B-4 shows no region but `eu`.
3. After the merge: TS6B joins by `autobuild/specs/TS7B-JOIN.md` (J1, J2). North America stays closed until every name in `OPENING_WAITS_FOR` (tools/regions/set.mjs) is gone. TS7B-F2 (Meta's webhook) and TS7B-F4 (staff deletion and export) have no track yet; TS7B-F7 is `main`'s own, low.

## Traps

- **A local database that applied `3112_tenants_region_idx.sql` before `b0cfd45f7`** refuses to migrate (`MigrationChangedError`): `main` now asks for `if not exists` there. Once per local platform database: `delete from meta.schema_migrations where kind = 'platform' and name = '3112_tenants_region_idx.sql'`, then `pnpm db:migrate`. No hosted database has it.
- A step report's line `Verify: exit 0 …` must start its line; the gate of `ab.mjs` does not see an indented one, and the next attempt deletes the report.
- The acceptance suites have no room left under the core cap (12,600 of 12,600 s).
