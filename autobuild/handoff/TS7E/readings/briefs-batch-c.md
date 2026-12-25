# Batch C: briefs TS7ES03b, 03c, 04, 05 and TS7ESVC, read against the code (HEAD 782f41ec6, origin/main)

Read only; nothing was run or changed. V = verified by reading, I = inference. `brief:line` = file in autobuild/handoff/TS7E/planfix/steps/. Quoted words are the proposed text. Points of merge-main-2-forecast.md are not repeated, except where section 4 gives their text. 5 MUST, 14 SHOULD.

## 1. MUST

**M1. TS7ES04:14-17 - `@erp/server` does not depend on `@erp/regions`.** V: packages/server/package.json has no such line, pnpm-lock.yaml none under `packages/server`, packages/server/node_modules/@erp has no `regions`, no source outside packages/regions imports it; main does not add it. The import rules already allow it (.dependency-cruiser.cjs:213, 235). Neither file is in Owns, so the first import fails in typecheck and tests. TS7ES05 and 09 import it too.
- Owns, add: "packages/server/package.json (`@erp/regions`: `workspace:*`) and pnpm-lock.yaml (by `pnpm install`)".

**M2. TS7ES04:14-17, 32 - the heartbeat call fails `pnpm check`.** V: tools/checks/egress-only.mjs refuses a call of the global `fetch` in packages/server/src outside the files of tools/checks/egress-allow.json; only packages/regions/src/send.ts is listed there for this track. The gate has `verify.mjs --only check`. The brief gives the call no time limit either, and the cron waits for the pass.
- Owns, add: "tools/checks/egress-allow.json (one entry: the file that calls the heartbeat, with its reason)".
- Line 32, add: "GET, at most 3 s, redirects refused; a failure is one log line without the address and fails nothing."
- I: a call through `@erp/egress` would need no entry; I did not check whether its rules fit an operator's address.

**M3. TS7ES04:24-31 - a region without an address can stop the round of all others.** V: the brief says what happens without `REGION_ENDPOINTS` as a whole, not for a row whose region is missing in it (`na` set, tenants served by another region present). Such a row is claimed, gets a lease of 30 s and is never settled. It stays "untried" (TS7ES02a:28), and `untried_round` of 500 or `untried_change_s` over 60 stops the next page for every region (04:31). Rows without a failure also come first in each claim (02a:24).
- Line 29, add: "A row of a region without an address in `REGION_ENDPOINTS` is settled unsent with `region_pending_failed` (`no_endpoint`), as one of a region that is down."
- Line 45, add: "600 rows of a region with no address: the other region's changes go out and its round goes on".
- Today only `na` has a deployment (packages/db/src/regions.ts), so it is a gap of the code, not a failure of now.

**M4. TS7ES05:38 - no listed case fails when `expectFrom` is left out.** V: "a valid envelope signed by another region's key" is refused as `unknown_key` (packages/regions/src/sign.ts step 3) long before the sender is looked at (step 7). The rule in bold in line 23 is therefore untested.
- Line 38, add: "**an envelope whose `from` is `na` or `ap`, signed with a key that is in `CONTROL_PLANE_PUBLIC_KEYS`** (`wrong_sender`; seen red without `expectFrom`)".

**M5. TS7ESVC:15 and plan.json `protect` - the allowed migration repair is taken away.** V: the brief allows "a repair is a new file 3126 to 3129", but `protect` names the folder `packages/db/migrations`. autobuild/ab.mjs `protectDiff` (235) compares the folder with `git add -A`, so a new file counts as changed, and `protectRestore` (258) deletes it. ORCHESTRATOR_NOTES.md:37 says the opposite of the brief: "a new file 3126 to 3129 in a step of its own". 3125 is first proven in this batch.
- Line 15: "packages/db/migrations/**: a red that needs a migration is `STATUS: BLOCKED` with the cause; the orchestrator plans the new file 3126 to 3129 as a step of its own".
- TS7ESVD and VE have the same sentence and the same `protect`. VB and VF have the sentence but do not protect the folder.

## 2. SHOULD

**S1. TS7ES03b:23 - a lease has no holder, so one pass can end another's.** V by the text: `lease_end(p_key)` names only the key. Sequence: pass A stalls past 60 s, B takes the lease, A wakes and calls `lease_end('push')`, C takes it beside B. Two passes then hold `push_take` results: an older value can travel under a newer `issuedAt`, and TS7ES02c:22 adds "value minus seen", so the older report lowers the day. When the `push_done` of the newer report comes last, `value` equals `pushed` and nothing corrects the day until the next count. The migration cannot be edited later (ORCHESTRATOR_NOTES.md:37).
- Line 23: "`lease_take(p_key text, p_holder uuid, p_seconds int)` boolean and `lease_end(p_key text, p_holder uuid)`: ends only the holder's own lease; kept in `state` under `lease:<key>`".
- Line 40: "two holders of a lease; one that ran out cannot end its successor's".
- TS7ES09:19: "`lease_take('push', <new id>, 60)`; `issuedAt` is the time taken **before** `push_take`" (`createEnvelope` takes `now`, packages/regions/src/envelope.ts:66). That alone keeps an older value from a newer time.

