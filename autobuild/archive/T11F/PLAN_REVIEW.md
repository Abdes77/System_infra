# Plan review notes, track T11F

Written by the planning agent (19 December 2026). The choices behind the plan are the
`- T11F plan:` lines at the end of `docs/DECISIONS.md` (round 1 adds `- T11F plan, review round 1:`
lines).

## Critics

Three read-only critics reviewed the plan in round 1 (no Fable, owner 9 December 2026):

- completeness and architecture: opus at high, in place of fable;
- step design: opus at high;
- model, effort and cost: opus at high.

## Round 1

### Completeness and architecture

- A1 (MUST, cleanup when an operation ends outside its runner): applied (T11FS04: `{ run, cleanup }`, checkpoint matches `state = 'running'`, cancel and 5 failures run cleanup; T11FS07, T11FS08 fill the export's cleanup).
- A2 (MUST, explicit registration lists): applied (T11FS04 creates `lifecycle/index.ts` with the three lists; each later step owns its line). The "every kind has a runner" test is written by T11FS07, the first step at which both kinds exist (a test in T11FS04 would fail until then).
- A3 (MUST, staff cancel and extension of an automatic deletion): applied (T11FS06: a staff cancel holds until the next closing; `extended` cancel does not hold; tests).
- A4 (MUST, the 7-day notice always before the deletion): applied (T11FS06: `not_before = max(deleteAt, notice + 7 days)`, late sends move it, `check` waits for the notice or `no_billing_user`, null `closed_at`).
- A5 (SHOULD, `closed_at` on closing): applied (T11FS06 owns `procedures/tenants.ts`; reopening planted with SQL in the test).
- A6 (SHOULD, audit rows written after retain): applied (T11FS05: audit tables purged last, "retain tail" file, test).
- A7 (SHOULD, staff deletion while an automatic one waits): applied (T11FS05 takes the queued operation over).
- A8 (MUST, failed archive runs and deletions in progress): applied (T11FS09: `--retry-archive`, run stays `copied` while a tenant's deletion is open).
- A9 (MUST, Neon wait longer than a slice): applied (T11FS08: per-call wait limit, keeps a not-ready branch, `{ more: true }`, mock test with several `init` reads).
- A10 (MUST, reuse): applied (T11FS03 extracts the token helper of the files store; T11FS05 moves `jsonText`/`jsonLines` and owns `writeRetainedFile`, used by T11FS09; archive lease from T11FS04 or `takeLease`).
- A11 (SHOULD, alert rules on `datedPartsReport`): applied (T11FS11).
- A12 (SHOULD, hourly slots and archive cadence): applied (T11FS04 one slot per hourly part, per-tick parts, lease released per slice, oldest checkpoint first; T11FS09 archive slice per tick).
- A13 (MUST, no owner work for the Neon key; bucket rules; credential names): applied (T11FS17 HUMAN_TODO wording; T11FS03 reads `VANYRE_AWS_*`).
- A14 (SHOULD, no 2001 part in the shared test database during verify): applied (T11FS12 case 4 points to the scratch-database test; T11FS13 prefers a scratch database and otherwise runs only in its own check with a `finally`).
- A15 (SHOULD, detach lock timeout): applied, merged with S8 (T11FS02: part lock first, parent lock 150 ms, up to 3 tries, run stays `copied`).

### Step design

- S1 (MUST, archive test leaves rows in the shared database): applied (T11FS09: own database-id label, `afterAll` clean-up, unconfigured ids ignored, gate check that no `archive_runs` row is left).
- S2 (MUST, S3 packages not a dependency of server-admin; exports): applied (T11FS03 owns `packages/server-admin/package.json`, `pnpm-lock.yaml`, `packages/server/src/adapters/index.ts`).
- S3 (MUST, `at` required in `RestoreSourceOpenInput`): applied (T11FS08 owns `source.ts`, `at` optional; platform database behaviour stated).
- S4 (MUST, verify time): applied (a `.tmp/verify/vitest.json` budget per step; heavy cases in `*.slow.test.ts` under `lifecycle:slow`; track-wide 130 s).
- S5 (MUST, split T11FS15): applied (T11FS15a measure, T11FS15b suites and room, KL4 fallback with `--full`).
- S6 (MUST, accept:run timeout): applied, merged with C8 (10,800 s; T11FS15b checks the list sums to at most 9,800 s).
- S7 (SHOULD, T11FS02 depends on T11FS01): applied.
- S8 (SHOULD, lock upgrade in the drop): applied, merged with A15; T11FS14 also times an audit-list request during the drop (recorded).
- S9 (SHOULD, duplicated isolation cases): applied (T11FS01 writes cases 1 to 3 in `packages/server/test/isolation/lifecycle.test.ts`; T11FS12 adds 4 to 9).
- S10 (SHOULD, 2001 part during parallel files): applied, merged with A14.
- S11 (SHOULD, worker timer): applied (a second `startFleetTicks` handle, one combined stop handle).
- S12 (SHOULD, T11FS10 must keep recorded deviations): applied (listed in the brief).
- S13 (SHOULD, wrong design line references): applied (design sections cited by name only).
- S14 (SHOULD, protect the staff matrix in T11FS06, name `procedures.test.ts`): applied.
- S15 (SHOULD, T11FS11 depends on T11FS07, T11FS08; rehearse:restore time): applied (T11FS07 gate check: at most 90 s, aim about 80 s).

### Model, effort and cost

- C1 (MUST, review of T11FS13): applied (opus high, independent, also reads T11FS11's diff).
- C2 (MUST, T11FS14 must not fix product code unreviewed): applied (protects `packages`, `apps`, `templates`; a defect ends BLOCKED).
- C3 (SHOULD, T11FS15 protect product code): applied (T11FS15a and T11FS15b).
- C4 (MUST, kpi:lifecycle run twice in one attempt): applied: T11FS15a runs it once; T11FS15b's `accept:run --only kpi:lifecycle,lifecycle:slow` runs it again in a separate step on purpose, because it proves the suite fits its new timeout.
- C5 (MUST, timeouts against the budget; order; BLOCKED if no fit): applied (T11FS15a measures, T11FS15b sets 1.5x and lowers others; BLOCKED with numbers if it cannot fit; T11FS15a check 5,400 s).
- C6 (MUST, missed KL target): applied (one confirming rerun, readings, `STATUS: BLOCKED`, in T11FS14, T11FS15a, T11FS15b).
- C7 (SHOULD, drop the accept builder's extra kpi:lifecycle run; k3-ready after accept:run): applied.
- C8 (SHOULD, accept:run timeout from the suites' sum): applied, merged with S6.
- C9 (SHOULD, step timeouts): applied (K1 600 s, e2e 3,000 s, `rehearse:logs` 400 s, at least 1.5x its last measured share of `kpi:logs`, 230 s).
- C10 (SHOULD, T11FS04 review opus high): applied.
- C11 (SHOULD, review briefs list the cases to find tests for): applied (T11FS01, T11FS02, T11FS04, T11FS05, T11FS06, T11FS09).
- C12 (SHOULD, sonnet medium for T11FS11 and T11FS17): applied.

No finding is left unapplied.

## Warnings of `node autobuild/ab.mjs validate`

- "the last step should be kind accept": the documents step T11FS17 comes after the acceptance step
  T11FS16 on purpose (the spec's order: the acceptance run, then the documents refresh of Q11.90,
  which reports the acceptance readings). T11FS17 changes no code, so nothing it does can change a
  reading.

## Where the plan departs from the spec, and why

- Reuse: `snapshotTenantDb(tenantId, override)` and `closeSnapshot` (TRST1), `neonSource` (TRST1),
  the files store's link tokens and S3 set-up (T03), the fleet tick's timer and cursors (T11D),
  `datedPartsReport` (T11A) are reused; nothing duplicates them (`autobuild/CHAIN.md` "Reuse before port").
- The archive drop is an owner run (`dropArchivedPartOn`, `pnpm db:parts`), not
  `tenant_fn.dated_part_drop`: tenancy §1.7 as T11A left it forbids a part drop through a function
  an app role may execute; no migration 1136; `archive_runs` gains the state `copied`.
- `tenants.delete` and `tenants.export` finish small tenants in the request (8 s), so the existing
  screens and their browser test keep working with no new UI.
- KL3 is gated on a 100,000-record deletion tenant (500,000 with `--full`) to fit the time budget;
  KL4 may fall back to 500,000 records at the gate under the same rule if no room can be made.
- No Fable anywhere: the six independent reviews the spec gave to Fable run on opus at high and are
  listed as owed; T11FS04 and T11FS13 also get opus-high reviews.
- Steps: 18 instead of 15 (spec T11FS01 split in two; the measurement step split into the
  rehearsal T11FS14, the KPI command T11FS15a and the suites T11FS15b).
