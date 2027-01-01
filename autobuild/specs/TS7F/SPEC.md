# Spec of track TS7F: across regions (moving a tenant with its files; export and deletion per region)

Part 31 of `docs/plan/BUILD_ORDER.md` (groups that wait for a trigger), work group S7, North
American part, of `docs/plan/ROADMAP.md`. The design is `docs/design/part-31.md`, sections 2.31,
2.32, 4.6, 5.6. Step ids `TS7FS01` to `TS7FS08`. No migration, no online step. Branch
`claude/final-build-ts7f`.

Words as in the design; a *move* is part 30's (TS6D) copy of one tenant to another database.

## Where the track starts

Needs TS7E (regional copies, `regionSyncNow`, the marking trigger on `platform.tenants.region`),
TS6D (`pnpm db:move`, `registerMoveHook` with `crossRegion`, `preflight`, `beforeSwitch`,
`afterSwitch`, the cleaning phase, the `CROSS_REGION` refusal), T03 (`objectStore()`,
`tenant.file_objects` with `sha256`, `removeTenant`, the local folder stand-in) and T11F (the ops
store for exports and retained archives, the deletion phases and certificate). Through TS7E it
also has TS7B (`hostingFor(region)`, `appRegion()`). The planner compares every name here with
the code as merged; where a detail differs, the code wins and the step report says so.

## Requirements

- **Q31.80 Stores per region.** `objectStoreFor(region)` and `opsStoreFor(region)` (design 2.31,
  2.32): the suffixed variables, falling back to the unsuffixed ones for the deployment's own
  region; the local stand-ins `FILES_DIR_<REGION>` and the ops folder per region; `.env.example`
  lines. Every caller that acts on a tenant from outside its region (staff export, archive,
  deletion; the move hook) uses them with the tenant's database region.
- **Q31.81 The move hook.** `regions.cross` (`packages/server/src/regions/move-hook.ts`),
  registered by `tools/db/move.mjs`, with `crossRegion: true`: `preflight`, `beforeSwitch`
  (objects copied and read back against `sha256`; a difference fails the window and the move
  returns to `ready`), `afterSwitch` (hostnames moved between projects through `hostingFor`;
  `regionSyncNow` for the new region and `removed` for the old one), `afterCleanup` (old objects
  removed). The `afterCleanup` point is added to TS6D's hook interface and runner, called once
  after the source is emptied.
- **Q31.82 Export and deletion per region.** Exports, retained archives and deletion certificates
  of a tenant go to its region's ops store; deletion removes the tenant's objects in its region's
  bucket, detaches its hostnames from its region's project and sends `removed`; the certificate
  names the region.
- **Q31.83 Proof.** KRG8: `packages/server/test/regions/move.test.ts` on target `regions`: a tenant
  with files and a signed-in member moved from `main` (`eu`) to `na1` (`na`) with `--now`: 0
  objects differ, the member's session works on the same host now served by the North American
  process, the EU process answers `404` for the host, the EU's copy has no row of the tenant, and
  after the cleaning the EU folder holds none of its objects. KRG9:
  `packages/server/test/regions/lifecycle.test.ts`: export and deletion of a North American tenant
  write and remove only in the North American folders; another tenant's objects are untouched.
