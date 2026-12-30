# Independent review of track TIMPL1 (the shelf of learned profiles)

Reviewed: `git diff origin/main...HEAD` in `/tmp/claude-0/s/270679771557/scratchpad/timpl1-review` (head 6c12449ac). Read-only; nothing was run, no database, no test.

## Verdict

**May merge after repairs.** One must-repair, and it is operational, not an isolation defect:

- **M1.** `4032_intake_profile_offers_profile_idx.sql` must say `create index concurrently if not exists`. Without it the migrator's own repair of a half-built index does not apply to this file.

I found no way for one workspace to read, change or withdraw another workspace's offers, no way to publish without the staff permission `intake.profiles`, and no weakened existing test. Two things need an owner's decision (S1, S2). The rest are notes.

## Findings

### M1 (must): a stopped build of the index in 4032 blocks every later migration until someone drops it by hand

- **Where:** `packages/db/migrations/platform/4032_intake_profile_offers_profile_idx.sql:5`; `packages/db/src/migrate.ts:351-354` (`concurrentIndex`), `:386-392` (`runStatement`), `:204-206` (`isTransient`).
- **Verified by reading:** the migrator finds and drops an invalid index only when the file matches `create [unique] index concurrently if not exists <name> on <table>`. 4032 has no `if not exists`, so `invalidIndex()` answers null for it.
- **What happens:** `create index concurrently` waits for every older transaction of the database, under the migrator's `lock_timeout`. A timeout (55P03) or a lost connection leaves an invalid index. The migrator calls that transient and retries; the retry runs the same statement and fails with 42P07 (relation already exists), which is not transient. Every later `pnpm db:migrate` fails the same way until a person runs `drop index concurrently platform.intake_profile_offers_profile_idx` on the platform database.
- **Known to the track:** the S06 review and `docs/BUILD_REPORT.md` accept this "as with 1100 and 1101" and give the manual command. I rate it a must because the repair is three words now, and the file can no longer be edited once a hosted database has applied it.
- **Smallest repair:** add `if not exists`, as `0502_signin_session_index.sql` and `tenant/3617_inbox_identities_lead_idx.sql` do. The checksum changes, so local and test databases that already applied 4032 must be rebuilt. The build report says no hosted database has run it.

### S1 (should, owner decision): the text of a published profile can outlive its workspace for ever, and staff cannot delete it

- **Where:** `packages/server-admin/src/procedures/delete.ts:143-148`; `packages/server-admin/src/procedures/intake-profiles.ts:403-421` (`retire`, comment at 409); design L9; `leaving.test.ts` "deleting: a workspace takes its offers with it".
- **Verified by reading:** `deleteTenant` deletes the workspace's offers and leaves the profile `published` with that workspace's text. `retire` keeps the text in the row. No staff procedure sets a profile's body to null; only `platform_api.intake_profile_withdraw` does, and it needs an offer of a workspace that still exists.
- **What happens:** staff confirm a header that turns out to be a person's or customer's name (the threat model admits this, row CF-8 (TIMPL1S06) point 2). If the offering workspace withdraws, the text goes. If it is deleted instead, or never acts, the text stays published to every workspace, and after `retire` it stays in the table. Only hand-written SQL removes it.
- **Why it is a decision:** L9 says "what is published stays, as it holds nothing of it", and the tests assert it. The same paragraph deletes the text on withdrawal because it is the workspace's.
- **Smallest repair, either one:**
  - in `deleteTenant`, withdraw the workspace's published offers through the same rule as `intake_profile_withdraw` before deleting them; or
  - let `retire` (or a fifth staff procedure) delete the text.

### S2 (should, scope): nothing in the product calls the four functions yet, so several claims cannot be checked in this track

