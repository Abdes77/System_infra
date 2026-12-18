STATUS: DONE

# TSCHS11: Hardening (the attack cases of Q37.39 and the part-37 permission matrix)

New files:
- `packages/server/test/isolation/schedule.test.ts`: 12 `TSCH attack <n>` cases, shaped like `isolation/inbox.test.ts`. It uses the isolation world (A, B) and a tenant C made with `calendlyTenant`. All three are linked to the Calendly fake behind the real gate. The file publishes two roles in A: `x_sched_no_create` for the member and `x_sched_no_update` for the spare user.
- `packages/permissions/test/matrix/part-37-oracle.ts` and `part-37.test.ts`: 3 CRM roles × `schedule_booking` × 7 operations, on json and table storage. That is 42 matrix cases plus a shape case, run through `buildAccessPolicy` and the record store. The oracle header takes `task`'s rights from the CRM role design (docs/SPEC.md R9 "own records only", and the role statement in part-36-oracle). It does not read them from `roles.json`.

## Done when

1. `pnpm verify` exits 0. The last run printed `verify: pnpm test ok in 620.4 s` and `verify: ok in 620.5 s` (exit 0).
2. `pnpm test packages/server/test/isolation/schedule.test.ts packages/permissions/test/matrix/part-37.test.ts` passes. I ran it as `pnpm test:contract …` (the K1 runner) and the result was `Test Files 2 passed (2)`, `Tests 55 passed (55)`: the 12 `TSCH attack` cases plus the 43 matrix cases.
3. Both KPI gates pass. I ran them in the background, one after the other, after verify.
   - `pnpm kpi:k1 --gate`: `K1: 0 leaks (1573 cases, 0 failed; tenant tables covered 68 of 68; tenant procedures covered 140 of 140; tenant jobs covered 34 of 34)`, EXIT 0.
   - `pnpm kpi:k2 --gate`: `K2: 100% (12177 of 12177 matrix cases pass, 0 fail (… matrix folder 4562))`, EXIT 0. The matrix folder includes part-37.
   - The gates wrote their readings to `autobuild/kpi.json`.
4. `node tools/checks/findings.mjs --schema` prints `findings ok: … agree`, and `pnpm check:selftest` prints `selftest ok: 158 fixtures of 29 checks`. `pnpm check` is ok as well.
5. The guard line of every case is in the table below. Every case also has a `// Guards:` comment in the test file.

### The guard of each case

To check that the cases fail without their guards, I mutated each guard in turn, ran the file, and restored the source. The mutation script was `/tmp/claude-0/s/045713647836/scratchpad/mut/run.py`.

