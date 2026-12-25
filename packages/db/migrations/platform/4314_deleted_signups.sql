-- When the people signed up whose signup went with their company (docs/design/part-43.md; track
-- TAB2, repair of the merge of main). `deleteTenant` (packages/server-admin/src/lifecycle/delete.ts)
-- removes the rows of `platform.signups`, and what a company paid is remembered by
-- `platform.revenue_entries`; of one that paid nothing no trace was left. As every unpaid trial is
-- deleted about two months after its signup, the baseline of a revenue goal, which reads the signups
-- of 180 days, soon held only the people who paid.
--
-- One row per moment, with no id of a person or a company and no address: `people` is how many of
-- the people who signed up at that moment count nowhere else, each with a value of 0. It is 0 for a
-- person whom another signup or an entry still counts: the row then only says since when people
-- sign up. Written in the transaction of the deletion, read by the baseline and cleared by the daily
-- reading of revenue once the 180 days are over, all by staff processes and without a function
-- (packages/server-admin/src/revenue/deleted-signups.ts).
create table platform.deleted_signups (
  signed_up_at timestamptz primary key,
  people int not null,
  constraint deleted_signups_people_check check (people >= 0)
);

-- 0001 gives erp_admin every table verb on a new platform table by default: take it back.
revoke all on platform.deleted_signups from erp_admin;
revoke all on platform.deleted_signups from erp_client;
revoke all on platform.deleted_signups from public;
grant select, insert, update (people), delete on platform.deleted_signups to erp_admin;
