# TS7ES01, adversarial reading (uncommitted tree, 25 December 2026)

Read: `packages/db/migrations/platform/3120_region_sync.sql`, `packages/db/test/regions/{mark-triggers.ts,marks.test.ts,triggers.test.ts}`,
`packages/server/test/regions/eu-statements.test.ts`, `git diff`, the brief, the briefs of TS7ES02a, 02b, 02c, 04.
Checked in `erp_dev` (3120 is applied there) by catalog queries and one script in a rolled-back transaction.
No repository file changed, no suite run. Side effect of the rolled-back script: `platform.region_marks_id_seq`
of `erp_dev` moved on by 9 (a sequence does not roll back); no row stayed.

## MUST in the files of TS7ES01

None.

## SHOULD 1: a tenant that changes its serving region keeps the old region's revocations, setup and seen totals (run)

Lines: 3120:166-173 marks `removed`, `members`, `sessions`; only the `DELETE` branch (3120:158-163) clears
`region_setups`, `region_usage_seen`, `region_revocations`.

Sequence (run in `erp_dev`, rolled back): tenant in `na`; a session begun and deleted; one row each in
`region_setups` and `region_usage_seen`; `update platform.tenants set region = 'eu'`.
Result: `region_revocations` still holds `(tenant, na)`, `region_setups` `(tenant, na)`, `region_usage_seen` 1 row;
marks `revocations na` and `removed na` wait.

What follows by the consumers' briefs:
- 02b answers `{"removed": true}` for kind `revocations` of a tenant `na` no longer serves; 04 sends it as `removed`
  and settles with no ids; 02a's `region_pending_done` "deletes exactly the rows of `p_ids`, and while others of the
  tenant and region remain the row stays, due at once". The row of `(tenant, revocations, na)` is never settled and
  is due again in the same pass, every pass.
- 02c adds "`value` minus what `region_usage_seen` holds": the new region's first total of the day is smaller than
  the old region's last one, so the day's usage goes down.

No code moves a tenant today (`grep` finds no writer of `tenants.region`), `na` is closed; marks.test.ts itself
treats the move as an event that happens ("that moves").

Smallest change (3120, inside `if v_old <> v_new then`):
`delete from platform.region_revocations r where r.tenant_id = new.id and r.region = v_old;`
`delete from platform.region_setups s where s.tenant_id = new.id and s.region = v_old;`
`delete from platform.region_usage_seen u where u.tenant_id = new.id;`

Proving test (marks.test.ts, "that moves"): with the `noted` rows and an ended session before the update,
`leaves(f, [...noted, end, move to 'ap'], 'erp_migrator', left)` is `[]` (today `['setup', 'seen', 'revocation']`).

## SHOULD 2: two ways a change elsewhere slips past triggers.test.ts (lines, one replay)

a. Tables outside the four functions. `READ_FOR_A_REGION` (triggers.test.ts:12-17) follows `resolve_host`,
   `tenant_runtime`, `billing_state`, `auth_subscription_seats` only. `auth.session`, `auth."user"`, `auth.member`,
   `platform.databases`, `platform.database_credentials` are read by none of them, so their columns are never
   compared with the catalog. The session is read whole (`auth_session_by_token`: `select to_jsonb(s) from auth.session s`).
   marks.test.ts:546-554 compares the `when` lists with its own table of changes, not with the columns of the table.
   A column another part adds to `auth.session` or `auth."user"` that decides access passes both files with no mark
   and no decision.
   Smallest change: one case in triggers.test.ts that, for these five tables, wants every column either compared by
   a `when` or named in a `NOT_SENT` list with its reason.
   Proving test: in the scratch database, undone, `alter table auth.session add column frozen_at timestamptz`
   makes the case answer `auth.session.frozen_at: not classified`.

b. Columns named without an alias. `reads()` (triggers.test.ts:66-76) finds a column only as `<alias>.<column>`.
   Replayed with node on three bodies:
   `select s.seats from auth.subscription s where s.cancel_at is null` finds `seats, cancel_at`;
   `select seats from auth.subscription where cancel_at is null` takes `where` as the alias and finds nothing;
   `select seats from auth.subscription as sub where sub.cancel_at is null` finds `cancel_at` only.
   With no column found the loop at triggers.test.ts:94-98 checks nothing and the test passes. docs/HOWTO.md:866
   asks for schema-qualified tables, not for aliases.
   Smallest change: a table reference whose alias names no column of the table is an issue of its own
   (`<function>: names <table> without an alias`), or every column of the table that stands in the body as a word counts.
   Proving test: in "are missed when a function reads a new table or column", the body
   `select seats from auth.subscription where cancel_at is null` gives a non-empty list.

