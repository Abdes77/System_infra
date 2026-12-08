-- Staff roles become data that staff edit (docs/design/part-12.md 2.1, 2.2, 3.1). `staff.roles`
-- gains a display name, a description, a version for optimistic saves and who changed it last;
-- `owner` and `support` are inserted when missing and never reset. Every statement gives the same
-- result when run twice, and a role a person edited keeps the edit. The first statement takes the
-- table's exclusive lock before any row is read or written, so the statements after it cannot
-- interleave with another writer.

alter table staff.roles
  add column if not exists name text not null default '',
  add column if not exists description text not null default '',
  add column if not exists version integer not null default 1,
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists updated_by uuid;

-- `owner` holds every name of STAFF_PERMISSIONS (its row is informative: the gate gives `owner`
-- the whole list); `support` holds today's six.
insert into staff.roles (key, permissions) values
  ('owner', '{tenants.read,tenants.write,templates.read,templates.write,upgrades.run,config.edit,plans.write,billing.override,support.signin,audit.read,usage.read,staff.manage}'),
  ('support', '{tenants.read,templates.read,support.signin,audit.read,usage.read,billing.override}')
on conflict (key) do nothing;

update staff.roles
   set permissions = array(select distinct unnest(permissions || '{staff.manage}'))
 where key = 'owner'
   and not ('staff.manage' = any (permissions));

update staff.roles set name = 'Owner' where key = 'owner' and name = '';
update staff.roles set name = 'Support' where key = 'support' and name = '';
