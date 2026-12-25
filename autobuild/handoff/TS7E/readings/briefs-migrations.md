# Migrations of TS7E: check of the rewritten briefs (01, 02a to 02c, 03a to 03c)

Read only; nothing was run. Lines are of `autobuild/steps/<brief>.md`. Each point was compared with the migration or code named.

1. **MUST · TS7ES01:35 (also 38, 39) · every signup marks every regional tenant of its trial offer.**
   `platform.trial_offers.uses` is counted up inside the signup (0642:161, 0643:72, and `provision_tenant` in 3111), for EU signups too. An `after update` trigger on the table then inserts one `tenant` mark for each regional tenant that ever came with the offer, inside a transaction that holds the offer's row lock. With 5,000 such tenants that is 10 passes of 500 (TS7ES04:49), so `change_s` goes over 300 and the heartbeat stops. It also breaks "no cost in the EU" (01:59). "update of <columns>" is not enough either: `auth_user_update` and `auth_session_update` (0501) name `name`, `two_factor_enabled` and `expires_at` in every update, changed or not.
   Change: add under the table "an update trigger fires only `when` a column that a region gets is distinct from before (`trial_offers`: `features_off`, `limits`)", and a case in marks.test.ts: a signup with an offer, a new picture of a person and a new active organization leave 0 marks.

2. **MUST · TS7ES02a:21, 25, 29 · `marked_at` loses its microseconds in TypeScript, so nothing is ever settled.**
   `clock_timestamp()` has microseconds; the driver gives a `timestamptz` as a `Date` in milliseconds (platform-api.ts: `as Date`, `JSON_TYPES` changes json only). `region_pending_done` would then nearly always see "marked again" and send the row for ever. Migration 4101 warns of exactly this. A test in SQL does not see it, and TS7ES04 does not own platform-api.ts.
   Change: line 29 "the methods read and pass `marked_at` as text (`marked_at::text`), never as a `Date`"; queue-functions.test.ts settles one claimed row through `PlatformApi`.

3. **MUST · TS7ES02b:20, 29, with TS7ES06b:21, 25 · staff code gets the client's sealed credentials.**
   `region_snapshot` is granted to `erp_admin` and its kind `databases` holds `sealed` of role `client`. 3000 and row HS-2 of docs/THREAT_MODEL.md exist to prevent this ("the staff API reads the client's"); tenancy §1.7 lets `erp_admin` read its own credential only. `tenants.create` runs `provision` as `erp_admin`, so it would ask for this kind.
   Change: 02b:29 "`databases` only when `session_user` is `erp_client`, else `NOT_ALLOWED`", with a case; 06b:21 "the staff project asks for `tenant` and `members` only; `databases` goes with the client's cron".

4. **MUST · TS7ES03b:25 for TS7ES07b:20 · `sharedRefresh` cannot find what to renew.**
   It renews `shared` entries older than 10 minutes and template copies older than a day, but 3125 only has get and put by key. No function lists keys or ages, no role may read the tables, and 07b may not add a migration.
   Change: add to 03b:25 "`shared_due(p_shared_seconds int, p_template_seconds int, p_limit int)`: keys of `shared` and ids and versions of `templates` with an older `fetched_at`, oldest first", with a case.

5. **SHOULD · TS7ES03b:24, TS7ES03a:24, TS7ES02b:29 for TS7ES07c:19 · the registry functions do not fit.**
   The platform's `databases_list` (3000) also returns `accepts_new` and `touched_at`, which neither the body nor `region.databases` holds. 07c also takes `database_region` from the store, which no brief makes.
   Change: 03b:24 "`databases_list()` without retired ones, `accepts_new` false and `touched_at` null (nothing in a region reads them); `database_region(p_id)`, a retired one included".

6. **SHOULD · TS7ES03a:43 with TS7ES08a:21 · a touch can be refused for ever because of a clock.**
   The caller works out now plus the idle limit by the server's clock; `session_touch` refuses anything over the idle limit from the database's now. A server whose clock is a little ahead is refused on every request, and an active person is signed out. `signin_session_touch` (0501) does not have this, since it computes in the database.
   Change: "cuts the time to the total limit and to `idle_seconds` from now; refuses support sessions and times that are not later". The same words in 02c:22, and the test of 03a:59 to match.

7. **SHOULD · TS7ES01:33, TS7ES02b:21 · `removed` for a tenant that the region still serves.**
   01 marks on "region changed", so `na` to `ca` (both served by `na`) marks `removed` and `tenant` for `na`; a move away and back before a delivery does the same. 02b gives no body for kind `removed` when `p_region` serves the tenant. If it is sent, all sessions end, and by rule 3 of 03a never come back.
   Change: 01:33 "serving region changed"; 02b:21 "kind `removed` for a tenant that `p_region` serves returns null", and 04 settles it without sending. One case in marks.test.ts and one in snapshot-functions.test.ts.

8. **SHOULD · TS7ES02a:22, 24, 28 · two claims can deadlock.**
   Both claims fold all marks first. `region_pending_claim_tenant` for tenant A then holds the rows of B and C from its fold and waits for A's row, while a sweep that folded A waits for B. `region_reconcile_mark` names no order of its inserts either.
   Change: 02a:22 "`claim_tenant` folds only the marks of its tenant (and of the nil uuid when asked for `databases`)"; 02a:28 "in the order of the fold". One case with two connections.

9. **SHOULD · TS7ES03a:14, TS7ES03b:12 · a file that must change is owned by nobody.**
   packages/server/test/isolation/definer-temp-types.test.ts calls every definer function an app role may execute in every tenant database and fails for one without an entry in packages/server/test/isolation-inputs/definer-functions.ts. Every function of schema `region` needs one, else `pnpm verify` is red.
   Change: add that file to "Owns" of both.

10. **SHOULD · TS7ES02a:22, 25 · a fresh change inherits the age of the round, and a delivered row keeps its failures.**
    A mark folded into a waiting row of the round sets `round` false but keeps the round's `first_marked_at` (up to an hour old), so `change_s` and `untried_change_s` jump and can stop the heartbeat (at most 300 s, TS7ES04:32) and the round. A row marked again during a successful delivery keeps `attempts`, so it is still sorted behind as one that failed.
    Change: 02a:22 "a row of the round takes the mark's time as `first_marked_at`"; 02a:25 "and `attempts` 0".

Nothing found against: the rights of the trigger functions, `tenant_fn.protect` and forced row security in schema `region` (as `hosting.tenants`), the grants and `client-role.extras.json`, `check:migrations`, the five entries for `RESTORE_OUTSIDE`, transaction pooling, the parts and version rules, the names and fields used by 04, 05, 06b, 08a to 08c, 09 and 10a apart from the above. Each brief fits one agent; 03a is the largest.