- **Verified by grep:** the only non-test callers of `intake_profile_offer`, `_offers_of`, `_withdraw` and `intake_profiles_by_signature` are the wrappers in `packages/db/src/platform-api.ts:1135-1175`. There is no call site in `packages/server/src` or `apps/`. The spec says so ("Nothing calls the functions until TIMPL").
- **What follows:** these are unproven here and belong to TIMPL's own independent review:
  - "the server passes the session's tenant";
  - L1, no offer in a support session;
  - L4, the check of a header as the file has it;
  - the sharing setting;
  - the offer id coming from `newId()`.
- **Until then:** the platform side trusts whatever calls it as `erp_client` (threat model CF-8). The only gate between an offer and all workspaces is the staff member who confirms headers.

### Notes

- **N1. Signatures and the name survive a withdrawal** (`4030:254-256`, `273-275`). A withdrawn offer keeps `signatures`; a withdrawn profile keeps `signatures`, `name` and `published_by`. A signature is a hash over all headers of the workspace's table, mapped or not, so a guess of the headers can be confirmed against it. A withdrawn profile is not answered to workspaces; staff `get` shows its signatures. DECISIONS records this as intended ("which hold no text"). "The text is in no row" therefore means body and unfamiliar headers only.
- **N2. A workspace's own second offer does not keep a profile** (`4030:268-271`, `o.tenant_id <> p_tenant_id`). After `replace: true` with the same workspace's newer offer, withdrawing the older offer withdraws the profile that holds the newer text and sends the newer offer back to `offered`. Safe side, tested on purpose for equal texts; staff must publish again.
- **N3. One stuck row lock stalls the whole shelf** (`4030:227-228`). `intake_profile_withdraw` takes the shelf's advisory lock, then waits for the `platform.tenants` row with no `lock_timeout`. Any long transaction that holds that one row blocks every withdrawal, the four staff changes and `deleteTenant` for all workspaces. The lock order itself is right (the reverse would deadlock with `deleteTenant`). A `set local lock_timeout` in `changeShelf` and in the function would bound it.
- **N4. The 1,000-offer limit has no reset** (`4031:41-46`). After 1,000 offers, withdrawn and rejected ones included, a workspace gets `TOO_MANY_OFFERS` for ever; only SQL helps. SQL as `erp_client` with another tenant's id could use up that tenant's allowance (the class CF-8 admits).
- **N5. Staff lists have no index to use** (`intake-profiles.ts:211-218`). `offers` filters by `state` and orders by `(offered_at, id)`; the only indexes are `(tenant_id, offered_at)` and the partial one on `profile_id`. It is a sequential scan and a sort per page, on top of the admitted cost of parsing 50 bodies of 64 KB. The table is bounded per workspace (1,200 rows).
- **N6. The seeded "every order of leaving" case proves less than its title** (`review.test.ts`, about lines 500-510). `isOffered` is true for any offer of any workspace and state that holds the word, so it does not prove that a published offer of another workspace with the same body stands behind the profile. The fixed `case 37` cases in both halves do prove it.
- **N7. `docs/acceptance/suites.json` still records `verify` as `fail` with `timedOut`** (1,001 s limit). The track rests on a plain `pnpm verify` reported in prose as exit 0. I did not re-run it.

## Verified by reading the code

**SQL functions (4030, 4031)**
- All four are `security definer` with `search_path = pg_catalog, platform, pg_temp`, types schema-qualified, no dynamic SQL.
- Execute is revoked from public and granted by name to `erp_client` and `erp_admin`, as design section 7 and HOWTO say. The three helpers go to `erp_admin` only.
- `erp_client` gets no table privilege. Staff work as `erp_admin` directly on the tables.
- `_offer`, `_offers_of` and `_withdraw` filter by `p_tenant_id`. Another tenant's offer id does nothing and raises nothing.
- The existence of a foreign offer id can be inferred at the 50, 200 and 1,000 limits. This is admitted, and ids are random.
- `intake_profiles_by_signature` reads only `intake_profiles`, which has no tenant column, and returns id, name, version, signatures and body.
- Refusals are bare codes. The pre-checks mirror the table checks, so no "failing row" detail can be reached.