**S2. TS7ES03b:26 - cleaning can drop usage that was never reported.** V: "usage older than 40 days" has no condition, while the touches, ended rows and removed tenants beside it have "never one the push still owes". A push that fails for 40 days (a wrong key, C27 lets the region go on) loses billed usage.
- "usage older than 40 days whose `value` equals `pushed`"; line 41: "an unreported row of 41 days stays".

**S3. TS7ES03b:26 - nothing removes `region.parts` of sets that never became complete.** V: 03a:25 keeps "the last complete version of each kind"; neither 03a nor 03b says that older or incomplete rows go. The key holds the version (design 3.5), and each hourly round makes a new one. I: up to 3 rows an hour per tenant if `apply` does not delete them.
- Line 26, add: "`parts` of a version that is not the last complete one of its kind and is older than a day (the version is a time)".

**S4. TS7ES03c:16, 20 - the pool cannot be made as described.** V: `newPool`, `poolOfUrl` and `POOL_SIZES` of packages/db/src/tenant-db.ts are private, and the file stands under "Do not change". What it exports (`openTenantPool`, `tenantPool`) goes through `guardRegion`, and so to the platform's list for an id no list has named: against line 33 ("closed port, every method answers"). What remains is a second pool to `na1` with copied constants, which `endTenantPools` would not close.
- Line 12, add: "tenant-db.ts (one added export: the pool of a given environment URL, without the region guard, for region-store.ts alone)"; take tenant-db.ts out of line 16.
- The statement limit is set inside tenant transactions only (tenant-db.ts:1048), so line 20 should add: "a statement limit of `TENANT_STATEMENT_TIMEOUT_MS` for each call".

**S5. TS7ES03c:19, 43 - nothing refuses the wrong home database.** V: the reviewer is asked "can the store be opened on a database of another region?", but no rule is given. `REGION_HOME_DATABASE=main` is accepted by the text, and in a regional deployment `main` "would be the EU's" (packages/db/src/env.ts, `mainOptional`). A URL of `na1` that points at another database is not noticed either, though each database knows its own id (`hosting.settings`, and `hosting.enter` raises `DATABASE_MISMATCH`, tenant 3001).
- Line 19, add: "`main` is unfit. The first use of a pool asks the database for its own id (`hosting.enter` with the nil uuid, read only); another id than `REGION_HOME_DATABASE` is `RegionStoreError` `DATABASE_MISMATCH`, and no function of `region` is called."
- Line 33, add both cases. I: the nil uuid leaves no row (a read inserts nothing, 3001).

**S6. TS7ES04:48 - "at most 5" statements cannot hold in the pass that begins a round.** I, counted from the text: cursor `regions.deliveries`, claim, `region_pending_oldest`, cursor `regions.reconcile` are 4. A pass that starts the hour adds `region_reconcile_mark` and the write of the cursor (6). TS7ES02a:29 also marks `databases` of each region when `p_after` is null, so a snapshot, a send and a `done` follow. A fresh scratch database is always at the start of a round.
- "with it and no regional tenant at most 5 in a pass that begins no round".

**S7. TS7ES04:49 - the fixture makes 5,000 fresh changes, not a round.** V: `region_mark_tenants` (3120) fires for each inserted row, so "rows made in one SQL statement" leaves 5,000 fresh `tenant` marks. They sort before the round and beside the 100.
- "(rows made in one SQL statement with `erp.region_quiet` = '1', then marked by `region_reconcile_mark`)".

**S8. TS7ES04:29 - a pass that fails early can end the process.** V: the pass is started and awaited only before the answer, while routes/cron.ts awaits other work in between and can throw there (`job_cursor_get`, line of `let after`). Only "each row" has a `try`. I: a rejection of the claim with nobody waiting is an unhandled rejection.
- Add: "The promise has its own `catch` from the moment it is made (`passFailed('cron:region-sync', …)`), and the route waits for it also when the sweep throws." Line 48, add: "a claim that throws: the sweep runs and the answer is as today".

