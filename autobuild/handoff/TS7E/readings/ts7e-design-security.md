# TS7E: security and isolation reading of the design, before the build

Read-only. Nothing was run, no test, no git command that changes anything. Read: `docs/design/part-31.md` 2.15 to 2.30, 3.3 to 3.5, 4.5, 5.2, 5.4, 5.5, 6.3, 8, 9, 11; `autobuild/specs/TS7E/SPEC.md`; `docs/contracts/tenancy.md` §1, §3 (the rows of the functions concerned), §4, §6, §7; all of `packages/regions/src`; and the code named under each finding, in the working tree (main with TS7B's files staged; none of the files cited has conflict markers).

"Design" below is `docs/design/part-31.md` with its line numbers. "Verified" says where: in the design text, or in code.

Severity: **High** = a removed member, a revoked or weak session, or a closed tenant keeps working past the KPI, or one tenant can reach another's rows. **Medium** = the same only under a second condition, or usage or availability is wrong. **Low** = hygiene, or a contract rule the text misses.

---

## 1. High — The regional session copy drops the session rules of part 5 (second factor, limits, method cut)

**Where.** Design 564, 943-947 (`region.sessions`: id, token hash, user, expiry, support staff id, created_at), 982 (`session_check` returns `session_id, user_id, expires_at, support_staff_id, is_member, email, name`), 714-718 ("Sessions last 30 days as today; the region extends a copy when it is used and more than a day old"), 923 (`region_sessions_extend`: `expires_at = greatest(…)`). Code: `packages/server/src/auth/index.ts:192-236` (`getSession`), `packages/server/src/middleware/session.ts:102`, `packages/server/src/auth/signin-session.ts` (`sessionState`, `touchDue`), `packages/server/src/middleware/rpc.ts:49-58`, `packages/server/src/procedures/me.ts:41-42`, `packages/server/src/auth/signin-policy.ts:50-58`, `packages/db/migrations/platform/0501_signin_functions.sql:514-554, 764`.

**Verified in code.** Today a session counts only when all of these hold; none of the values is in the copy:
- `pending = 'second-factor'` (an enrolment-only session): every procedure answers `SIGNIN_REQUIRED` (`session.ts:102`).
- The user has an authenticator (`auth.user.two_factor_enabled`) and the session's `methods` hold no second factor: the session is treated as absent (`index.ts:214`, tenancy §6.6).
- `absolute_expires_at` passed: absent (`index.ts:215`).
- `methods` no longer survive the method cut (`SIGNIN_METHODS`, the tenant's features): absent (`rpc.ts:49-58`).
- A support session ends at `created_at` + 1 hour whatever its row says (`index.ts:208`).
- Extension is `least(now() + idle_seconds, absolute_expires_at)`, only by `signin_session_touch` (tenancy §6.4). The default idle limit is 12 hours, not 30 days (`signin-policy.ts:53`); a tenant policy can set minutes.
- `me.get` (a KRG6 procedure) returns `methods` and `authenticatedAt`; the step-up procedures read `authenticatedAt`.

**Sequences.**
1. A tenant's policy requires a second factor. A member without an authenticator signs in by emailed code on the North American host: the row is created with `pending = 'second-factor'`. With `REGION_READS=copies`, `region.session_check` returns the row and every procedure answers: the second factor is skipped.
2. A member enables an authenticator; an older session of theirs holds only `email-code`. In the EU it is absent from then on; in the region it keeps working until it expires.
3. A policy sets 15 minutes idle and 8 hours total. The region's touch (design 714-717) either never fires in time (the user is signed out while working) or sets a later expiry; the hourly push then writes that expiry into `auth.session` with `greatest`, past `idle_seconds` and `absolute_expires_at`, which §6.4 forbids. A policy made stricter shortens rows by `UPDATE` (`0501:764`); no mark exists for a session update (design 591-592), and the region's next touch lengthens them again.

**The brief must require** (TS7ES02, TS7ES03, TS7ES08). The copy carries `methods`, `authenticated_at`, `remember`, `idle_seconds`, `absolute_expires_at`, `pending`, `host`, and the user's `two_factor_enabled` (in `region.members` or the check's row). One function decides in both deployments: the regional path feeds the same `sessionState`, total-limit, support-hour and method-cut code that `getSession` runs, not a second copy of the rules. `region.session_touch` and `platform_api.region_sessions_extend` apply the cap of `signin_session_touch` and never raise past it. `auth.session` `UPDATE` of `expires_at`, `idle_seconds`, `absolute_expires_at`, `methods`, `pending` and `auth.user` `UPDATE` of `two_factor_enabled` mark `sessions` / `members`.

**Test.** `packages/server/test/regions/session.test.ts`, in a North American deployment with copies: a pending session gets `SIGNIN_REQUIRED` on a records call; a session without second factor of a user who then enables an authenticator gets `401` within one sweep; a session past its total limit gets `401`; after `signin.policySet` with a shorter idle limit, no touch or push leaves `expires_at` (copy or `auth.session`) later than `least(now + idle, absolute)`; a session whose method was switched off gets `401`; `me.get` returns the same `methods` and `authenticatedAt` as in the EU.

---

## 2. High — A session ended, or a member removed, comes back with a snapshot; a sign-out while the EU is unreachable is undone

**Where.** Design 591-592 (a session delete marks only `revocations`), 614-618 (a part "marks the rows it names with `seen = version`"; older rows deleted only when all parts arrived), 709-712 (sign-out "deletes the copy … after the library's route answered"), 3.5 (no table that remembers a deletion; `region.parts` only counts parts). Code: `packages/server/src/auth/unavailable.ts:1-14` (a sign-out that could not delete the row answers 503).

**Verified in the design text.** Nothing in the region remembers that a session or a member was removed, and nothing says a whole snapshot older than the newest applied one is refused: the rule is "the region keeps a copy only when the version is newer" (design 604-605), and an absent row has no version.

**Sequences.**
1. *Sign-out during a delivery.* t0: the sender reads the `sessions` snapshot of tenant X (version t0), session S in it. t1: the user signs out in the region: `auth.session` row deleted, `region.session_delete`. t2: the t0 snapshot arrives; S is not there, so it is inserted with `seen = t0`. The delete marked only `revocations`; when that message was applied before t2, S now stays until the next `sessions` snapshot of that tenant: the next sign-in there, or the hourly reconciliation. A copied cookie works for up to an hour; KRG7 says 65 seconds.
2. *Staff revoke during a sweep.* The same with `regionSyncNow(['revocations'])` racing a sweep that already read `sessions`.
3. *Removal overwritten by an older snapshot.* `members` v1 (without M) is applied; v0 (with M), posted earlier and slow, arrives after it. M has no row, so v0 inserts M. No later message removes M before the hour.
4. *Sign-out while the platform is unreachable* (the case this track exists for). The library cannot delete the row (503 today). If the copy is deleted only after the library succeeded, nobody can sign out in the region during the outage. If it is deleted anyway, the EU row survives and the next snapshot after the outage puts the session back for the rest of its life.
5. *A session created during a snapshot* (design 616-618). `created_at` is set by the application before the insert commits (`0501:451`: `coalesce(v_row.created_at, now())`), `version` is the database clock at the read. With `created_at` < read time < commit, the snapshot does not hold the session, its `createdAt` is not later than the version, and completing the snapshot deletes the copy the hook just wrote: the user is `401` right after signing in, until the next sweep.

**The brief must require** (TS7ES03, TS7ES05, TS7ES08, TS7ES09). (a) A per (tenant, kind) high-water version in the region; any part with a lower version is answered `stale` and changes nothing, also after `removed`. (b) Tombstones: `region.session_delete`, `member_delete`, an applied `revocations` and `removed` leave a row (tenant, id, time) kept at least 2 × the skew window; no snapshot re-creates a tombstoned id unless its version is later than the tombstone by the control plane's clock, carried in the message. (c) Sign-out in the region always ends the copy first and succeeds locally; the session id goes into a regional out-list that the push delivers to the control plane (`platform_api` deletes the row there), retried until accepted. (d) Pruning at the end of a snapshot never uses a time the caller supplied: it spares rows the region itself wrote less than 2 × the skew window ago, by the region database's clock.

**Test.** `packages/db/test/regions/store.test.ts`: for sessions and members, apply {snapshot v0 holding X}, {local delete of X}, {revocation or snapshot v1 without X} in every order; X is absent at the end of each. `packages/server/test/regions/session.test.ts`: cut the platform with `tcp-gate`, sign out, the next request is `401`; restore, run reconciliation; still `401`, and the `auth.session` row is gone after one push. A session inserted between the snapshot read and its apply (a hook between the two calls) still answers `200`.

---

## 3. High — A snapshot of more than one part has no single version and no consistent read

**Where.** Design 611-612 (2,000 per part), 614-618, 917 (`region_snapshot(p_tenant_id, p_kind, p_part)` returns one part; "each body carries `version`, the platform database's `clock_timestamp()` … when it was read", 603-604).

**Verified in the design text.** Each part is its own call, so its own statement and its own read time. The signature has no version argument.

**Sequences.** A tenant with 4,500 members or sessions (three parts).
1. If each part carries its own read time as `version`, `region.parts (tenant, kind, version)` never counts three parts for one version; "rows with an older `seen` are deleted" never runs. A removed member of that tenant is never deleted from the region (member removal has no message of its own; only sessions have `revocations`).
2. If the sender reuses the first part's version, the parts still read different states: a row deleted between the reads shifts the pages, a member who is present is named in no part, and completing the snapshot deletes them: `403` for a member who was never removed.

**The brief must require** (TS7ES02, TS7ES03). One snapshot is one read: a single statement returns every part (a set of bodies, each at most 2,000 rows) with one version, or the function takes the version and a key cursor and removals do not depend on completion at all (member removals travel as tombstones, like `revocations`). The sender sends the parts of one read; the region prunes only when it holds every part of that version.

**Test.** `platform-functions.test.ts` and `store.test.ts`: 4,500 members; a member is removed in the EU between the reads of part 1 and part 2 (a hook in the test); after delivery the removed member is absent in the region within one sweep and every other member is present.

---

## 4. High — Revocations beyond 2,000, and those of a transaction that commits late, are deleted without being sent

**Where.** Design 917 ("for `revocations` the pending session ids of the tenant (at most 2,000)"), 918 (`region_pending_done` "for `revocations` also deletes the revocation rows it sent (by `revoked_at <= p_marked_at`)"), 895-901 (`revoked_at … default now()`).

**Verified in the design text.** The delete is by time, not by the ids sent. `now()` is the start time of the deleting transaction.

**Sequences.**
1. `signin_sessions_apply_policy` or `signin_sessions_end_in_tenant` deletes 5,000 sessions of a large tenant in one statement. One mark, 5,000 revocation rows with one `revoked_at`. The snapshot sends 2,000; `done` deletes all 5,000. 3,000 ended sessions keep working in the region until the next `sessions` snapshot.
2. Transaction C starts at t0. Transaction D deletes a session and commits at t1 (mark m1 > t0). The sender claims m1 and reads the ids (C is not committed, its row is not seen). If the implementation runs the time-based delete on any path where C's row has become visible, C's row (`revoked_at = t0 ≤ m1`) goes unsent.

**The brief must require** (TS7ES02). `done` deletes exactly the session ids the body named (the ids, or an opaque cursor the snapshot returned, are passed back); when rows remain the mark stays and is due at once; nothing is deleted when `marked_at` no longer matches. `revoked_at` is `clock_timestamp()`.

**Test.** `platform-functions.test.ts`: 4,500 revocations of one tenant: three deliveries, every id delivered once, the table empty after the third. A revocation committed between the snapshot and `done` by a transaction that began before the mark is still there after `done` and is sent by the next run.

---

## 5. High — Not every platform object that decides access is marked; the test that should catch it reads the wrong function

**Where.** Design 583-592 (the table of marks), 594-597 (the test "reads the source of the three functions, finds every `platform.<table>` it names"), 609 (`runtime` is the row of `tenant_runtime` plus `billingStage`). Code: `packages/server/src/middleware/runtime.ts:49-56` (the request path calls `tenant_runtime` and **`billing_state`**, then `tenantLimits`), `packages/db/migrations/platform/0641_billing_state.sql:98, 113-123, 171` and the `billing_stage` wrapper in the same file, `packages/server/src/billing/index.ts:109-115`, `packages/server-admin/src/lifecycle/delete.ts:213`.

**Verified in code.** Objects read for the tenant's state and for the session, with their mark in the design:

| Object | Read by | Marked in design 2.23 |
| --- | --- | --- |
| `platform.tenants`, `tenant_domains`, `tenant_overrides`, `tenant_billing`, `plans` (update) | `tenant_runtime`, `resolve_host` | yes |
| `platform.plan_features` | `tenant_runtime` | only through the test; the events are not stated (a `DELETE` takes a feature away) |
| `platform.billing_policy`, `platform.trial_offers` | `billing_state` | **no**: `billing_stage` is `select … from platform_api.billing_state(…)`, so its source names no table |
| `auth.subscription` (status, trial end; the seats of `limits.seats`) | `billing_state`, `auth_subscription_seats` | **no**, and the test looks only for `platform.` names |
| `auth.user.two_factor_enabled` | `getSession` (finding 1) | **no** (only `name`, `email`) |
| `auth.session` `UPDATE` (`expires_at`, limits, `methods`) | `getSession` | **no** (insert and delete only) |
| `platform.tenants` `DELETE` | staff deletion | **no** (insert, update); it works today only because the member and session deletes of the same transaction leave marks and `region_snapshot` answers `removed` for an unknown tenant |
| `platform.regions.serving_region` | which deployment serves a tenant | no (TS7F's subject; say so) |

**Sequence.** A card-less trial ends unpaid; later Stripe sets the subscription `paused` or `incomplete_expired`. `billing_state` in the EU now answers `restricted`. No marked table changed, so the region's copy says `ok` until the hourly reconciliation.

**The brief must require** (TS7ES01). The test reads the functions the code calls, found from `runtime.ts`, `tenant-db.ts`, `domain.ts` and the session path, follows a `platform_api.<function>` named inside a function body, and counts `auth.<table>` names as well as `platform.<table>`; for each table it checks the events (`INSERT`, `UPDATE`, `DELETE`, and a statement trigger that refuses `TRUNCATE`), not that some trigger exists. Marks added: the rows of the table above marked "no". `DELETE` on `platform.tenants` marks `removed` from `OLD.region`.

**Test.** `packages/db/test/regions/marks.test.ts`: one case per row above (change the object, a mark of the right kind exists); `triggers.test.ts` fails on a scratch function that reads a new `auth.` or `platform.` table through a nested call.

---

## 6. Medium — The tenant's state is frozen at the snapshot; time alone changes it in the EU

**Where.** Design 609, 677 ("the `runtime` of that row, cached 30 seconds as today"), 5.5 case 4, KRG7. Code: `0641_billing_state.sql` (`v_now` against `restricted_at`, `shut_at`, `trial_ends_at`, `close_at`), `packages/db/migrations/platform/0090_functions_search_path_pg_temp.sql:119-123` (`locked` uses `now()`), `packages/server/src/middleware/rpc.ts:289-290`, `packages/server/src/middleware/runtime.ts:14, 60` (state `closed` by the billing state before any job stored it).

**Sequences.**
1. A tenant is `past_due`; its grace ends at T. In the EU the stage is `restricted` from T (within the 30 s cache). No row changes at T, so no mark; the copy says `past_due` until a job stores the new state or the hour passes. While the EU is unreachable nothing arrives at all.
2. A staff suspension delivered by `regionSyncNow` reaches the copy at once, but each regional process keeps the tenant's state for 30 seconds: the answer changes up to 30 s later, and after a sweep up to about 95 s. KRG4 and KRG7 as specified poll the copy, not the answer.
3. The body carries `billingStage` only; `allowanceIn` needs the whole billing state (`state`, `readonlyFeatures`, `trialFeaturesOff`, `trialLimits`) and `tenantLimits` the seats. Left as written, the builder must read the platform for them or invent defaults.

**The brief must require** (TS7ES02, TS7ES07). The body carries the whole `billing_state` row and the subscription's seats, with the times (`restricted_at`, `shut_at`, `close_at`, `trial_ends_at`, `grace_until`); the region computes state, stage and `locked` from those times against its own clock on every read. The copy is read on every request or kept a few seconds at most. KRG7 is measured at the HTTP answer of a signed-in request.

**Test.** `packages/server/test/regions/` (new file): a copy whose `restricted_at` is 2 s ahead answers `402` (or the restricted set) after 3 s with no message delivered and the platform cut; after a suspension through `regionSyncNow`, the next request of a process that served the tenant one second before is refused.

---

## 7. Medium — Removals wait behind reconciliation and behind the cron's own budget

**Where.** Design 620-628 (claims up to 50, "Budget 15 seconds per run", "in the client cron's `jobs` list"), 634-637 (hourly: `tenant`, `members`, `sessions` for every regional tenant, 500 per run), 580-581 (the upsert sets `marked_at = clock_timestamp()`), 639-641 (heartbeat by the oldest `marked_at`), 916 ("oldest first"), 919 (back-off to 300 s). Code: `packages/server/src/routes/cron.ts:34, 37, 168-183` (20 s for the whole call, up to 12 s for the drain first; each job runs once per tenant visited; a `perDeployment` job runs with an empty id only when the sweep visited no tenant), `packages/server/src/cron.ts:24-32, 93-102`.

**Verified** in the design text and in `routes/cron.ts`.

**Sequences.**
1. 500 North American tenants. At the hour the sender marks 1,500 rows. A session is revoked a second later. Claims are 50 a run, oldest first: the revocation is claimed about 30 runs later. KRG7 says 65 s.
2. `marked_at` is both the order and the "marked again" token. Every new mark moves the row to the back; a row in back-off (`next_at` 300 s ahead after an outage) that gets a fresh removal mark still waits out the back-off.
3. The alert reads the oldest `marked_at`. A row that fails for hours but is marked again every few minutes (a busy tenant's `sessions`) never looks older than 5 minutes.
4. With no worker host the cron call spends up to 12 of its 20 seconds on the drain, then runs the jobs of the list for the first tenant. A sender placed in that list gets what is left, or nothing. `pnpm kpi:regions` runs "the sender every 60 s" itself (design 1315-1320), so it does not measure this.

**The brief must require** (TS7ES01, TS7ES02, TS7ES04, TS7ES10). Two columns: `first_marked_at` (set on insert, kept; the order of claims and the alert) and a change counter (the token of `done`). Claims order by kind first: `removed`, `revocations`, `members`, `tenant`, then `sessions`, with reconciliation marks last (a `reason` column) and never moving an existing row. A new mark sets `next_at = now()`. The sender runs before the drain with its own reserved time, once per call, and loops claims until its time is spent. KRG4 and KRG7 are measured through `POST /api/internal/cron` with a full queue.

**Test.** `sender.test.ts`: with 1,500 reconciliation rows pending and a drain that uses its whole budget, a revocation and a member removal marked now are delivered by the next cron call; a row in back-off that is marked again is delivered by the next call; a row failing for 10 minutes while marked again every minute stops the heartbeat.

---

## 8. Medium — `app.tenant_id` set inside the `region` functions, and the functions that must read across tenants under forced row security

**Where.** Design 965-970 (`tenant_fn.protect` on `region.tenants`, `members`, `sessions`, `usage`, `touches`, `parts`), 975-976 ("each sets `app.tenant_id` with `set_config(…, true)` before it touches a protected table"), 985-987, 990 (`usage_add(p_batch)`, `usage_take`, `touches_take`, `sweep_tenants`, `sessions_expire` act on many tenants), 552-553 (the home database is also a shared tenant database). Code: `packages/db/migrations/tenant/0090_functions_search_path_pg_temp.sql:19-33` (the policy; forced), `:40-65` (`purge_tenant` saves the prior value and sets it back); tenancy §1 (`erp_migrator` has no `BYPASSRLS`).

**Verified** in the design text and the migration.

1. *Leak path.* `set_config(…, true)` lasts until the end of the caller's transaction, not of the function. If any `region.*` function is called through `tx.query` inside a tenant transaction on the home database (a member copy written in the hook's `commitChange`, usage written in the request's transaction), the rest of that transaction runs as the function's last tenant: tenant A's request reads and writes tenant B's rows. The design's own pool (`regionStore`) avoids it only as long as nobody does this; nothing forbids it.
2. *Contradiction.* `sweep_tenants` is "active tenants of `region.tenants`", a protected table, read by a function owned by a role the forced policy binds. With no tenant set it returns nothing (the regional cron then silently does nothing); it cannot work as written. The ways out a builder will see are to drop the protection, to add a second policy keyed on a setting, or to switch row security off.

**The brief must require** (TS7ES03). Every `region` function that sets the tenant declares `set app.tenant_id = ''` in its definition (PostgreSQL then restores the caller's value at exit, also after an error) or saves and restores it as `purge_tenant` does. Functions over many tenants walk an unprotected directory (`region.hosts`, or a `region.directory (tenant_id)` with no business data) and set the tenant per step. Forbidden: a second policy, `row_security` off, a `BYPASSRLS` owner, an unprotected `region.tenants`. `region.*` is called only through `regionStore`; a source check fails on `region.` in SQL passed to a tenant transaction.

**Test.** `store.test.ts`: in one transaction with `app.tenant_id = A`, call each `region` function for tenant B (or with a batch of A and B); afterwards `current_setting('app.tenant_id')` is A and a `select` on a `tenant` table returns only A's rows. `sweep_tenants` returns A and B with no tenant set. `rls-catalog`-style check: each of the six tables has exactly one policy and forced row security.

---

## 9. Medium — What the client role can do through schema `region` and the new platform functions is wider than 2.28 says

**Where.** Design 720-724 (the residual risk names `session_put` and `member_put`; "the copies are overwritten by the next reconciliation"), 974-975 (`EXECUTE` on every function for `erp_client` and `erp_admin`), 983, 988-989, 991, 3.4 (all nine functions for both roles), 616-618. Code: `0501_signin_functions.sql:397-444` (a session naming `support_staff_id` needs a redeemed hand-off), tenancy §1.3 ("take more than 200 rows or keys in one call": no; "extend a support session": no).

**Verified in the design text.**
1. `session_put` takes the row from the caller. A forged copy with `created_at` in the future is never pruned (the exemption of 616-618) and its `expires_at` has no cap: it is not "overwritten by the next reconciliation". It also takes `support_staff_id`, so SQL as the client role can make a support session (staff identity in the audit trail, exempt from the network allow-list and the sign-in policy), which `auth_session_insert` refuses without a hand-off.
2. `region.apply` is executable by the client role and checks no signature (the route does). SQL as `erp_client` in the region can apply any order: reopen a closed or suspended tenant, raise features and limits, point a hostname or a tenant at another tenant or database, add members. `template_put` "never overwrites" and reconciliation never repairs templates: a document put first for a template version stays for every tenant pinned to it. `state_set`, `usage_take`, `touches_take` move or destroy the push's cursor and rows.
3. `platform_api.region_snapshot` gives the client role, in any deployment, 2,000 rows a call of any tenant's members (address, name) and sessions (id, user, expiry, token hash), EU tenants included as far as the text says; `region_pending_done` lets it drop a pending removal; `region_sessions_extend` lets it lengthen any regional session without the cap of §6.4.

None of this crosses the boundary tenancy §1 already names (SQL as the client role reads every tenant of its database), but each item is new or wider than the documented list.

**The brief must require** (TS7ES02, TS7ES03, TS7ES11). `session_put` stamps `created_at` and its own write time from the region's clock, caps `expires_at` by the limits it is given (finding 1), and refuses `support_staff_id`: a support copy arrives only in a signed `sessions` message (the staff member waits for the next sweep, or the brief names another proof). `region_snapshot` answers `removed` for a tenant the control plane serves. `erp_admin` gets `EXECUTE` only on what staff code calls (possibly nothing). `docs/THREAT_MODEL.md` and tenancy §1.4 name `apply`, `template_put`, `state_set`, the take functions, `region_snapshot`, `region_pending_done` and `region_sessions_extend` with their verdicts; `client-functions.test.ts` pins them. Template copies carry the SHA-256 of the document, checked against the value the `tenant` message carries for the pinned versions.

**Test.** `packages/server/test/isolation/client-functions.test.ts` (`regions: …`): as `erp_client`, `session_put` with `support_staff_id` is refused; one with `created_at` and `expires_at` ten years ahead is stored with the region's time and the cap and is gone after the next complete snapshot; `region_snapshot` of an EU tenant returns no member and no session; `region_sessions_extend` cannot pass `absolute_expires_at`.

---

## 10. Medium — An envelope is not bound to its sender, and not to its environment

**Where.** Design 646-647 (`verifyEnvelope` with `CONTROL_PLANE_PUBLIC_KEYS`, `expectTo = appRegion()`; no `expectFrom`), 729-731 ("verifies it with `REGION_PUBLIC_KEYS[from]`"; `region_usage_apply(region, batch)`), 1078-1081 (only `REGION_ENDPOINTS` has a per-region form), 1270. Code: `packages/regions/src/sign.ts:15-21, 61, 164-205` (the key is chosen by `kid` of the header; `from` is read after the signature and compared only when `expectFrom` is passed), `packages/regions/src/keys.ts:126-144` (a public list is `kid:key,…`, not per region).

**Verified in code and text.**
1. The key list is flat by `kid`. With a second region, a holder of region `na`'s private key signs `{ from: 'ap', to: 'eu', kind: 'usage' }` with `kid = na1`; the signature verifies; `region_usage_apply('ap', …)` and `region_sessions_extend('ap', …)` then act on the other region's tenants, and `region_inbound_accept('ap', far future)` blocks that region's real pushes. The design's own reason for key pairs ("a region that is broken into cannot forge an order to another region", 519-521) fails for the way back.
2. `to` is a region id. A staging and a production deployment of `na` accept each other's envelopes when the same key pair is installed in both; the owner line (1270) does not say one pair per environment.
3. Nothing says `kind` must be one of the five (apply) or `usage` (push), that `tenantId` is set for the tenant kinds, or that the sender reads the answer: a `200` from anything at the URL counts as delivered and deletes the mark.

**The brief must require** (TS7ES04, TS7ES05, TS7ES09). Both routes pass `expectFrom`. `REGION_PUBLIC_KEYS` is written per region (`na=na1:<key>|na2:<key>,…`), the route picks the list of the region named in the envelope only after choosing keys by that region and verifies with that list alone; a `kid` appears under one region. The envelope's recipient or the key ids carry the environment, or `docs/RUNBOOK.md` and the owner line say one pair per environment and the health facts show the key ids in use. The routes refuse an unknown `kind` and a null `tenantId` where one is needed. The sender counts a delivery only for a `200` whose body is `{ result: applied | stale | duplicate }`.

**Test.** `apply-route.test.ts`, `push.test.ts`: an envelope signed with region A's key and `from` B is `401 wrong_sender` and changes nothing; a valid `usage` envelope posted to the apply route and a `tenant` envelope posted to the usage route are refused; a receiver answering `200` with other content leaves the mark and logs `region.delivery_failed`.

---

## 11. Medium — Usage is lost or overwritten, and quotas have nothing to read in the region

**Where.** Design 684 (the writer is `region.usage_add`), 727-735 (hourly push, `set` semantics, cursor in `region.state`, "repeating it cannot count twice"), 948-951, 985-986 (`usage_take(p_after timestamptz, …)`; `touches_take` "deletes what it returns"), 729-733 (three calls: `region_inbound_accept`, `region_usage_apply`, `region_sessions_extend`). Code: `packages/server/src/limits/quota.ts:158` (quotas read `platform_api.usage_now`, kept 60 s), `packages/server/src/usage-sweep.ts:112` (`seats`, `records`, `storage_bytes` written with `set` by a direct `platformApi().usage_add`).

**Verified in the design text and code.**
1. *Overwritten.* `region.usage` starts empty. On the day `REGION_READS=copies` is set, the platform holds 500 `api_calls` for a tenant; the region counts 10 in the next hour; the push sets the day to 10. The same for any metric a second writer adds in the EU for a regional tenant.
2. *Lost.* The cursor is a time. A usage write whose transaction began before `usage_take` read and committed after it has `changed_at` earlier than the new cursor and is never pushed unless the row changes again; the last writes of a day never do.
3. *Lost touches.* `touches_take` deletes what it returns before the push is accepted; an unreachable EU (the case of this track) loses them, and the platform row expires while the region still uses the session.
4. *Older over newer.* The route's three calls are three transactions. Push N is accepted, its apply is slow; push N+1 is accepted and applied; N's apply then sets the older values.
5. *Quotas.* `records.count`, `storage` and the monthly `ai_tokens` are checked against `usage_now` in the platform. `records.create` is a KRG6 procedure, and 3.5 has no function to read usage. The builder must either read the platform (KRG6 fails), fail the request when it is unreachable (KRG5 fails), or skip the quota. A regional reader starts the month's sum at zero on switch-on day.

**The brief must require** (TS7ES03, TS7ES07, TS7ES09). `region.usage` keeps `pushed` beside `value`; the push sends rows where they differ and stores `pushed` only for an accepted push (or re-sends every row of the last days; either way no time cursor). Touches are deleted only after acceptance. The control plane applies one push in one function and one transaction, under a lock per region, with the replay check inside. A metric has one writer: the brief lists which side writes each metric for a regional tenant, seeds `region.usage` from the platform when copies are switched on (a message kind), and `measureTenantUsage` goes through the writer. A `region.usage_now` gives quotas the same rows `usage_now` gives; a missing reading fails the request, never opens the quota.

**Test.** `push.test.ts`: a platform value present before the first push is not lowered; a usage write committed during `usage_take` is pushed by the next run; touches survive a refused push; two pushes applied in the wrong order leave the newer values. `packages/server/test/regions/` : with the platform cut, a tenant at its `records.count` limit is still refused on `records.create`.

---

## 12. Medium — What happens when a copy, a key or the platform is missing

**Where.** Design 670-673 (`REGION_READS`, "after the first reconciliation has filled the copies (`pnpm region:status` shows nothing pending)"), 679-680, 634-637, KRG5. Code: `packages/db/src/registry.ts:29, 31, 286-305, 348-357` (a registry credential is kept 5 minutes, then read again from `platform_api.database_endpoint`), `packages/db/src/tenant-db.ts:310-345`, `packages/server/src/middleware/session.ts:95` and `auth/signin-policy.ts:283`, `network-policy.ts` (`features ?? []`), design 2.20 (a regional deployment reaches its databases through the registry).

**Verified in code and text.**
1. *Closed, but against the KPI.* The database id comes from the copy, but the database's URL, and the home database's own URL, still come from the platform registry every 5 minutes. With the platform cut for 10 minutes (KRG5) every tenant transaction of a regional process fails from minute 5, and a cold process cannot open the home database at all. This fails closed; it also means the track cannot pass its own measure unless the brief says where credentials come from.
2. *Open.* Several call sites read "no runtime row" as "no features" (`runtime?.features ?? []`). If the regional reader answers nothing for a tenant whose copy is missing, the network allow-list (`signin.network`) and the tenant's sign-in policy (`signin.policy`) are simply not applied.
3. *No bound on staleness.* When deliveries stop (a rotated signing key without the new public key in the region answers every envelope `401`; the sender is down; the link is down) the region serves the last copies without limit. `region.tenants.synced_at` exists; nothing reads it. The only signal is the EU-side heartbeat.
4. *Switch-on.* "Nothing pending" is also true between two hourly runs of a first pass that takes several hours (500 tenants a run). Tenants not yet copied then answer `404`.
5. *Rolled back.* The home database is a tenant database: a restore of it, or a switch to its standby (asynchronous; design section 9, KSB2 "older than `dataUpTo`"), brings back removed members, ended sessions and old states that the sender already counted as delivered, until the hour passes.

**The brief must require** (TS7ES03, TS7ES04, TS7ES07, TS7ES13). The regional deployment names its databases' URLs in its environment, or keeps the opened credential until a connection is refused instead of 5 minutes (say which; KRG5 runs 10 minutes and from a cold process). A missing copy is `TenantNotFoundError`, never an empty state. The region records the time of the last applied message per tenant and for the region; `region:status` and the regional health facts show it; the brief states the bound after which a regional process stops trusting copies (or records in `docs/THREAT_MODEL.md` that there is none, with the alert as the control), and the regional cron has a heartbeat of its own for "no message for two hours". `REGION_READS=copies` is honoured only once a marker "first full pass delivered" is in `region.state`; the runbook's restore and switch-over steps mark every tenant of the region for delivery before traffic returns.

**Test.** `control-plane-down.spec.ts` and `kpi:regions`: the cut starts from a cold process and lasts longer than the credential cache. `no-platform-reads.test.ts` counts `database_endpoint` and `databases_list` too. A tenant with a network policy and no copy answers `404`, not `200`, from an address outside its ranges. With copies switched on before the marker exists the process reads the platform.

---

## 13. Medium — The new triggers and variables can stop EU sign-in or the EU deployment

**Where.** Design 577-582 (triggers on `auth.session`, `auth.member`, `auth.user`, `platform.tenants`, `plans`; an upsert of `region_pending`), 588 ("`platform.plans` update: `tenant` for every regional tenant on the plan"), 620-628, 1078-1082 (variables). Code: `packages/server/src/domain.ts:368-381` and `app.ts:229-232` (an unfit setting answers `503` on every route), `packages/regions/src/keys.ts:68-73` (an unset key throws), `packages/regions/src/send.ts:63, 70` (`sendEnvelope` throws for a body over 1 MiB and for a bad timeout), `packages/server/src/routes/cron.ts:150-163` (a job that throws is counted and reported for each tenant).

**Verified in code** for the mechanisms; the deadlock is reasoned from the word "upserts", nothing is built.
1. Every sign-in, sign-out and member change in the EU now runs `region_mark`. If it raises (a session with no tenant on `app.<domain>`, a tenant whose region has no row, a tenant deleted in the same transaction), that write fails for EU users.
2. The upsert takes a row lock held to the end of the writer's transaction. Two transactions of one regional tenant that touch `sessions` and `revocations` in opposite orders (a replaced session against a policy apply), or a plan update against the reconciliation mark, can deadlock; one sign-in fails with `40P01`. A long transaction that ended sessions blocks every sign-in of that tenant.
3. Before the owner has made keys (no regional tenant exists), the sender in the EU cron must do nothing. As a job of the list it would throw `RegionKeyError` once per tenant per minute and be reported each time; if the variables join `settingsRefusal`, the EU answers `503` everywhere.
4. One tenant whose `tenant` body passes 1 MiB (branding, hosts) makes `sendEnvelope` throw. Uncaught, the run ends there every minute and nothing behind that row is delivered.
5. The two new routes get no `Origin` header and a body up to 1 MiB: the origin stage and the body limit must know them, or every delivery is refused (closed).

**The brief must require** (TS7ES01, TS7ES04, TS7ES05). `region_mark` never raises and returns at once for a null tenant, an unknown tenant and a control-plane tenant, reading the region from the row image the trigger holds. Marks are written without waiting on another writer (an insert-only table of marks that the sender folds, or an upsert in a fixed order with `lock_timeout` and the mark retried by reconciliation). With no pending row the sender reads no key and no endpoint; a missing key or endpoint with rows pending is `region_pending_failed` with a fixed code, a throttled report and no heartbeat. No new variable is added to `settingsRefusal` for a control-plane deployment. Each row of a run is sent inside its own `try`.

**Test.** `marks.test.ts`: sign-in on `app.<domain>`, sign-in of an EU tenant, staff deletion of a regional tenant all succeed and leave the expected marks; two transactions marking in opposite orders both commit. `sender.test.ts`: with every `REGION_*` and `CONTROL_PLANE_*` variable unset and no regional tenant, the EU cron call answers as before and reports nothing; an oversize body is one failed row and the next row is delivered. `pnpm kpi:k4 --gate` with the triggers in place.

---

## 14. Low — Smaller points, each verified in the text

1. **Copies of a deleted tenant stay.** `tenant_fn.purge_tenant` and `purge_tenant_batch` walk schema `tenant` only (`0090_functions_search_path_pg_temp.sql:48`, `1135_purge_batch.sql:41, 97`); reconciliation is driven by the tenants that exist, so nothing removes rows of a tenant that is gone or left. Member addresses and names stay in the home database after a deletion. Require: `removed` deletes every `region.*` row of the tenant; the regional housekeeping compares its tenant ids with a signed list from the control plane; a test deletes a regional tenant through the staff procedure and finds no row in any `region.*` table. (TS7ES03, TS7ES09; TS7F for the move.)
2. **Canadian tenants.** Design 421-423: `ca` is served by `na` and has "dedicated Canadian databases only"; design 552-553 puts the copies (member address and name, session hashes, usage) of every tenant the region serves into the region's shared home database. For a `ca` tenant that is a United States database. The brief should say so in `docs/THREAT_MODEL.md` and `docs/HUMAN_TODO.md`, or keep such a tenant's member and session copies in its own database.
3. **Search path.** Design 862 (which 912 applies to 3.4) and 974 write `set search_path = pg_catalog, platform` and `pg_catalog, region`; tenancy §3 requires `pg_temp` last and schema-qualified type names for every `SECURITY DEFINER` function in either database. Require the contract's form and no dynamic SQL.
4. **Text that reaches a table or a log.** `region_pending.last_error` (design 892, 919) must hold a status and a fixed reason, never the answer's body; `REGION_SYNC_HEARTBEAT_URL` is a secret address and must not appear in an error or log; "`runtime` is the row of `tenant_runtime` as JSON … so columns added later travel without a code change" (design 609) sends any later column to every region: require a named list of keys. The token itself does not travel (design 611); the test of Q31.61 already checks it, and should also check that the hex form and the text encoding match what the middleware computes.
5. **Provisioning.** When `regionSyncNow` with `setup` times out, the mark left by the trigger is delivered by the sweep without `setup`: the tenant resolves in the region with no configuration and no owner role. Require that a tenant whose copy says setup is owed is not served, and that the admin role is still given only while no configuration version exists, under the lock `provision.ts:280-292` uses today.

---

## What was not looked at

- `packages/db/src/platform-api.ts` beyond its method names; `packages/db/src/index.ts`, `role-safety.ts`, `client-role.extras.json`, `docs/DECISIONS.md`, `docs/ARCHITECTURE.md`, `tools/checks/index.json` (conflict markers in the working tree; not needed for a finding, and not read from the branches).
- A file-by-file comparison of `origin/claude/final-build-ts7b` with the working tree: the tree's staged TS7B files were read (`regions.ts`, `region-scope.ts`, `guard.ts`, `tenant-db.ts`, `registry.ts`, `provision.ts`, `routes/cron.ts`).
- The portal API (`platform.portal_domains`, `portal_domain_resolve`), the public API under `/api/v1` and its key usage (`api_key_usage_add`), the inbox, schedule-hook and OAuth route tables of the platform: all are read from the platform today and the design does not copy them, so they need the EU in a regional deployment; whether they fail closed there was not checked.
- Where the job queue lives and whether the regional drain needs the platform; the cron's `job_cursor_get/set` is a platform call (`routes/cron.ts:143-145`), which Q31.69's test will meet.
- The sign-in library's own code (cookie format, `databaseHooks.session.create.after`); only its use in `handoff.ts` and `instance.ts`.
- `docs/THREAT_MODEL.md`, `autobuild/CHAIN.md`, the staff console's suspend, close and member-removal procedures, and every writer of `platform.usage_daily` for a regional tenant outside `packages/server`.
- TS7F's move between regions (design 2.31 on).