| Case | Guard line(s) | Mutation → cases that failed |
| --- | --- | --- |
| 1 unsigned → 401, nothing in A/B | `routes/schedule-hooks.ts:124` `if (rawBody === null \|\| link === null \|\| !proven) return unauthorized();` | drop `!proven` → 1, 2, 3, 4, 6 |
| 2 signed with B's key → 401 | `routes/schedule-hooks.ts:70-73` `findLink` (route → tenant; the row must hold that key and connection), `:119` key of the link, `:124` | as case 1 |
| 3 181 s old/ahead → 401; 170 s taken once | `schedule/calendly-events.ts:33` `CALENDLY_SIGNATURE_TOLERANCE_SECONDS = 180`; repeat: `calendly-events.ts:253` `if (first) return repeat(scope, invitee, first);` | tolerance 100000 → 3, 4 |
| 4 unknown key / malformed / bad signature: same answer | `routes/schedule-hooks.ts:115` `const link = ROUTE_KEY.test(key) ? await findLink(key) : null;`, `:119` `link?.signingKey ?? DUMMY_KEY`, `:124` one `unauthorized()` | covered by M1 and M2 |
| 5 lands only in A, whatever host | `routes/schedule-hooks.ts:70` `schedule_route_find(CALENDLY_ROUTE_KIND, key)` and `:133` `applyCalendlyDelivery(link.tenantId, delivery)`: the tenant comes from the route, never the host | not mutated |
| 6 B cannot claim/release/find A's route | `3722_schedule_hook_routes.sql:54-56` (`raise exception 'ROUTE_TAKEN'`), `:75` release `r.tenant_id = p_tenant_id`; `schedule/calendly.ts:278` `readConnection(db, input.connectionId)` (the tenant's own db), `:289` `const routeKey = newCalendlyRouteKey();` | not mutated |
| 7 no create → FORBIDDEN, no live hold; no update → no cancel | `procedures/schedule.ts:206` `store: t.store`; `schedule/book.ts:151` `changeHold(…, 'schedule.release', …, 'cancelled', …)` on a store refusal; `book.ts:281` `input.store.update(…)` before `:295` `changeHold(…, 'schedule.cancel', …)` | release removed → 7; hold cancelled before the update → 7 |
| 8 concurrent books of one slot → 1 booking, 1 hold | `schedule/holds.ts:58` `LOCK … for update` (used at `:108`), `:130` `if (clash.length > 0) return { refused: 'schedule_slot_taken' };` | `for update` removed → 8, 9; overlap ignored → 8 |
| 9 same span in A and B, also while A holds its lock | `schedule/holds.ts:58` and `:64` (`where tenant_id = $1::uuid` with `tx.tenantId`; `tenant_fn.protect` beneath) | covered by the lock mutation |
| 10 A's cancel/upcoming never touch B; A's slots ignore B | `procedures/schedule.ts:228` `await readableBooking(t.store, …)`, `book.ts:278` `if (!record) throw new NotFoundError();`; `procedures/schedule.ts:185,246` `store: t.store` (the tenant's own `getTenantDb`) | not mutated (row security is a second layer) |
| 11 system store refuses other types, all 9 methods | `schedule/records.ts:83` `const store = restrictStore(…)`, i.e. `binding/by-keys.ts:330-338` `only(typeId)` | restrictStore bypassed → 11 |
| 12 sweep/sync of A change nothing of B/C; keys nowhere | `schedule/sweep.ts:89` `scheduleRecords(ctx.tenantId)`, `:108` `where tenant_id = $1::uuid …`; `schedule/calendly-sync.ts:118` `readCalendly(ctx.db)`, `:157` `[signingKey, row.routeKey]` cleaned; `schedule/calendly.ts:319` `clean: [signingKey, routeKey]` | not mutated |

Notes on how the cases run:
- **Case 8 runs truly in parallel.** The test holds A's `tenant.schedule_settings` row lock from a connection of its own (the same row `writeHold`'s `LOCK` takes). It releases the lock only when `pg_locks` shows all 5 `schedule.book` calls waiting on that row. So every call is past the slot check at the same moment. Then exactly one gets 200, and the other four get 409 `schedule_slot_taken`.
- **Case 11** asserts that the store's method list equals the 9 methods it tries, so a new store method cannot go untested.
- **Case 12** searches for every signing key and route key of A, B and C in all their encoded forms (`formsOf`). It looks in the answers, `tenant.audit_log`, `tenant.outbox`, `tenant.connector_calls`, `jobs.failures` and console lines.

## Defects found

None. The 12 cases passed against the code as built, so I made no repair and no change to `docs/security/findings.json`.

## Deviations

- **`docs/THREAT_MODEL.md` (two cells written by other tracks).** `node tools/checks/findings.mjs --schema` was already failing on this branch and on origin/main, so this Done-when item could not pass otherwise. Two proof cells named something that is not a test file:
  - `packages/records/test/scope-index` is a folder. I replaced it with its three test files.
  - `` `packages/server/test/isolation/print.test.ts` (cases 1 to 11) `` breaks the check's parser because of the text after the backtick. I dropped the parenthetical.
  The meaning of both rows is unchanged, and `tools/checks/**` is untouched.
- **`docs/DECISIONS.md`.** I added one TSCHS11 line covering three choices:
  - how "170 s old is accepted once" is read (a replay inside the window books nothing more);
  - the lock-holding method of the concurrency case;
  - the source of the oracle's rights.
- **The guards I did not mutate** (cases 5, 6, 9, 10, 12) each have a second layer beneath them: row security, or the platform function's own checks. A one-line mutation there would not make the case fail, so the table names the primary guard line.

## Skipped

None. This step needs no live check.

## Searched (rule 14)

Nothing. This step is platform-specific isolation and permission testing, which rule 14 does not search for.

## UI deferred

None. This step builds no screen.
