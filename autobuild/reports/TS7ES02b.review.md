No changes needed.

No file was changed by this review; only this report was written. The builder's run of the step stands.

## Frozen files

- Changed by the step, as its brief names: `docs/contracts/tenancy.md` (full path `/home/user/System_infra/docs/contracts/tenancy.md`): §3, four new rows (`region_snapshot`, `region_setup_put`, `region_setup_state`, `region_setup_done`) and one sentence more in the row of `provision_tenant`. Its `- CONTRACT` line in `docs/DECISIONS.md` has sha256 `a438cd0c167152699138dff82bf555a02fd4bf2e1ac23347fda8489b7f988cb7`, which is the file's (`sha256sum`) and the one in `tools/contract-frozen.json`. The rows were compared with the SQL sentence by sentence: they say what the functions do.
- Not changed (`git diff --stat dfaccfdbeb cb759a4ea5`): `packages/db/test/contract/**`, `packages/server/test/contract/**`, `packages/db/migrations/platform/3120_region_sync.sql`, `packages/db/migrations/platform/3122_region_queue_functions.sql`, `autobuild/steps/ts7e-batch.mjs`, `autobuild/steps/ts7e-tests.json`. I changed none of them either.

## Commands run (on commit cb759a4ea5, one at a time)

- `pnpm vitest run packages/db/test/regions/snapshot-functions.test.ts packages/db/test/regions/triggers.test.ts`: exit 0, 2 files, 36 tests.
- `pnpm vitest run packages/server/test/isolation/regions.test.ts packages/server/test/isolation/client-functions.test.ts packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-role.test.ts`: exit 0, 4 files, 1,013 tests.
- `pnpm test:contract packages/db/test/contract`: exit 0, 7 files, 1,555 tests.
- `pnpm vitest run packages/server/test/regions packages/server/test/signup packages/db/test/regions/placement.test.ts` (callers of `provision_tenant` outside the step's selection): exit 0, 24 files, 279 tests.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (9.7 s, 21.6 s, 125.0 s).
- Not run, as the brief says: `ts7e-batch.mjs run`, any `kpi:` command, the full `pnpm verify`.

## What was looked for, and how

**The version and the rows.** Read, then tried with a test file of my own in a `twoRegions` database (deleted afterwards, the working tree is as the builder left it): the client runs `region_snapshot` in a statement that first waits one second; a member is committed meanwhile. The body holds the member and its version is later than the commit. With the function altered to `stable` in that database the same body misses the member and still has the later version: the fault the brief describes, so `volatile` is what carries the promise, and the probe can tell the two apart. Not added to the suite: it needs a real wait and would be the first case to fail under the load of the batch.

**`provision_tenant`.** The body of 3123 compared with 3111 by `diff`: the five lines of the announcement and nothing else. No migration after 3123 replaces the function.

**`region_setup_put` and a move.** Tried in the same database: a put that arrives while a move to `eu` is open waits and is then refused with `REGION_CLOSED`, with no row left; a move that arrives while a put is open waits for it, and the move's trigger (3122) then takes the setup away. Two puts at once are the builder's own case.

**The bodies, field by field.** `runtime` and `lockedAt` against `tenant_runtime` (0090: the same expression as `locked`), `billing` against the eleven columns of `billing_state` (0641, stable since 0645), `hosts` against `resolve_host`, `usage` against the window of `usage_now`, `seen` against the key of 3122. The dates of `billing` and `lockedAt` are enough for TS7ES03c to work out every later state: the trial rules travel while the state is `trialing`, and no state becomes `trialing` by time alone. Times keep their microseconds and are written in the zone of the connection (tried with `Asia/Kolkata`, `datestyle` German: still ISO 8601, with `+05:30`), so a reader parses them and never compares the text.

**The sessions body against `getSession` and `authenticate`.** They read of the row: id, token, created and expiry time, tenant, support staff id, host, and through `readSessionSignin` and `touchDue` the methods, sign-in time, stay-signed-in, idle seconds, total limit and pending; of the user the id, the address and `twoFactorEnabled`; of the member the name and address. The body has each of them, the token as its hash, the tenant by the call, and the address and name in `members`. Not in it, rightly: `ip_address`, `user_agent`, `updated_at`, `active_organization_id`, `handoff_id`. Every column it reads is in the `when` of the trigger of 3120 or has its reason in triggers.test.ts.

**What the client role learns beyond CF-1 to CF-10.** As row `CF-TS7E-1` says, and nothing more was found: of a regional tenant the sessions in one list (CF-3 gives them user by user, both without the token), the SHA-256 of each token, members in pages of 1,000, the day rows of use, the open setup, and the ids and states of retired databases. The hash opens nothing: the platform finds a session by the token, and the cookie carries the token. The sealed value is the one `database_endpoint` gives `erp_client` for the same id, retired ones included (that function has no filter on the state; the builder's case compares the two values), and only for the role `client`; `erp_admin` and the migrator hear `NOT_ALLOWED`, and no other login has the right to execute. A tenant the control plane serves answers `removed` for every kind, so the swaps of platform-api.test.ts (declared without `trusted`, stricter than their comment says) see nothing of B.

**The rules of CF-1.** Four definer functions with `pg_catalog, platform, pg_temp`, every type named with `pg_catalog`, no dynamic SQL, no backslash in a body, none overloaded, grants by name; the catalog cases of client-functions.test.ts passed with them.

**Honest tests.** Every "Done when" item has its case with exact lists and values, nothing mocked. Read against the SQL clause by clause: taking away the filter on the domain's status, the region of a revocation or of `seen`, the tenant of a session, the role of a credential, the check of the login, the two hours or the announcement each turns a named case red. The isolation case compares two tenants of one database in both directions and asks for the other's member and session by id.

No stub, no TODO. Nothing copied: `THIRD_PARTY.md` needs no row.

## Notes for later steps (no defect of this step)

1. **tenancy.md §1.3 still says the client role cannot "take more than 200 rows or keys in one call".** Through `region_snapshot` it takes 1,000 members or sessions of a regional tenant. The row of §3 and `CF-TS7E-1` say so; §1.3 is not a clause this brief names, so it was left. For TS7ES11 (or the docs step) to give §1.3 its exception, with a `- CONTRACT` line.
2. **`region_setup_done` also ends a setup that is only announced** (the builder's note). After that a put changes nothing and the workspace stays unfinished with `done`. TS7ES04 calls it only on `setup: 'done'`, and TS7ES06b answers that only after the real setup ran; a guard in the function (`setup ? 'ownerUserId'`) would make it hold against a wrong call too. For TS7ES11 to decide.
3. **The builder's note on `TENANT_NOT_FOUND` does not hold, and nothing needs doing:** `billing_state` is stable and reads with the snapshot of the statement that found the tenant; `tenant_runtime` is volatile, reads later and returns no row for a tenant deleted meanwhile, which gives `removed`.
4. **docs/HOWTO.md line 2974** still sends a migration that replaces `provision_tenant` to the body of 3111. It is 3123 now (the builder's `For docs`). A body taken from 3111 would lose the announcement; the cases "a signup of `na`/`ca` is announced" would fail on it.
5. **`tenant_runtime` inside the `tenant` body reads a moment later than the rest** (it is a volatile SQL function). A change between the two has its own mark and a later body, so nothing is lost; TS7ES03a should not assume `status` and `runtime.status` of one body are always equal.
