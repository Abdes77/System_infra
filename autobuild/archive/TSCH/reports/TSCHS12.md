STATUS: DONE

# TSCHS12: independent review of the whole TSCH track

Reviewer: Opus at high, a fresh agent that saw none of the work. The Fable second look is still owed (row appended to `autobuild/FABLE_OWED.md`). I did not read `autobuild/reports/**`.

## Done when

- `pnpm verify`: exit 0. Log tail: `Test Files 906 passed | 18 skipped (924)`, `Tests 32754 passed | 31 skipped`, `verify: ok in 604.3 s`. The first run failed `pnpm lint` on the import order of my new test. I fixed it with `biome check --write` and ran verify again in full; that second run is the one quoted.
- `node tools/checks/findings.mjs --closed TSCHS12`: `findings ok: every finding of TSCHS12 is closed by its test`.
- `--schema`: `findings ok: docs/security/findings.json, docs/security/findings.lock.json and docs/THREAT_MODEL.md agree`.
- `--report`: `findings ok: docs/BUILD_REPORT.md tells what docs/security/findings.json says`. This ran after `--report --write`, which rewrote the Security line to 29 findings, 23 closed, and added the F-33 row.
- `pnpm test packages/server/test/isolation/schedule.test.ts packages/server/test/schedule packages/permissions/test/matrix/part-37.test.ts`: `Test Files 12 passed (12)`, `Tests 184 passed (184)`.
- `pnpm kpi:k1 --gate` (run in the background): `K1: 0 leaks (1573 cases, 0 failed; tenant tables covered 68 of 68; tenant procedures covered 140 of 140; tenant jobs covered 34 of 34)`, exit 0.

## Spot-checks of TSCHS11 (it had no reviewer)

For each case I broke the line it guards, ran the case, then put the file back from a copy kept in the scratchpad. `git diff` afterwards showed the code unchanged.

- **Case 1** guards `routes/schedule-hooks.ts` `if (rawBody === null || link === null || !proven) return unauthorized();`. With `!proven` removed, cases 1, 2, 3, 4 and 6 fail. Restored.
- **Case 2** guards the same `!proven` refusal, with `findLink` opening the key of the link the route names. It fails under that change. Restored.
- **Case 5** guards `applyCalendlyDelivery(link.tenantId, delivery)`: the tenant comes from the route, never from the host.
  - My first change took the tenant from `c.req.header('host')`. That header is empty for a fetch `Request`, so the change did nothing and the case passed.
  - My second change took it from `resolve_host(new URL(c.req.url).host)`. The case fails (`...erp.test: in A: expected [] to have a length of 1`). Restored. The case does test what its title says.
- **Case 7** guards two lines:
  - `procedures/schedule.ts` `book` passes `store: t.store`. Swapping in the schedule's system store makes it fail.
  - `book.ts` `finish` releases the hold (`changeHold(..., 'schedule.release', ...)`) when the store refuses. Removing that release makes it fail.
  - Both restored.
- **Case 8** guards `holds.ts` `writeHold`, the `LOCK` and then the `OVERLAP` refusal.
  - Removing the `if (clash.length > 0) return { refused: 'schedule_slot_taken' }` line makes it fail.
  - Removing `for update` from `LOCK` also makes it fail: the harness never sees the waiters and gives up after 10 s.
  - Both restored.
- **Separate connections at once:**
  - Case 8: `underLock` takes the settings row lock on its own `migrator` connection and lets go only once `pg_locks` shows all 5 `schedule.book` calls waiting. So they run on separate connections, all past the slot check, at the same time.
  - KS2 (`book.test.ts`): 100 `bookSlot` calls through `getTenantDb`'s pool. It fails both without the overlap refusal and without `for update`, so the race really happens.
- **`part-37-oracle.ts`** is written from the spec: `expectedOutcome` hard-codes the CRM role design (admin everything; sales reads, creates and writes its own; viewer reads). It does not read `roles.json`; only the test reads the template and compares.

## The nine points

1. **Route map** (`3722_schedule_hook_routes.sql`, `platform-api.ts`, `schedule/calendly.ts`, `tenant.schedule_calendly`):
   - The key is `(kind, external_id)`, so a route key has one tenant.
   - `schedule_route_claim` inserts with `on conflict do nothing` and raises `ROUTE_TAKEN` unless the same tenant and connection already hold the key. Release deletes only the named tenant's row.
   - `connectCalendly` claims the route right after making a server-side random key, before any call. Every failure after the claim is inside the `try` that releases the route, and also deletes the subscription once one exists. A concurrent connect of the same tenant loses on the row insert and cleans up the same way.
   - Tenant deletion removes the routes; restore keeps them.
   - No defect.
2. **Verify, then write** (`routes/schedule-hooks.ts`):
   - Before the proof the route reads only `schedule_route_find`, the tenant's `tenant.schedule_calendly` row (route key and connection must match) and the box. It writes nothing.
   - Feature and tenant status, settings and binding (`scheduleRecords`) are read only after the proof.
   - Every refusal (unknown or malformed key, bad signature, too old, a box that does not open) checks a signature (against a dummy key when there is no real one) and answers the same `401`.
   - The signature covers the exact bytes: fatal UTF-8 decoding with the BOM kept. `timingSafeEqual` makes the comparison constant-time. The window is `Math.abs(...) > 180`, so it applies on both sides.
   - Residual timing (informational): a known key does one more tenant read than an unknown one. The status, body and headers are identical, and the 256-bit keys make this unexploitable. Not repaired.
