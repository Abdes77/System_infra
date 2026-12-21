# Plan review of track T11E

Two rounds. No agent ran on Fable (owner, 9 December 2026; chain B, 18 December 2026): the
completeness and architecture critic, which the chain gives to Fable, ran on Opus at high and is
owed to Fable (`autobuild/FABLE_OWED.md`).

- **Round 1:** three read-only critics, all on Opus at high. C = completeness and architecture
  (in place of Fable), S = step design, K = model, effort and cost.
- **Round 2:** one critic on Opus at high (R), checking that round 1 was applied.

The planning agent (Opus, high) applied the findings; `node autobuild/ab.mjs validate` reports
valid, 12 steps, 0 errors. Every change is also a "T11E plan" / "T11E plan review" line in
`docs/DECISIONS.md`.

Measured before planning round 2 (this branch with main merged, no T11E code): `pnpm verify`
exit 0, 975 s wall (1,064 files, 35,856 tests, 4 CPUs): 25 s under the 1,000 s gate.

## Round 1

| Finding | Verdict | What was done |
| --- | --- | --- |
| K1 MUST `models` listed fable, so ab.mjs's ladder would start Fable on attempts 3–4 and review 3 | applied | `models` = haiku, sonnet, opus; ladder and third reviewer top out at Opus high. |
| K2/S1/S2/K3 MUST verify headroom; `durations` measured only test bodies; T11ES05/05b had none | applied | `durations` now times a real run of the track's new non-slow files (≤45 s together, <20 s each) in every build step; multi-tenant scenarios moved to `*.slow.test.ts` run by the step's own checks with `ERP_SLOW_TESTS=1`. |
| C1/S3 MUST cron answer gains `rollouts`; default tick would run over the shared DB in other tests | applied | T11ES01b owns the one allowed edit (`rolloutTick: false`, `rollouts: null`) in the listed cron-route tests (incl. K1 `dispatch-role.test.ts`, DECISIONS line); contract §9 rule. |
| C2/S8 MUST isolation case 1 contradicted planning and walked the shared DB | applied | No target row for a tenant not pinned to the template; case 1 uses `tenantIds: [A, B, C]`; no shared-DB walk in tests. |
| S4/K8 MUST no room in the acceptance budget for `kpi:rollout` | applied | T11ES05b: extras cap full (16,200 s); room taken from measured suites (≥1.5× margin, minPassed untouched, DECISIONS line); wall-time target ~600 s. |
| S5 MUST rollback test told to import local helpers of a protected file | applied | Own setup in the rollouts tests; `upgrades.test.ts` untouched. |
| K4/S12/C9 MUST/SHOULD T11ES06 unreviewed but could edit lease code | applied | T11ES06 opus high with an opus-high review of the source diff. |
| K5 MUST T11ES06 ran `test:e2e` to no purpose | applied | Removed (e2e has `FLEET_TICKS=off`, no screen changes); T11ES07 and closing run it. |
| K6 T11ES06 effort | applied | high. |
| K7/C9 T11ES05b review under-provisioned | applied | opus high; `kept` covers the lease/plan/wave modules. |
| K9 T11ES07 reran proven tests | applied | Reruns dropped; accept, floor, KF3, frozen/e2e-gate/findings kept. |
| K10/S13 T11ES01 (and T11ES02) too large | applied | Split into T11ES01 / T11ES01b and T11ES02a / T11ES02. |
| K11 Fable-owed list inconsistent | applied | Owed: T11ES04, T11ES05 (and this plan critic); T11ES02b keeps an independent Opus-high review. |
| C3 recheck could mark an upgraded tenant failed | applied | Counts an upgrade by pins at the target version (tightened in round 2). |
| C4 `applying` targets of paused/cancelled rollouts never resolved | applied | Leased for the recheck only; test. |
| C5 shared `planTenantUpgrade` could change `upgrades.plan` | applied | Returns parts; each caller composes; `upgrades.plan` byte-identical. |
| C6/S9 `rollout_paused` alert reconciled across test files | applied | `rolloutIds` in `EvaluateRulesOptions` and `scopeOf` (additions only). |
| C7 KF3 seed pinned nothing to the KPI template | applied | Seed option pins tenants, configuration and health snapshots. |
| C8 worker wiring contradictory | applied | Second `startFleetTicks` loop; `withFleetTicks` takes a list; both off under `FLEET_TICKS=off`. |
| C10 audit targets | applied | `targetOf` checks `rolloutId`/`changeSetId` first; creates record the new id; tested for all eight writes. |
| S6 concurrent rollback | applied | Claims the rollout lease first; `Promise.all` test. |
| S7 `STAFF_FEATURE` not importable | applied | Exported from `packages/server/src/index.ts`. |
| S10 `kept` broke on mid-run merges of main | applied | Diffs against the step commit with main merged. |
| S11 T11ES05b depended on K1 needlessly | applied | Depends on T11ES02b only. |
| S14 SPEC outline stale | applied | Run copy of SPEC.md matches plan.json; plan.json wins. |
| S1 (hold the track until TVSP2 if verify > 970 s) | not applied | Owner rule 18 Dec 2026: no pause for a time limit; a timed-out gate is re-run once; limits unchanged. |

## Round 2

| Finding | Verdict | What was done |
| --- | --- | --- |
| R1 MUST recheck could count an old, rolled-back upgrade as applied | applied | Only an upgrade version created at or after the target's `planned_at`; new `waves.test.ts` case. |
| R2 `fleet/stack.slow.test.ts` edited but never run | applied | Added to T11ES01b's slow check (timeout 1,200 s). |
| R3 T11ES06 scenario ran the real fleet tick and an unrestricted selector | applied | `fleetTick: false`; selectors list the file's thirteen tenants. |
| R4 stale sentence in T11ES06 | applied | Fixed. |
| R5 rollback claim excluded `done` | applied | One claim statement on paused/done/cancelled with a free lease; re-read gives `rollout_running` / `rollout_busy`. |
| R6 planning cursor could skip candidates on a cut-off page | applied | Cursor moves only past contiguous written outcomes; `pageSize` option for tests. |

## Validator warning

The last step (T11ES08) is kind `docs`, not `accept`. Kept on purpose: CHAIN.md step 3 puts the
acceptance run first and the refresh of the documents after it (as T11D did); T11ES08 changes
documents only and its gate still runs the document checks.
