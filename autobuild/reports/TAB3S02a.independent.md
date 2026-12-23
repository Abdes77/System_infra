# Independent review of TAB3S02a (Opus, high, read only)

It is asked for by the chain session and does not replace the required review TAB3S07.

Review of TAB3S02a (commit 9984d5bb7). I read the code and briefs and ran catalog queries on the local databases. I changed no file and ran no suite.

**There is nothing at MUST.** 4320 to 4322 can stay byte for byte as they are. Do not edit them and do not rebuild databases. Whatever SQL you accept below goes into the unwritten 4323 (finding 1) or a new repair file from 4325 (findings 2 and 3).

## Findings (all SHOULD)

**1. SHOULD: a touch can be counted on another owner's row. Settle this in 4323.**
- Where: `packages/db/migrations/platform/4320_experiment_policy.sql:127`, primary key `(kind, test_id, version, code, day)`. `tenant_id` is not in it.
- Evidence:
  - Brief TAB3S02c, point 2, refuses only "a test that the index holds under another tenant". A platform test, the nil uuid, or a tenant test whose index row is not written yet is not in that index.
  - Called with a tenant id and such a test id, a plain `on conflict … do update set count = count + 1` raises the other owner's row.
  - If the wrong caller comes first, the real owner's refusals land on that tenant's row. They are then missing from `experiment_touch_counts` and are deleted with that tenant.
- Correction: no table change. In 4323 use `on conflict (…) do update … where experiment_touches.tenant_id is not distinct from excluded.tenant_id`, and raise `TEST_TAKEN` when no row came back. Add a test with a platform test id and the nil uuid passed together with a tenant.

**2. SHOULD: two kinds of wrong apply row can be stored, in both homes.**
- Where: 4320:87 and :91; `packages/db/migrations/tenant/4322_tenant_experiment_applies.sql:32` and :36.
- Evidence:
  - `by = 'ai'`, `'kind'` or `'watch'` with `test_id` null is accepted. Q43.308 says "Without a test only staff apply".
  - A row with a `test_id` accepts any `version` of 1 to 200 characters, `a` included. TAB3S08a applies only a challenger.
  - The brief did not ask for these checks, so this is hardening and not a deviation.
- Correction, one file per home from 4325: `check (test_id is not null or by = 'staff')` and `check (test_id is null or version in ('b','c','d'))`.
- `experiment-policy-tables.test.ts` must follow. It compares the check list with the catalog, stores a 200-character version with a test id, and stores AI rows without a test.

**3. SHOULD: no index serves two later readers of `platform.experiment_applies`.**
- Where: 4320:109 to 112. The catalog shows only the primary key, `(test_id)` and `(kind, subject, at desc)`.
- Evidence:
  - TAB3S10b's rule `experiment_undo_blocked` looks for rows with `undone_at` null and `undo_refused_at` in the last 7 days, "whenever it was applied". Its Done-when says "the plan of each statement uses an index".
  - TAB3S10a's `applies.list` can be called without any filter and pages with a cursor.
  - S10a says "no migration", so nobody is planned to add an index.
- Correction from 4325: a partial index on `(undo_refused_at) where undone_at is null and undo_refused_at is not null`, and an index on `(at desc, id desc)`. The exact index list in the tables test must follow.

**4. SHOULD: a late touch can outlive the deletion of its tenant.**
- Where: `packages/server-admin/src/procedures/delete.ts:139`. Touches are deleted before `platform.tenants` (line 147), and there is no foreign key.
- Evidence: a touch that commits between those two statements stays for ever. TAB1 met the same race for its index rows and added a cleaner (`forgetTenant` in its `close.ts`); touches have none.
- Correction: move the delete of the touches to after the delete from `platform.tenants`. In 4323 look the tenant up with `for key share`, as TAB1's `experiment_index_put` does. A late touch then waits and ends as `TENANT_NOT_FOUND`. No migration is needed for the move.

**5. SHOULD: the contract text does not have the two functions.**
- Where: `packages/db/test/contract/platform-api.test.ts:26-27` against `docs/contracts/tenancy.md` §3.
- Evidence:
  - The record line names the clause "§3, the list of platform functions". §3 says the test is written "from this table".
  - I checked each name of `FUNCTIONS` that contains an underscore. All are in tenancy.md except `experiment_policy` and `experiment_touch_counts`. The T06B and T06C additions each came with their §3 row.
- Correction: two rows in §3, then `pnpm contract:record` and a record line for `docs/contracts/tenancy.md`. TAB1's branch has the same gap for its four functions, and TAB3S02c will have it for `experiment_touch`. One joint change after the merge would do.

**6. SHOULD: the threat model does not say what a misused client process learns.**
- Where: `docs/THREAT_MODEL.md:228` (CF-8).
- Evidence: the functions were added to the surface and test columns only. The worst-case column was not changed. The verdict column still says every call is "keyed by tenant", which is not true of `experiment_policy`. That function gives any `erp_client` SQL the stored mode and all staff limits, price floors among them, of any kind whose name it knows.
- Correction: add to the worst case "the mode and hard limits of a known kind, the refusal counts of a known pair of tenant and test", and say that the policy belongs to no tenant.

**7. SHOULD: a test plants shared rows against the track's lock order.**
- Where: `packages/db/test/experiment-policy-functions.test.ts:111` and :120. One open transaction inserts `family:price`, then `family:offer`.
- Evidence: the key order that `policyIn` must follow (TAB3-common, lock order point 4) is offer, then price. Test files run in parallel on one database. Once TAB3S03c's tests write family rows, the two orders can deadlock. Nothing collides today.
- Correction: plant `family:offer` first and swap the expectations. In `alone` (line 64) lock the rows `order by kind for update` before the delete.

## Checked and in order
- **Rights:** `erp_test` shows exactly what the report states. The tables carry no grant to public or `erp_dispatch`, nobody but the owner holds TRUNCATE, and neither function is executable by public.
- **Functions:** `search_path` has `pg_temp` last, names are qualified, there is no dynamic SQL, and nulls answer nothing (a null kind answers the family rows). The confirmer, reason and history are never returned.
- **Tenant isolation:** row security is enabled and forced on `tenant.experiment_applies`, and `tenant_id` is first in the key and both indexes. The restore entries (`keep` in both lists) are present.
- **Later writers:** every row I traced in S02c, S03b, S03c, S05, S08a and S08b fits the tables. That includes a lock row with `rev` 0, a refused undo followed by one that works, an undo by `kind`, and `for share` or `for update` with the rights left. TAB1's lengths for kind, subject, ref and content fit too.
- **Migrations:** they are additive. The checksums recorded in `erp_dev`, `erp_test` and the split databases equal the files.
- **Tests can fail:** each check is tried again on a copy of the table without it, the check list is compared with the catalog, and rights are proven by running each verb.
- **Record line:** the sha256 in `docs/DECISIONS.md` equals the file, and `node tools/checks/frozen.mjs` passes.

## Could not verify
- Any test result, the second run of the migrations, or the split-target timeouts the builder reported: I ran no suite, as you asked.
- Findings 1, 4 and 7 come from reading. I did not reproduce the races, and 4323 does not exist yet.
- The TAB1 comparison used `origin/claude/final-build-tab1-engine` at 715c57ccf, not a merged tree.
- The review file named in the record line, `autobuild/reports/TAB3S07.review.md`, belongs to a later step, so `frozen.mjs --reviewed` was not run.
