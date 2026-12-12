# TRST1 merge of main: independent review (Opus, did not see the work)

Scope: the merge `656537cf` of `origin/main` (`9a883512`) into `claude/final-build-trst1` and the
commits after it (`0e67d58b`, `d1804565`, `39bf9850`, `3b99fc10`, `c478bbde`). Read with
`git diff 656537cf^1 656537cf` and `git diff 656537cf^2 656537cf` per file, `git show` of each
later commit, the builder's report `autobuild/archive/TRST1/reports/TRST1-merge.md`, design
`docs/design/part-38.md` (2.1 to 2.12) and design part-02 2.15 (the record layout).

This report is the review the record line of `docs/contracts/tenancy.md` (§1.7, sha256
`cbe8c46a…`) in `docs/DECISIONS.md` names (`review: autobuild/reports/TRST1merge.review.md`;
`tools/checks/frozen.mjs --reviewed` finds it under `autobuild/archive/<run>/reports/`, as it finds
the track's step reviews).

## Problems found and fixed

1. **Major, data consistency: a restore while the tenant's records are `copying` (fixed).**
   The merge classifies `storage_state` as `guard` and `records_copy_dirty` as `transient`. While
   a tenant is `copying` (the online step `0250_records_split` is moving it), both record tables
   (`records`, `records_v2`, and their index tables) are `restore`, but the ids the copy engine
   still has to copy again (`records_copy_dirty`) are neither restored nor cleared. With the same
   `copying` row live and in the snapshot the `storage_state` guard passed, so the swap put back
   the snapshot's two tables without the snapshot's noted ids. A record deleted before the point
   but not yet removed from `records_v2` would then come back at the flip (the flip's check only
   repairs old rows that lack a newer v2 row; it never removes a v2 row). `restore_swap` also
   replaces `storage_state` after the record tables, so its triggers saw the default during the
   inserts and noted nothing.
   The same gap had a race the builder noted: the copy engine could begin or flip between the
   check phase and the swap, unseen. And the row guard could not see a layout change made through
   `storage.defaults` for a tenant without a row.
   - `packages/server-admin/src/restore/replay.ts`: new built-in guard (`recordLayoutRefusals`).
     It refuses `records_copying` when the tenant is `copying` live or in the snapshot. It also
     refuses `changed_since:storage_state` when the effective layout (`tx.storage.records`, live
     vs `snapshotTenantDb`) differs, even when the rows do not.
   - `packages/server-admin/src/restore/swap.ts`: the swap checks again inside its transaction,
     which holds the shared tenant lock (tenancy §4.1), so the copy engine cannot begin or flip
     meanwhile. `copying` before the rows are replaced throws `records_copying`. A layout after
     `restore_swap` that differs from the one before throws `changed_since:storage_state`. Both
     roll the whole swap back and the run ends `failed` with that code.
   - Tests:
     - `guards.test.ts`: tenant P is `copying` at the capture and live. Its dry run ends `failed`
       `records_copying`, with refusals exactly `['records_copying']`.
     - `swap.test.ts`: Q is set to `copying` after the check phase, before the swap. The run ends
       `failed` `records_copying` with `swappedAt` null. Nothing live was replaced (only Q's stage
       pages went, the state row changed, and audit and outbox entries were added), there is no
       applied entry, and the stage is empty.
     - Both tenants are set back to their layout.
   - Documented in RUNBOOK (refusal codes), ARCHITECTURE (built-in guards) and DECISIONS.

2. **Minor, report: per-type record counts empty for every `split` tenant (fixed).** Main's 0253
   makes `split` the default, but the counting phase counted per type from `tenant.records` only.
   A new tenant's preview therefore showed no per-type changes. The builder noted this but did not
   change it.
   - `packages/server-admin/src/restore/count.ts`: counts per type in the record table of the
     tenant's live layout. Live and snapshot have the same layout, because the check phase refuses
     a run where they differ.
   - `dry-run.test.ts`:
     - pins A and S to `legacy`, since their records are written to `tenant.records`; their
       expectations are unchanged;
     - adds V, a `split` tenant: its per-type counts come from `records_v2`;
     - the new case fails without the change ("expected undefined").

3. **Test gap: tenancy §1.7's new grant was pinned by no test (fixed).**
   - `packages/db/test/migrate/migrate.test.ts` now lists every privilege of `erp_admin` and of
     PUBLIC in the bookkeeping schema: the schema, every relation, column and function in it.
   - It checks a fresh schema after `migrate` and `meta` of the test database.
   - The list must be exactly `schema USAGE`, `online_steps SELECT` and `schema_migrations SELECT`
     for `erp_admin`, and nothing for PUBLIC.

## Checked, no change needed

- **`docs/contracts/tenancy.md` (frozen).**
  - **The merge combines both sides.** `git diff 656537cf^1 656537cf` shows only main's text:
    - §1.4: `storage_state`, `records_copy_dirty`, schema `storage`, `storage.defaults`;
    - §4.1: the storage paragraph;
    - §8: `forEachTenant(fn, { all: true })`;
    - §9: the `RECORDS_TEST_LAYOUT` line.

    `git diff 656537cf^2 656537cf` shows only TRST1's text:
    - §1.4: no privilege on `restore_stage`;
    - §1.7: the three restore functions;
    - §2.5: the restore functions sentence.

    §1.4 holds both sides in one sentence, and nothing of either side was lost or reworded.
  - **`d1804565` changes only §1.7.** It adds `USAGE` on schema `meta` and `SELECT` only on
    `meta.schema_migrations` and `meta.online_steps`. This is exactly what
    `packages/db/src/migrate.ts` `ensureMetaTables` grants: one `grant usage on schema` and one
    `grant select` on those two tables, only when the role `erp_admin` exists. Nothing else in
    the repository grants on `meta`. In the local test database, `has_*_privilege` shows `USAGE`
    and `SELECT` on the two tables and nothing else, and the new test pins this. §1.5 ("anything
    in `meta`") is about `erp_client` and stays true.
  - **The record lines are correct.** The hashes are verified with `git show <rev>:… | sha256sum`:
    - TRST1 side (`656537cf^1`): `aa72905f…`;
    - main side (`^2`): `df2e4317…`;
    - merge: `de628690…`;
    - HEAD: `cbe8c46a…`, which matches `tools/contract-frozen.json`.

    The merge line names the two parent hashes. The §1.7 record line names the clause, the reason
    and this review. `node tools/checks/frozen.mjs`: ok, 52 frozen files.
- **TENANT_TABLES classifications (design 2.4 and 2.5).**
  - **`records_v2`, `record_index_v2`: `restore`.** They hold the same data as the old tables,
    and all four go back together. `record_counts`: `restore`. It is derived, and copying it keeps
    it in step with the restored records.
  - **`comments`, `activity`: `restore`.** They are business data about records. `activity` holds
    only ids and counts. The audit log keeps the evidence.
  - **`print_outputs`: `restore`.**
    - Its `file_id` points at `file_objects`, which is restored.
    - A `queued` or `running` row brought back is failed by the cleanup after an hour
      (`print_timeout`), so nothing is left hanging.
    - An output that expired after the point comes back `done`, but its bytes are gone. This is
      the same case as every restored file whose bytes were removed, and the counting phase
      reports it as `objects.missing`.
  - **`inbox_settings`: `restore`.** It holds only `bindings`, configuration that names types and
    fields. It goes back with the configuration it names, and it holds no secret and no switch.
  - **`inbox_threads`, `inbox_lead_state`: `restore`.** They are the operational state of
    conversation and lead records, keyed by record id. For a thread whose conversation record is
    gone, the ingest finds no thread and opens a new one.
  - **`inbox_channels`: `keep`.** It holds `secret_box`, `secret_names` and the provider `cursor`.
    Rewinding them would bring back a revoked secret and re-read messages already taken. It is
    mirrored by `platform.inbox_routes`, which is also `keep`.
  - **`inbox_identities`, `inbox_identity_keys`: `keep`.**
    - `opted_out_at` and `blocked` are privacy switches that a restore must never weaken.
    - `lead_command_id` is an idempotency key.
    - A kept `lead_id` that points at a lead record the restore removed heals itself: the ingest
      throws `RecordGone('lead')` and `detachGone` takes the lead off the identities and keys. A
      member deleting a lead takes the same path.
  - **`inbox_messages`, `inbox_message_parts`: `keep`.** They are delivery state with outside
    systems and per-part send keys. A restored `queued` or `sending` row would be sent again. A
    kept outbound `queued` row written after the point has no message record after the restore,
    so `inbox.sweep` deletes it rather than sending it, which matches design 7 ("those that were
    waiting are not sent").
  - **No `restore` table rewinds a secret, credential, delivery state or privacy switch.** No
    `keep` table leaves the tenant inconsistent in a way the existing code does not already
    handle. Messages received after the point stay deduplicated by their external ids, so their
    records are gone with the restore, as all work since the point is (design 7).
  - **`storage_state`: `guard` is right.** It is a migrator-owned switch the restore must never
    change by itself. It is swapped as `restore` only when it is equal. The guard now also checks
    the effective layout and `copying` (problem 1).
  - **`records_copy_dirty`: `transient` is right.** It is no tenant content, and the admin role
    has no `SELECT` on it, so neither staging nor a fingerprint could read it. It is safe now that
    a `copying` tenant is refused.
- **`restore_swap` and the new tables.**
  - Every new table's primary key starts with `tenant_id`: `inbox_settings (tenant_id)`, and the
    others `(tenant_id, …)`. Each is protected with `tenant_fn.protect`.
  - The never-rewound list of the owner functions (`audit_log`, `audit_*`, `outbox`, `outbox_*`,
    `jobs_done`, `staff_access`, `restore_stage`) is unchanged.
  - The new `keep` tables are excluded by the manifest, which `stage.ts`, `count.ts` and `swap.ts`
    read (`restore`, `guard` and `counter` only), as the earlier `keep` tables were. Adding them
    to the SQL list would change frozen §2.5 and is not needed for this merge.
- **RESTORE_OUTSIDE `platform.inbox_routes`: `keep`.** A route maps a provider account to a kept
  channel. `tenants.delete` deletes it, because it references `platform.tenants` without a
  cascade. `storage.defaults` names no tenant.
- **`packages/db/src/snapshot.ts` (`snapshotStorage`).**
  - It runs on the same read-only transaction as the caller's `fn`, as `erp_admin`, with
    `app.tenant_id` set.
  - It reads `tenant.storage_state` with `where s.tenant_id = $1` (and the forced policy) and
    `storage.defaults` (no tenant), so it cannot read another tenant.
  - The only error it adds names a state value, never the URL. It is thrown inside the existing
    `try`, whose `scrubbed(error, url)` removes the URL anyway.
  - A snapshot from before 0250 reads `legacy`.
- **Test changes after the merge.**
  - **`swap.test.ts`:** the swapped tables are exactly `restore` plus `guard` plus
    `record_counters`, with the counting phase's counts per table, so this is stricter than before.
  - **`guards.test.ts`:** the refusals are an exact list, `['tenant_absent_at',
    'changed_since:storage_state']`.
  - **`isolation/tenant-restore.test.ts`:**
    - 42501 is accepted only for `restore_stage` and `records_copy_dirty`. The admin role holds
      no `SELECT` on either (tenancy §1.4, `revoke select` in 0250).
    - Every other table must still answer with the tenant's own rows and none of another tenant.
  - **`export-delete`:**
    - The per-layout check is main's.
    - `STAGE` is left out as before.
    - The left-out tables must each hold rows (`toBeGreaterThan(0)`) and must not be in the
      archive.
  - **`tenant-tables.test.ts`:** exact counts (34 `restore`, 18 `keep`), the exact `transient`
    and `guard` lists, and the four record and index tables.
  - **`fx-rates.test.ts` (TFX2):** the case skips only `w[5]`, the day another case owns. Every
    expectation is unchanged, and the `QAL` put 10 days later still has to fail and leave the rows
    as they were. No assertion was weakened.
- **`tools/rehearse/tenant-restore.ts`:** the seed writes and changes the record table of each
  tenant's layout (`records_v2` for `split`, else `records`). The layout comes from the tenant's
  row, else the database default, which is the same rule as `getTenantDb`. `copying` maps to
  `records`, which is right, because a `copying` tenant still reads the old table. The KR1 and KR2
  comparisons are unchanged.
- **The builder's open notes.**
  - The kept `lead_id` heals itself, as shown above.
  - The per-type counts are fixed (problem 2).
  - The layout race is fixed (problem 1).

## Command results

| Command | Result |
| --- | --- |
| `pnpm test packages/server-admin/test/restore/guards.test.ts packages/server-admin/test/restore/swap.test.ts` | 2 files, 32 tests passed (guards 20, swap 12) |
| `pnpm test packages/server-admin/test/restore/dry-run.test.ts` | 12 passed; the split case fails without the `count.ts` change |
| `pnpm test packages/db/test/migrate/migrate.test.ts` | 12 passed |
| `node tools/checks/frozen.mjs` | ok, 52 frozen files match the manifest |
| `pnpm verify` | exit 0 (`verify: ok`; 837 test files passed, 17 skipped; 31611 tests passed, 28 skipped) |
| `pnpm kpi:k1 --gate` | exit 0: 0 leaks, 1398 cases, tenant tables 56 of 56, procedures 118 of 118, jobs 26 of 26 |
| `node tools/checks/frozen.mjs --reviewed` | exit 0: 52 frozen files match the manifest and are reviewed |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0: 0 recorded exceptions are reviewed |
