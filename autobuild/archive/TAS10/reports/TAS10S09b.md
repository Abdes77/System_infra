STATUS: DONE

TAS10S09b "Acceptance". The readings were taken on commit `68843ad3d`. No code changed; every target read here is met.

Missed: none

## Readings

Before (branch start): K5 `value` 6.11 (s); K6 `value` navP95Ms 80.3, shellKb 319.71; K7 `value` 100.
From `git show $(git merge-base HEAD origin/main):autobuild/kpi.json`, merge base `dac7efae5`.

`SCREENS_KPI=1 pnpm test packages/server/test/assistant/screens.test.ts`: exit 0, `Test Files 1 passed (1)`, `Tests 316 passed (316)`:

    TAS10 KPI hidden: screens=5000 roles=6 leaks=0 differences=0 hidden_sorts=0 free_texts=0
    TAS10 KPI time: check_p95=1.7ms probe_p95=33.5ms blocks=12

| Command (one at a time, each exit 0) | Branch start | Now | Target |
| --- | --- | --- | --- |
| `pnpm kpi:k5 --gate` | 6.11 s | signup 7.16 s, provisioning 1.38 s | <= 60 s, <= 5 s: met |
| `pnpm kpi:k6 --gate`, shell | 319.71 kB | 313.82 kB gzip | not above 319.71, <= 350: met |
| `pnpm kpi:k6 --gate`, navigation p95 | 80.3 ms | 69 ms | <= 150 ms: met |
| `pnpm kpi:k7 --gate` | 100 | 100 % (69 of 69 fixture cases open, 0 fail) | unchanged: met |

Own growth: 365 bytes (from TAS10S09a: what this track's own code adds to the shell, apart from what the repair saved;
the shell is below the branch start because of the repair's chunk group). TAS10S09a read 313.81 kB; this reading is 313.82 kB.
The K5 time differs from the branch start's on another run; it is judged against its target.

## Done when

- The readings: above.
- The two rows: `node tools/checks/kpi-log.mjs KTAS10A` -> `kpi-log ok: row for KTAS10A`; `... KTAS10B` -> `kpi-log ok: row for KTAS10B`.
- The line in `docs/DECISIONS.md`: the `- TAS10S09: ...` line under `## Final build, track TAS10` now begins `- TAS10S09b: `
  (same text, no second line). The shell exception does not apply, so there is no further line.
- Processes: the commands ran in the foreground and ended; a `ps` search for vite, playwright, chromium and server
  processes afterwards found none. PostgreSQL stays up, as the environment expects.
- `docs/KPI_LOG.md` also got the K5 row (step S066) and the K6 row (step S081) that the commands write themselves;
  `autobuild/kpi.json` was written by them. `autobuild/state.json` was already changed when the step began; not touched.

Not run, as the brief says: `pnpm accept:run`, `pnpm verify`, `pnpm kpi:k1`, `pnpm kpi:k2`, `pnpm test:e2e`.
`prettier --check` warns on `docs/KPI_LOG.md` and `docs/DECISIONS.md`, as it already does on both at HEAD.

Deploy: nothing
(`git diff --stat origin/main...HEAD`: no migration or online step, no start-up check; the only new line in `.env.example`
is `SCREENS_KPI=`, read by tests only.)

Deleted files: none. `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild'` prints nothing.

## For the closing merge:

Lines for `autobuild/UI_DEFERRED.md`:
- track TAS10, step TAS10S05: the look of a made screen, its title and its actions (keep, share); procedure `screens.check`.
- track TAS10, step TAS10S06: the place where the app shows a made screen; it asks `screens.check` first and draws the answer
  with `<AnswerScreen>`, inside a `Suspense`, also saying when something was removed (`removed`) or nothing is left
  (`screen: null`).
- track TAS10, step TAS10S06: the actions "Keep" and "Share" beside a screen; their procedures do not exist yet.

TAS8: add the row `screens.check` = `read` (grounds none) to `packages/server/src/assistant/rules/screens.ts` when TAS8 is in
`main`. It is not in `origin/main` as fetched in this step (no `packages/server/src/assistant/` there).

Independent review (TAS10S08): `Verdict: ships`.

Files where a conflict with TAS8 or TAS9 is expected, "keep both sides, keys in the order of `features.ts`":
`packages/config/src/features.ts`, `packages/api-contract/src/contract/index.ts`,
`packages/api-contract/test/contract.test.ts` (the ordered list and the title), `packages/server/src/procedures/index.ts`,
`packages/server/src/testing.ts`, `packages/server/test/billing/support.ts`,
`packages/server/test/billing-stage/matrix.test.ts` (`reads`), `docs/ARCHITECTURE.md` (section 10 and the new last sections),
`docs/HOWTO.md`, `docs/DECISIONS.md`, `apps/client/vite.config.ts` (the group of TAS10S09a).

Rule 14: nothing searched or needed; the step only takes readings and writes rows. No package, nothing copied.
Reuse: the existing screens test, `pnpm kpi:k5`, `kpi:k6`, `kpi:k7` and `tools/checks/kpi-log.mjs`.

Deviations: none.

Skipped: none.
