-- Which users have a layer of their own over their role's app (track TUP5, docs/design/part-47.md
-- section 4). One row per user who ever made something for themselves: `has_layout`, `has_fields`
-- and `has_pages` say which parts hold rows, so the start of the app reads this row by its key and
-- then only the parts it names. A member without a row has no layer. `gone_since`: since when the
-- sweep finds the user is no member any more, null for a member; `swept_at`: when the sweep last
-- finished with the user, null for never. A row whose three marks are false stays; the sweep and
-- the erasure of a person take rows away. `user_id` has no foreign key: users stand in the platform
-- database. The wall between two users of one tenant is code (`packages/db/src/personal.ts`).
create table tenant.personal_users (
  tenant_id uuid not null,
  user_id uuid not null,
  has_layout boolean not null default false,
  has_fields boolean not null default false,
  has_pages boolean not null default false,
  gone_since timestamptz,
  swept_at timestamptz,
  primary key (tenant_id, user_id)
);
-- The sweep's walk: who was never swept first, then the oldest.
create index personal_users_sweep_idx
  on tenant.personal_users (tenant_id, swept_at nulls first, user_id);
select tenant_fn.protect('tenant.personal_users');
