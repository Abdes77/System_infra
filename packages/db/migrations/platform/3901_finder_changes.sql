-- The platform's own record of the changes of lead finding (docs/design/part-39.md sections 8 and
-- 9.8; track TLFC): one row for every change that holds for all tenants (the catalogue in use; a
-- price, a rule, a switch in later tracks), with the value before and after, the reason and the staff
-- member. The row is written in the transaction of the change (packages/server-admin/src/finder), and
-- the change is undone from it: an undo is a change of its own, whose `undo_of` names the undone
-- one. No row names a tenant.
create table platform.finder_changes (
  id uuid primary key,
  kind text not null,                     -- `catalogue`, ...: `FINDER_CHANGE_KINDS` of the code
  subject text not null,                  -- what was changed, within its kind
  before jsonb,                           -- null: there was no value
  after jsonb,                            -- null: there is none any more
  reason text not null,
  by uuid not null,                       -- the staff id
  undo_of uuid,
  -- The moment of the row, not the start of its transaction, which may have waited for the change
  -- before it.
  created_at timestamptz not null default clock_timestamp(),
  constraint finder_changes_kind_check check (kind ~ '^[a-z][a-z_]{1,39}$'),
  constraint finder_changes_subject_check check (char_length(subject) between 1 and 200),
  -- One form of "no value": the JSON value null is not stored.
  constraint finder_changes_before_check check (jsonb_typeof(before) <> 'null'),
  constraint finder_changes_after_check check (jsonb_typeof(after) <> 'null'),
  constraint finder_changes_reason_check check (char_length(reason) between 1 and 500),
  -- A change is undone once: of two undos at the same time the second waits here for the first.
  constraint finder_changes_undo_of_key unique (undo_of),
  constraint finder_changes_undo_of_fkey foreign key (undo_of)
    references platform.finder_changes (id)
);
-- The list of staff, newest first.
create index finder_changes_newest_idx on platform.finder_changes (created_at desc, id desc);

-- Insert only: what was noted is never changed or removed by an app role. erp_client holds nothing
-- on it (docs/contracts/tenancy.md 1.5).
revoke all on platform.finder_changes from public;
revoke all on platform.finder_changes from erp_client;
revoke all on platform.finder_changes from erp_admin;
grant select, insert on platform.finder_changes to erp_admin;

-- The staff permissions of advertising and lead finding: `advertising.read` for the seeded `owner`
-- and `support` rows of `staff.roles`, `advertising.manage` for `owner` (`STAFF_ROLES`;
-- docs/HOWTO.md, "Add a staff permission"), written like `1205_fleet_staff_permissions.sql`:
-- names are only added, a row that already holds them is left alone, so running these two statements
-- twice changes nothing, and a changed row gets a new version, so a role form opened before the
-- change cannot save over it.
update staff.roles
   set permissions = array(select distinct unnest(permissions || '{advertising.read,advertising.manage}')),
       version = version + 1,
       updated_at = now()
 where key = 'owner'
   and not (permissions @> '{advertising.read,advertising.manage}');

update staff.roles
   set permissions = array(select distinct unnest(permissions || '{advertising.read}')),
       version = version + 1,
       updated_at = now()
 where key = 'support'
   and not (permissions @> '{advertising.read}');