- **Q31.84 Isolation.** The cases of design 5.6 (`regions: …`); K1 0 leaks.
- **Q31.85 Documents.** Added lines only: `docs/RUNBOOK.md` ("Move a tenant to another region":
  the move command with the region, what the hook does, what to check), `docs/ARCHITECTURE.md`
  (files and ops stores per region; the move hook), `.env.example`, `docs/HUMAN_TODO.md` (the TS7F
  lines of design section 8), `docs/THREAT_MODEL.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KRG8 move across regions | 0 objects differing; nobody signed out; the old region refuses the host | `pnpm test packages/server/test/regions/move.test.ts` |
| KRG9 export and deletion per region | only the tenant's region's stores written and emptied | `pnpm test packages/server/test/regions/lifecycle.test.ts` |
| KDB5, KDB7 (part 30) | still pass with a move across regions | `pnpm kpi:move --gate` |
| K1 isolation | 0 leaks | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % (no case added) | `pnpm kpi:k2 --gate` |
| K3 to K7 | not worse than at the start | `pnpm kpi:k3` … `pnpm kpi:k7` |

## What changes for people using the app

A tenant moved to another region gets the move's notice and read-only window of part 30; its
files stay available; nobody signs out. Exports of North American tenants are kept in North
America.

## Frozen clauses changed

None expected. A needed change is recorded with `pnpm contract:record`, a `- CONTRACT` line and a
review, and named in the step report.

## Out of scope

- Running staff operations inside the region (a later improvement, design section 11).
- Buckets at hosts other than the object store's adapter supports.

## Decisions taken by default

- Objects are copied in the move's window, verified by their recorded hash, and the old copies
  removed only after the cleaning (design 2.31).
- Stores are chosen by the tenant's database region (`ca` has its own).
- The staff console keeps running exports and deletions from the EU; their output stays in the
  tenant's region (2.32).

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review by an agent that did
not see the work. No step builds on Fable. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TS7FS01 | Stores per region | build | `objectStoreFor`, `opsStoreFor`, stand-ins, callers switched; `packages/server/test/regions/stores.test.ts`. Proven by that test | sonnet, high | opus, medium | Q31.80 |
| TS7FS02 | The move hook | build | `move-hook.ts`, registration, `afterCleanup` in `packages/db/src/copy/hooks.ts` and `move.ts`; `move.test.ts` (KRG8). Proven by that test, `pnpm kpi:move --gate` | opus, high | fable, high | Q31.81, Q31.83 |
| TS7FS03 | Export and deletion per region | build | Part 11's export, archive and deletion paths by region; `lifecycle.test.ts` (KRG9). Proven by that test | opus, medium | opus, high | Q31.82, Q31.83 |
| TS7FS04 | Isolation cases and harden | harden | The cases of design 5.6; what the reviews left open; `docs/THREAT_MODEL.md` lines. The review reads the hook and the deletion path end to end. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | fable, high | Q31.84 |
| TS7FS05 | Acceptance: run and record | accept | The commands of "A track is finished when" (`autobuild/CHAIN.md`) and the KPI table through `pnpm accept:run` with the suite `regions-cross` added | sonnet, medium | none | all |
| TS7FS06 | Documents | docs | The added lines of Q31.85 | sonnet, medium | sonnet, medium | Q31.85 |

Order: TS7FS01, then TS7FS02 and TS7FS03 (independent), TS7FS04, TS7FS05, TS7FS06.

## Added on 29 December 2026 (TS7B is in main; finding TS7B-F4)

TS7B refuses what this track builds, so that nothing is lost without a word: `tenants.delete`, `tenants.export` and
their runners, `tenantRestore.*` answer `other_region` for a tenant of another region, and the automatic deletion takes
none. The track closes TS7B-F4 as a whole; the text of the finding holds the details. Beside Q31.80 to Q31.85:

- **Q31.86** Restore of one tenant (`tenantRestore.*`) for a tenant of another region.
- **Q31.87** The archive of the audit log older than 13 months (`archiveRuns`) and the retained copies go to the ops store
  of the tenant's region.
- **Q31.88** The address of a closed or deleted workspace leaves its region's hosting project
  (`hostingFor(region).remove`) **before** the platform rows go; a workspace that is opened again gets it back; a new
  workspace of the same name in `eu` takes the name off the other regions' projects first.
- **Q31.89** The two low points of the sixth security review of TS7B
  (`autobuild/archive/TS7B/reports/TS7B-security-review-6.md`, F1 and F2): a closed workspace of another region ends
  settling its payments, and `jobs:rebuild --staff` has a time limit for a database of another region that stays silent.
- At the end the refusals `other_region` go, but not where a region's store settings are missing: there deletion,
  export and restore stay refused. The automatic deletion takes these tenants again (`servedByStaffSql` in
  `packages/server-admin/src/lifecycle/auto.ts` is a filter, not a refusal). `TS7B-F4` leaves `OPENING_WAITS_FOR` in
  `tools/regions/set.mjs`.

Two steps more, before TS7FS04 (its review reads them too):

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TS7FS07 | Restore, archive, automatic deletion per region | build | The restore runners, `archiveRuns`, `auto.ts` by region, the refusals taken away; `packages/server/test/regions/restore.test.ts`: a North American tenant restored, its archive only in its own store, KRG9 with the automatic deletion | opus, high | opus, high | Q31.86, Q31.87 |
| TS7FS08 | Addresses, payments and the rebuild | build | `hostingFor` at closing, deletion, reopening and a name used again; the end of settling; the time limit of `jobs:rebuild --staff`; `packages/server/test/regions/addresses.test.ts` and a case for each of the two low points | opus, high | opus, high | Q31.88, Q31.89 |

Order: TS7FS01, then TS7FS02, TS7FS03, TS7FS07 and TS7FS08, then TS7FS04, TS7FS05, TS7FS06.
