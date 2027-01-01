-- TUI04: the member was asked for their own name in this workspace and said "Later": they are not
-- asked again here (docs/DECISIONS.md, "KEEPER own name"). No part of the personal layer: a row with
-- this mark alone has no layer. The default is right for every row that exists, so no online step.
alter table tenant.personal_users add column name_later boolean not null default false;