**State machine and races**
- Every change takes the advisory lock first and reads state in later statements under READ COMMITTED (no other default isolation is set).
- `openOffer` locks the row and requires `offered`. Two publishes, publish against withdraw, and publish against reject all serialise.
- Rejected to withdrawn is the only move from a closed state, and it only deletes.
- I found no lock ring with `deleteTenant`: it takes the advisory lock late, but holds nothing the shelf code waits for.

**Publish check**
- What is stored is the parsed body.
- Every key is checked against the newest published template version.
- Signatures of the row and body are compared as sets.
- Every entry of the offer's own list must pass `listedIssue`.
- `confirmHeaders` must equal the offer's list joined with what the staff side derives itself.
- Staff see the whole parsed body; `hidden > 0` always refuses. An offer's text cannot change under an id, so staff cannot be made to publish text they did not see.
- Not enforced, and admitted in the threat model: ordinary-word headers that are names, four digits in a header, look-alike letters, and free content in the signatures, `columnCount`, order and repeats.

**Limits**
- Body 65,536 bytes; 1 to 20 signatures; 2,000 unfamiliar headers of at most 60 characters.
- 50 open offers, 1,000 in all, 200 remembered withdrawals per workspace.
- No bound on the argument of `intake_profiles_by_signature`.

**Staff side**
- All eight procedures are built from `adminProcedure('intake.profiles')` with feature `admin.core`.
- The four changes write their audit row in the same transaction with ids and codes; `confirmHeaders` is redacted; changing inputs are strict.
- The four reads are in `READ_ONLY_PROCEDURES`.
- No answer selects `tenant_id` or `offered_by`.
- Code sits in `api-contract-admin` and `server-admin`. The shared format is in `packages/server`, which the tenant side needs.
- `owner` by definition matches `tenants.restore` and `design.manage` (HOWTO step 1, both `OWNER_BY_DEFINITION` lists); `support` does not get it.

**Migrations**
- Additive only. 4030 then 4031 is safe; 4031 is `create or replace` with grants repeated.
- 4032 follows the `-- erp:no-transaction` convention, except for M1.

**Existing tests**
- Every modified existing test file only gained entries: `gate.test.ts`, `coverage.test.ts`, `no-record-data.test.ts`, `staff-roles.test.ts`, `tools/seed/platform.test.ts`, `platform-api.test.ts`, `client-functions.test.ts`, `world.ts`, `client-role.extras.json`.
- No file under `test/contract` changed. No `.skip` or `.only`, and no un-awaited `.resolves` or `.rejects` in the new files.
- The `intake_profiles_by_signature` case in `platform-api.test.ts` calls the function as the migrator inside a rolled-back plant, and as `erp_client` sees only an empty answer. The non-empty answer as `erp_client` is asserted on committed plants in `isolation/intake-profiles.test.ts` case 22.

**Project rules**
- Profile ids come from `newId()`; no SQL makes an id.
- Times are `timestamptz`; no SQL joins platform and tenant schemas.
- The permission's texts are in `en.json` and `ar-XB.json`.
- `packages/server` may depend on `@erp/intake`, and `packages/intake` is allowed only `money`.
- I saw no copied third-party code.

## Not read

- The bodies of `format.test.ts`, `wrong-bodies.ts`, `publish-check.test.ts`, and most of `procedures.test.ts`, `review.test.ts` and `intake-profiles-tables.test.ts` (titles and samples only).
- The diffs of `docs/ARCHITECTURE.md` and most of `docs/BUILD_REPORT.md`; `plan.json`; the step briefs; `timpl1-checks.mjs`.
- The `@erp/intake` internals behind `detectColumns` (how a single cell is classed as phone, date and so on).
- The gate middleware itself; I relied on the contract meta and the gate tests.
