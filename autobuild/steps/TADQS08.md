# TADQS08 · Procedures

> TADS is not in `main` when this is written: paths of TADS come from its spec. TADQS07 corrects this brief before it is issued.

- Requirement: Q41.2306. Needs TADQS07 (TADS in `main`).

## Outcome

An admin of the tenant can start the reading, pick the location, see what was read and remove it; staff can only ask for a new read and see no facts. Nobody reaches another
tenant's connection, location or row.

## Read

- `autobuild/steps/TADQ-common.md`, sections 1 to 3; `autobuild/SPEC.md`, Q41.2306; the report of TADQS07 (`Names:`)
- TADS's `core.ts` on both sides, its rows in the matrix and its isolation inputs; `packages/server/src/tenant-admins.ts`; `packages/server/src/limits/hourly-slots.ts`
- the files of TADQS05 and TADQS06 in `P`; `docs/HOWTO.md`, "Set `effect` on a new procedure"

## Owns

- `packages/api-contract/src/contract/advertising/{business-profile,index}.ts`, `packages/server/src/procedures/advertising/{business-profile,index}.ts`
- `packages/api-contract-admin/src/advertising/{business-profile,index}.ts`, `packages/server-admin/src/procedures/advertising/{business-profile,index}.ts`
- `packages/server/src/advertising/business-profile/{store,read-job,clean-job,jobs,request,index}.ts`
- `packages/server/test/isolation-inputs/advertising-business-profile.ts`, the matrix file TADQS07 names
- `packages/server/test/advertising/business-profile/{procedures,clean-job}.test.ts`, `packages/server-admin/test/advertising/business-profile.test.ts`

## Do not change

- `packages/server/test/advertising/business-profile/cases/**`

## Interfaces and what is settled

- **First** the matrix rows and the isolation inputs, seen red, then the handlers. Five procedures as the spec's table; the key is `advertising.business_profile`, not `advertising.core`.
- `refresh`: only a connection of this tenant (`readConnection(db, id)`) of the kind `google_business`, else `NOT_FOUND`, the same for "is another tenant's", "is another kind" and "does not exist".
  `request.ts` holds it; this is the only place that makes the row. Another connection than before clears `location_id`, candidates, facts, `listed_at`, `read_at`, `tried_at`, `missing_at` and `error_code` in the same write, state `listing`. The same connection: `ready`,
  `failed` and `closed` stay as they are; `choose`, `lost` and `not_verified` become `listing` without a `location_id`. It sets `asked_at` and queues the job in the same transaction. It never touches `tried_at` of the same connection, so the hour of
  TADQ-common holds: asked at the 10th minute, the read comes at the 60th. A new sign-in ends the hour (C5). `remove` followed by `refresh` would go round it: more than 10 `refresh` an hour per tenant (`takeHourlySlot`) change nothing and answer the state.
- `choose`: the id must stand in `candidates.items` of the row, be verified, the row be in state `choose`, and the sign-in not be newer than `listed_at` (`signedInAgain`); else `not_listed`. It writes by `version` and `created_at`, sets `listing` with `location_id`,
  `tried_at` null, drops the candidates, queues the job. The answer never says whether an unknown id exists.
- `get`: facts and candidates only through `readFresh` (28 days, and not older than the sign-in), the cursor never; `facts` only in `ready`. Any member with the grant, no admin needed, as the table says. `readFresh` leaves the stored state, so between the 28th day and the next clean run `ready` without facts and `choose` without candidates are right answers: a test of each.
- **The clean job runs every 12 hours** (decided at the end of TADQS06, `docs/DECISIONS.md`). In `jobs.ts` its schedule gets an interval of its own, 43,200 seconds; the reading job stays daily. With one run a day, an open tenant whose runs fail for a whole day keeps its row until day 30, Google's limit;
  now a row that comes due goes by day 28.5, after one lost run by day 29, after a whole lost day by day 29.5. The comment in `jobs.ts` and `clean-job.ts` that says "daily", and the assertion `everySeconds: 86_400` in `clean-job.test.ts`, follow (the case of the plan changed, not the code's fault).
- `remove`: lock-exempt; also without a row `{ ok: true }`. It calls `forgetCopies({ db, actor, before: null })` of `copies.ts`: every entry of `PROFILE_COPIES` in one transaction, nothing written when nothing is there. No loop of its own.
- Staff `refresh`: sets `asked_at` and queues; no row: `NOT_FOUND`. The answer is `{ state }` and nothing else.
- The clock: `read-job.ts`, `clean-job.ts` and these handlers take the time from TADS's `adsNow()`.
- In your report, one line starting `For the screens:` and going on in the same line: what the screen of the profile must do and which procedures it calls (sign in, choosing among several profiles, the state of the read, when it was last read, what was deleted after 28 days, remove, how to remove the app at Google). Nothing is added to `autobuild/UI_DEFERRED.md`; the tracks TADU1 and TADU2 build the screens.
- The checks of migration 4195 (TADQS04): `ready` needs facts, `choose` candidates without a cursor, `closed` a location, `lost` none; facts stand only with a location, candidates only without one. So a state and what belongs to it change in one `update`, or the write is refused. `refresh` that makes a row `listing` also clears `missing_at`.
- From TADQS05: `refresh` and `choose` raise `version` in the same write as `asked_at` or the picked location, so that a reading run that is out writes nothing over them (a test with such a run). `ProfileChange` in `store.ts` does not hold `connectionId` and `askedAt` yet: add them there.

## Done when

- the clean job through its schedule (`syncSchedules`, `runSchedules`, `runJob`, injected times), with a row that misses its run by a moment: one lost run, and two in a row (a whole day): the row is gone before day 30, each time. Red with the interval at 86,400 seconds
- every case of step `TADQS08` runs with its id, each against the real API; a refusal writes nothing and queues nothing
- a run of the whole way: sign-in at the fake, `refresh`, job, `choose`, job, `get`, `remove`; staff see no fact in any answer, tenant and staff audit rows hold ids and codes only
- `node autobuild/steps/tadq-checks.mjs tests TADQS08 packages/server/test/advertising/business-profile packages/server/test/isolation packages/server/test/billing-stage packages/api-contract` exits 0
- `node autobuild/steps/tadq-checks.mjs tests - packages/server-admin/test/advertising packages/server-admin/test/gate` exits 0
- **gate:** `pnpm kpi:k2 --gate`
- `node autobuild/steps/tadq-checks.mjs scope TADQS08` exits 0; the report has `Rule 14:` and `Provides:`
- typecheck, lint and check pass; the full run ends with exit 0 and its line is in the report

## Out of scope

- A screen; a new permission; a procedure that takes an id Google did not list for this sign-in.
