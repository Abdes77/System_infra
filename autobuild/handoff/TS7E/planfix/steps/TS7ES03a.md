# TS7ES03a · The region store: the tables, and applying a delivery

## Outcome
A region's home database can hold copies of hosts, tenants, members, sessions and database entries, reachable only through definer functions, and applying a delivery is safe in any order, twice, or cut off half-way (Q31.62; design 2.22, 2.24, 3.5).

## Read
- autobuild/SPEC.md "Corrections" C3 to C5, C10, C11, C22, C24; docs/design/part-31.md 2.22 to 2.25, 2.28, 3.5, 5.5
- packages/db/migrations/tenant/3001_hosting.sql (the model: a schema outside `tenant`, protected, reached by functions only; `hosting.set_state` puts the caller's tenant back) and packages/db/test/hosting/catalog.test.ts
- `RegionSnapshot` in packages/db/src/contract.ts and packages/db/migrations/platform/3123_region_snapshot_functions.sql (the bodies it receives); docs/contracts/tenancy.md §1.4
- packages/server-admin/src/restore/outside.ts; packages/db/src/tenant-tables.ts (header); tools/standby/tables.mjs (header)

## Owns
- packages/db/migrations/tenant/3121_region_store.sql; packages/db/test/regions/store.test.ts, store-catalog.test.ts (new)
- packages/db/test/client-role.extras.json; packages/server/test/isolation-inputs/definer-functions.ts (an entry per function: definer-temp-types.test.ts fails without); packages/server-admin/src/restore/outside.ts (entries for the `region` tables, `keep`: this is their classification for a restore; `TENANT_TABLES` holds schema `tenant` only)
- docs/contracts/tenancy.md §1.4 (one sentence), tools/contract-frozen.json, docs/DECISIONS.md, docs/THREAT_MODEL.md (row `CF-TS7E-2`)

## Do not change
- existing migrations; packages/*/test/contract/**

## Interfaces
Schema `region`, usage for `erp_client` alone (no staff code runs in a region). All tables of the track are made here, as design 3.5 with these differences:
- `tenants` also `billing jsonb, locked_at, seats int, preset_name text, usage jsonb` (the day rows of the body), `setup jsonb, removed_at`; `sessions` also every field of the sessions body, and `ended_at`; `members` also `removed_at`
- `usage (tenant_id, day, metric, value, set boolean, pushed bigint, primary key (tenant_id, day, metric))`; `touches (tenant_id, session_id, expires_at, pushed_at, …)`; `events (tenant_id, event, at)`; `ended (tenant_id, session_id, at, pushed boolean, …)`
- `databases (id text primary key, kind, host, region, state, sealed, version)`; `shared (key text primary key, value jsonb, fetched_at)` for platform data of no tenant (design pack, presets, exchange rates, playbooks); `templates` also `fetched_at`
- `parts` as in the design, and it keeps the last complete version of each kind of a tenant (rule 1; `pnpm region:switch` reads it)
- `directory (tenant_id uuid primary key, database_id, region, active)`: which tenants are here, no business data. Every table that starts its key with the tenant goes through `tenant_fn.protect`, except `directory`; `hosts`, `inbox`, `templates`, `databases`, `shared`, `state`, `directory` are a directory and bookkeeping

The forced policy also binds the owner, so a function over many tenants walks `directory` (or its batch) and sets the tenant for each step. Not allowed: a second policy, `row_security` off, an owner past row security, an unprotected `tenants`.

Functions (definer, `set search_path = pg_catalog, region, pg_temp`, types with their schema, no dynamic SQL, `EXECUTE` for `erp_client`; `app.tenant_id` set before a protected table and the caller's value put back at every exit):
- `apply(p_envelope jsonb)` returns `applied`, `stale`, `duplicate`, `unknown_tenant` or `version_ahead`; the last two keep nothing, not even the id. It is the only way members and sessions are written: `session_put`, `session_delete`, `member_put` and `member_delete` of the design do not exist. It takes the tenant's advisory lock (for `databases` one of its own), records the id in `inbox` (known: `duplicate`), notes its time in `state` key `last_delivery`, and follows these rules:
  1. a row changes only for a higher `version`; a part older than the last complete set of its kind, or than the tenant's `removed`, is `stale`; a version more than 300 s ahead of this database's clock is `version_ahead`, else one forged copy could never be overwritten
  2. when all parts of a version have arrived, in any order (the one with `last` says how many by its `part`), rows with a lower `seen` get `removed_at` (name and email emptied) or `ended_at`; they are not deleted, so a late older message cannot bring them back. A row written later has a higher `seen`, so no time from a body decides. A session with an **open touch** is left out: only a revocation ends it. Open: not yet pushed, or pushed less than 10 minutes ago by this database's clock, since a set read before the report may still be on its way (an envelope older than 5 minutes is refused)
  3. an ended session never comes back; a removed member does with a newer version. A revocation, `gone` or `session_end` for an id the region does not hold yet leaves its marked row or its row in `ended` all the same
  4. `only` bodies change their row and remove nothing else
  5. a null total limit in a body never replaces the copy's. A session with an open touch keeps the later expiry, but never past the new `absolute_expires_at` or the new `idle_seconds` from now
  6. members and sessions of a tenant without a row in `region.tenants` are `unknown_tenant`
  7. `removed` ends all sessions, removes members and hosts, empties name and branding, and keeps the row with `removed_at`; one older than the tenant's newest `tenant` body is `stale` and ends nothing; a newer `tenant` body brings the tenant back
  8. `databases` come whole: an entry that is missing is deleted
- `resolve_host(p_host)`, `tenant_get(p_tenant_id)` (all of a tenant's copy), `tenant_database(p_tenant_id)`, `sweep_tenants(p_after, p_lim)`: never a removed tenant; `resolve_host` also none whose copy has a `setup` that is not done
- `setup_done(p_tenant_id)`
- `session_check(p_tenant_id, p_token_hash)` returns all session fields with `is_member, email, name`; not an ended or expired one. `session_ended(p_tenant_id, p_token_hash)` boolean: the copy of this token is there and ended (TS7ES08b refuses it on the sign-in routes too, until the platform's row is gone)
- `session_end(p_tenant_id, p_session_id)` (writes `ended`; true when a live copy was ended by it); `session_touch(p_tenant_id, p_session_id)` returns the new expiry or null, by the rule of `signin_session_touch` (0501) under the row's lock and by this database's clock, so no server's clock counts: not for a support, ended or expired session; a null total limit is set first; it moves only with less than 90 % of `idle_seconds` left, never past the total limit. It upserts `touches` (`pushed_at` null) when it moved the row or set the limit

## Rules
- The code wins over this brief in names and paths, the requirement stays; say each difference in the report. Track TS6B is not merged: use nothing of it. Existing code first (autobuild/RULES.md, builder rule 14).
- New lines at the end of docs/DECISIONS.md start `- TS7ES03a: ` (choices this brief left open); never open that file whole (`tail -n 20`). Shared documents and lists get added lines only.
- No log line, error or answer holds a key, a token, a sealed value or a URL with a password. No hosted service is touched.
- A contract change follows docs/HOWTO.md "How to change a frozen contract": only the clause named here, `pnpm contract:record`, then its `- CONTRACT` line with `review: autobuild/reports/TS7ES03a.review.md`.
- Tests run beside the whole suite: own tenants, own databases (`regionScratch`, `twoRegions`), moved clocks instead of sleeps, no file over 20 seconds unless this brief says so. Long output goes to `.tmp/`. Stop every server you start.
- A migration committed by an earlier step is never edited: a repair is a new file. Your own may be edited inside this step only; then rebuild the local databases (docs/HOWTO.md "Add a migration").
- The report ends with `For docs:`, `For HUMAN_TODO:`, `For THREAT_MODEL:`, each filled or `none`.

## Done when
- The checks of a step inside a batch, each once, nothing heavy beside it, output in `.tmp/`: `pnpm test:contract packages/db/test packages/server-admin/test tools/standby/test/tables.test.ts packages/server/test/contract packages/records/test/contract packages/permissions/test/contract packages/config/test/contract packages/blocks/test/contract`, `pnpm test packages/server/test/isolation`, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0. A folder of these that is named again below needs no second run. The full `pnpm verify` is owed by batch B and proven by TS7ESVB: do not run it (this stands in place of builder rule 7). The report has the line `Full verify: owed by batch B` and no line that starts `Verify:`. A failing test your change cannot touch: run its file alone, note it under `Flaky:` with both results, then run the red command once more; when it is red again, stop and report BLOCKED
- `pnpm db:migrate` twice, `pnpm db:migrate --target regions` and `pnpm check:migrations` exit 0
- store-catalog.test.ts: every table of `region` is in the list above, protected (exactly one policy, forced) or named as directory with a reason; both application roles get `42501` on each statement kind of each table; every function has the fixed search path and its grant
- store.test.ts, `apply`: every kind in every order of two versions, with 1 and 3 parts, with a part missing, with the same id twice, and cut off by a rollback; rules 1 to 8, each with a case that fails without the rule; a `removed` that arrives after a newer `tenant` ends no session; a session and a member ended or removed before their copy arrived stay out in every order; an idle session worked on through an outage of 3 hours survives the first set that lacks it; a touch marked as pushed (`pushed_at` set by hand here), then a complete set with the old expiry and one without the session: `session_check` still gives the later expiry, and 11 minutes later the same sets count
- store.test.ts, the other functions: a case for each, `session_touch` at 91 % and 89 %, a second one right after (null, nothing moved), 20 at once (one move), a copy with null limits (it gets its limit, keeps it when the next body says null, and is refused after it), a support copy with a forged expiry 3 hours ahead; `session_ended` before, after, for an unknown token and under another tenant; tenant A's token hash under tenant B gives no row; in a transaction with tenant A set, each function called for B leaves `app.tenant_id` at A and only A's rows readable; `sweep_tenants` answers with no tenant set
- `pnpm test packages/server-admin/test/restore/outside.test.ts tools/standby/test/tables.test.ts packages/db/test/security` exit 0
- `pnpm test:contract packages/db/test/contract` exits 0; tenancy §1.4 has the sentence of design 6.3 with its `- CONTRACT` line

## Out of scope
Functions for usage, the push, shared data and cleaning (TS7ES03b); TypeScript (TS7ES03c). K1 and K4 run in TS7ES03b, when all functions are there.

## For the reviewer
- You did not see the work. Run the step's own test files and those your corrections touch, not the folders of the first "Done when" line, a `kpi:` command or the full `pnpm verify` (the gate runs the first two again after you, the batch's last step the third); instead `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
- Write your own table of two messages (kind × kind, older and newer, arriving in both orders) and check it against `apply`. Can a revoked session, a removed member or a closed tenant come back? Does any function touch a protected table before `app.tenant_id` is set, or leave it set to another tenant?