3. **Signing key and token**:
   - The key is sealed for `[schedule_calendly, tenant, connection, route key]`. It is sent once, in the `webhook_subscribe` body, and named in `clean`.
   - `ConnectorCallInput.clean` joins `cleanSecrets`, which cleans answer headers and body, the call record's host and path, and the read output. Call records store no body.
   - Audit rows and events hold the connection id and a result code. Errors hold the operation and the call code. Log lines are scrubbed and replace the route key with `[key]`.
   - The token is only a `{{secret:token}}` placeholder.
   - Attack case 12 checks all of this. No defect.
4. **System store**: Among the schedule files, only `schedule/records.ts` imports `@erp/records/system` (the allow list agrees). `restrictStore` refuses every type id that is not bound, on all nine methods, and copies the query with the checked id. The inbox's `restrictStore` and `by-keys.ts` are a line-for-line extraction of `main`'s `inbox/binding.ts` and `inbox/records.ts`, with the same table, action, kind and codes, so the inbox behaves as before. Procedures never build a system store. No defect.
5. **Slot race**:
   - Every insert or time move of a live hold goes through `writeHold`, which takes `LOCK` (`for update` on settings) before its overlap and day queries, in the caller's transaction.
   - The other writers only change state: `setHoldState` (to cancelled, or held to confirmed) and the sweep's confirm, cancel and delete. The sweep takes the same lock first. There is no other writer.
   - A store refusal releases the hold.
   - The command index is `nulls not distinct`, and `holdOfCommand` uses `is not distinct from`, so the system books once.
   - **Defect F-33 (low), repaired here:** a refused book sent again after more than 10 minutes moves its old hold back to `held`. The sweep aged `held` holds from `created_at`, so a sweep run between that hold and the record deleted the hold of a booking being made. The record was written without a hold, and its time was free again.
6. **Procedures**:
   - The member procedures (`slots`, `book`, `cancel`, `bookings.upcoming`) use only `t.store`; `cancel` first checks the booking is readable.
   - The contract matches the code: the admin procedures need `schedule.core` and `customize`, `calendly.*` need `schedule.calendly` and `customize`, and the member procedures need `schedule.core` with no grant.
   - No defect.
7. **Jobs**: Both jobs use only `ctx.tenantId` and `ctx.db`, and every statement filters on `tenant_id`. Rule 3 cancels a confirmed hold only when its record is cancelled, or missing and older than 10 minutes. The one way the sweep removed a live booking's hold was F-33, now repaired.
8. **Role rights**: For admin, sales and viewer, the rules on `schedule_booking` (id `...037201`) are exactly equal to those on `task` (`...000104`), including sales' `when` `ownerId = user.id` on update and delete. No `fields` map on the booking for any role. The diff under `templates/` touches only `roles.json` and `schedule_booking.json`, which holds the record type and its 11 fields: no page, navigation or layout. No defect.
9. **Reuse**: No duplicate implementation; I record no MUST.
   - `packages/scheduling/src/time.ts` is built on `@erp/formula/dates` (`fromLocal`, `localParts`, `addDays`, `weekday`, `isTimeZone`).
   - The HMAC check is `verifyWebhookSignature`.
   - Calls go through `callConnector` and the gate.
   - The binding is the shared `binding/by-keys.ts`.
   - The jobs use `defineJob` and `defineSchedule`.

## Repair

- **Fix:** `packages/server/src/schedule/sweep.ts`. A `held` hold's age is now counted from `updated_at`, the moment it became `held` (insert or `writeHold` move), both in the read and in the re-checked `delete`. Confirmed holds keep `created_at`, because the sweep's own recheck mark moves their `updated_at`.
- **Tests** (`packages/server/test/schedule/sweep.test.ts`, two cases named `F-33: ...`). Both fail with the TSCHS11 `sweep.ts` and pass with the fix:
  - A book refused by the store, then sent again 20 minutes later, with the sweep run inside the store's `create`: one confirmed hold of the booking is left. Before the fix: `expected [] to deeply equal [[id,'confirmed']]`.
  - A hold made an hour ago but held again a minute ago is not deleted. Before the fix: `expected undefined to be 'held'`.
- **Records:**
  - `docs/security/findings.json` F-33: low, `step` TSCHS12, `closedBy` the test file.
  - `findings.lock.json`: the same step.
  - `docs/BUILD_REPORT.md`: rewritten by `--report --write` only.
  - `docs/DECISIONS.md`: one line.
  - `autobuild/FABLE_OWED.md`: one row.

Deviations: none. No TSCHS11 attack or matrix case was changed, and no frozen file was touched.

Skipped: none. No live check belongs to this step, and no finding is left open, so there is no `docs/HUMAN_TODO.md` item.

Search for existing code (rule 14): none needed; this step is a review and a sweep repair, with nothing generic to look for.

UI deferred: none.

## Observations, low, not repaired (deliberate design or negligible)

- A `held` hold whose record is cancelled is left `held`, which keeps its time busy. The TSCHS08 decision says so. It can only happen if the record is cancelled through `records.update` inside the moment between hold and confirm, or after a crash.
- A replayed refused command takes its old span again after only the overlap and day checks, not the lead-time or opening-hours checks.
- `calendly-sync.ts` does not clean the subscription id from the call record paths of `webhook_get` and `webhook_delete`, which `calendly.ts` does clean. The subscription URI is not a credential.

## For the chain session:

- A tenant restore (part 38) classifies `tenant.schedule_holds` as `restore`. A restore therefore rewrites holds outside `writeHold`, while `tenant.schedule_calendly` and the Calendly bookings keep running. Worth a look when part 38's restore rules are next reviewed; this is not a TSCH runtime path.
