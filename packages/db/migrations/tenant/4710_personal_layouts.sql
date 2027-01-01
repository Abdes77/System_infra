-- How a user arranged the app for themselves (track TUP1, docs/design/part-47.md sections 4 and 5):
-- the order and what they hid, laid over their role's app. One row per user and target: `target` is
-- `navigation` or a page id. `layout` holds by container the ids in the user's order and the hidden
-- ones; `previous` is what stood there before the last change, which undo goes back to, null at the
-- first (the company's order). `version` counts the changes of the row; no client saves with it. The
-- limits of a user are counted by `packages/server/src/personal/layouts.ts`, which holds every
-- statement on the table. `user_id` has no foreign key: users stand in the platform database. The
-- wall between two users of one tenant is code (`packages/db/src/personal.ts`).
create table tenant.personal_layouts (
  tenant_id uuid not null,
  user_id uuid not null,
  target text not null,
  layout jsonb not null,
  previous jsonb,
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, user_id, target)
);
select tenant_fn.protect('tenant.personal_layouts');