## SHOULD 3: a region that gets another serving region leaves no mark (run)

No trigger is on `platform.regions`; `platform.serving_region` reads it on every mark. Run (rolled back): tenant in
`ca`, `update platform.regions set serving_region = 'ca' where id = 'ca'`: 0 new marks. The hourly round
(`region_reconcile_mark`, 02a) marks for the serving region of the moment only, so `na` is never told `removed`
and its copies have no limit of age (C27). Only the migrator can write the table (`erp_admin` holds `r`), and no
code does: this may wait for the file that first gives `ca` its own deployment (a new file is allowed).
Smallest change now: `before update of serving_region on platform.regions` raising while a tenant has the region
(the pattern of `databases_region_fixed`, 3111). Proving test: the update raises with a tenant in `ca`, passes without.

## For the brief of TS7ES02a, not for TS7ES01: a fold must move `marked_at` forward (lines)

3120:24 gives a mark the time of its insert, not of its commit. 02a: the fold sets `marked_at` "the latest";
`region_pending_done` "deletes the row when `marked_at` is unchanged".
Sequence: A changes a member of tenant T (mark at t1) and stays open. B changes a member of T (mark at t2 > t1) and
commits. The sweep folds B's mark, claims `(T, members)` with `marked_at` t2 and reads the snapshot, without A's
change. A commits. Before the sweep's `done`, another claim folds A's mark (`regionSyncNow(T, ['tenant','revocations'])`
folds every mark of T but does not deliver `members`; or a second sweep): the latest of t2 and t1 is t2, unchanged.
`done(…, t2)` deletes the row. A's change reaches the region with the hourly round only.
02a's own case ("a mark committed between claim and `done` by a transaction that began earlier is delivered next")
passes, because there the mark is folded after `done`.
Smallest change (brief of 02a, nothing in 3120): a fold into a row that exists sets
`marked_at = greatest(<latest mark>, region_pending.marked_at + interval '1 microsecond')`.
Proving test (queue-functions.test.ts): the sequence above with `region_pending_claim_tenant(T, '{removed}')`
between A's commit and `done`; `done` returns false and the row is claimed again.

## Notes for consumers (no change in TS7ES01)

- 02c against `deleteTenant`: the report writes `usage_daily` first and the sessions after ("usage, touches, ended,
  events"); `deleteTenant` (packages/server-admin/src/lifecycle/delete.ts:183-185) deletes the sessions first and
  `usage_daily` after, and 3120:160 deletes `region_usage_seen` at the end. One report and one deletion of the same
  tenant can wait for each other; PostgreSQL ends one with `40P01`. Both can be run again. 02c: touches and ended
  before usage, or say that the caller repeats on `40P01`.
- 3120 has no index on `region_marks (tenant_id)`; `region_pending_claim_tenant` folds by tenant. 3122 can add one.

## Read and found sound

- Rights (catalog of `erp_dev`): the six tables, the sequence and the ten functions are held by `erp_migrator` alone;
  the eight trigger functions are definer with `search_path = pg_catalog, platform, pg_temp` and qualified names;
  no migration grants `all functions|tables in schema`; the standby's switch moves owned sequences as
  `erp_replicator` (`pg_write_all_data`), so `region_marks.id` does not collide after a switch.
- Every column the four functions read is in a `when` or is the whole-row comparison of `tenant_overrides`
  (compared by hand against `pg_get_functiondef`).
- EU: a session insert, update or delete ends after one read by `tenants_pkey`; no trigger takes a row lock on a
  table a sign-in writes; the three deletes of the tenant's `DELETE` branch go by primary key.
- `deleteTenant`: sessions go before the tenant in one transaction, so a sign-out that runs beside it is seen by
  the trigger's delete of `region_revocations`.
- Tests with a trigger removed: every `_update` trigger is pinned by marks.test.ts:546-554, every insert or delete
  trigger by a row of `rowChanges` or, for `plans` and `trial_offers` (where the foreign key leaves nothing to
  mark), by triggers.test.ts.
- Ids and tokens: `region_revocations.session_id` is the session's id, not its token; nothing else.