**S9. TS7ES04:23-24 - what `REGION_ENDPOINTS` holds is not said.** V: the design (2.24) appends `/api/internal/region/apply` to it; the brief says only `na=https://…`. TS7ES06b, 10a and 11 read it, and a `404` would look like a region that is not set up.
- "`na=https://…` is the origin only; `regionEndpoint(region)` returns it with `/api/internal/region/apply`. An entry with a path, a user, a query, an unknown region, `eu`, or a region twice makes the variable unfit."

**S10. TS7ES04:27 - one key can still speak for two regions.** V: only "a key id under two regions" is unfit. The same public key under two ids in `na` and `ap` passes `loadPublicKeys`, and C24 says "a key speaks for one region only".
- "a key id **or the same key** under two regions makes the variable unfit". Test in sender.test.ts: no case covers `regionPublicKeys` in this step at all, so add "each variable: unset, unfit, twice named; no part of a value in a log line".

**S11. TS7ES04:33-34 - does `off` stop `regionSyncNow`?** V: line 33 ends "the pass" only. A stop switch that the staff console and (from 06b) signups pass by is a surprise in an incident.
- Add to 34: "It does not ask for `regions.deliveries`" or "with `off` it sends nothing and answers `delivered: false`, reason `off`". Recommended: the second, with a case.

**S12. TS7ES05:23 - the answer to a body that is too large is open.** V: `readLimited` returns null for it, so `verifyEnvelope` never runs and there is no code; TS7ES09:20 says `413` for the same case.
- "null from `readLimited`: `413`, logged as `too_large` without a key id". Line 38 lists it among the refusals: keep.

**S13. TS7ES05:39 - call 6,001 needs a clock that stands.** V: the limiter counts in windows that begin on the clock minute (route-limiter.ts `hit`), and the existing 601-call case fakes `Date` for that reason (route-limiter.test.ts). Without it, 6,001 calls that cross a minute give no `429`. The envelopes' `issuedAt` must then follow the faked clock.
- Add: "with `Date` faked at the start of a window, as the 601-call case of that file does".

**S14. TS7ES05:26 - the dropped caches have no test.** V: no line of "Done when" names it.
- Line 38, add: "after an `applied` `tenant` and `removed` body `hostChanges()` and `billingChanges()` have grown; after `stale`, `duplicate` and a refusal they have not".

## 3. Earlier findings that concern these briefs: all are in the corrected text (V)
- briefs-server.md: 1 (05:40), 2 (05:14, 21, 39), 3 (04:29, 45), 10 (04:16, 20, 34, 47), 11 (04:29, 48), 12 (05:26; the test is S14).
- briefs-migrations.md: 2 (03b:22, 03c:20), 4 (03b:25), 5 (03b:24), 9 (03b:12). briefs-sessions.md: 5 (03b:22, 26, 40), 8 (03c:20, 33).

## 4. Text for the forecast's points on these briefs
- 03b:24, add: "`database_tenants(p_database_id text, p_after uuid, p_lim int)` returning tenant ids by the rule of the platform's function (3022), over `directory`". Say there which of its two ways holds for `touched_at` null; that is a decision for the orchestrator, not for the builder.
- 03c and 04: nothing of the merge changes their files other than as the forecast says. main changed neither cron.ts, routes/cron.ts, route-limiter.ts, delete.ts nor procedures/tenants.ts (V: `git diff 8a8fd3a7b origin/main`).

## 5. Checked and found sound (V unless marked)
- Every path in the four gates and in "Done when" exists at HEAD, or is made by a step before. `K4_STEP`, `--target regions` and `check:migrations` exist; "six migrations" is right (3120 to 3125).
- `billing_state` (0641, 0645) gives enough dates for `billingAt`: `close_at` tells a trial from an overdue payment, `restricted_at` null a subscription's trial. `tenant_runtime` locks at `>` and `billing_state` at `<`: the five moments of 03c:35 catch a mix-up.
- `usage_now` of 03b:20 follows a count through add, report, snapshot and `done` without counting twice, also when the snapshot is read just before or after the report. Versions in microseconds fit a JavaScript number.
- 03b's items match `region_report` (02c), `shared_due` matches 07b, and the registry functions match 07c, `database_tenants` aside.
- Order of kinds, leases, `stale` as settled, `409` for `unknown_tenant` and `version_ahead`, and `removed` that is null agree between 02a, 02b, 03a, 04, 05 and 06b. Grants for `erp_admin` cover what `regionSyncNow` calls in the staff project.
- 04: `deleteTenant` returns from one transaction, so "after the commit" has one place; a `SHELF_BUSY` throws before it.
- 05: replay, wrong recipient and an older version are closed by `verifyEnvelope`, `inbox` and the versions of 03a.
- Not checked: how long the gates take against their limits (900 s for packages/db/test with nine contract folders).
