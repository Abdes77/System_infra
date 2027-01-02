// KWS8 (./kws8.mjs): what the measurement adds to its own database, as the migrator, beside the
// product's tables and before anybody uses them.
//
//   kws8.visitors   the visitors of the websites and what they said yes to. TWS3 builds the real
//                   row; `fakeVisitors` of the product keeps its own in the memory of one process,
//                   and here several processes, killed and started again, ask for the same one.
//   kws8.log        every row of an entry, an outcome and a lead that was written, changed or
//                   deleted, in order, with what it was and became. The product knows nothing of it:
//                   triggers write it in the change itself, so it holds what was committed and no more.
//   kws8.hold       where a change is to stand still, so that its process can be killed there:
//                     row      an entry of this site is written, the change is not committed
//                     commit   the same, and the database has been told to commit
//                     done     an entry of this site becomes `done`, and the commit has been told
//                   It waits for an advisory lock the killer holds (`LOCK_CLASS`, `lock`). When its
//                   process is dead it goes on: what was told to commit is committed, though nobody
//                   hears of it, and the rest is rolled back.

/** The first number of the advisory locks of `kws8.hold`; the second is the row's own. */
export const LOCK_CLASS = 8808;

/** The ways a change can stand still in the database. */
export const HOLDS = ['row', 'commit', 'done'] as const;
export type Hold = (typeof HOLDS)[number];

/** `records`: the table that holds the records of the type of a lead. */
export const setup = (records: string): string => `
create schema kws8;
grant usage on schema kws8 to erp_client, erp_admin;

-- The worker deals the events out to two queues that work at the same time.
create policy kws8_deal on jobs.due for all to erp_migrator using (true) with check (true);

create table kws8.visitors (
  tenant_id uuid not null,
  site_id uuid not null,
  visitor_id uuid not null,
  marketing boolean not null,
  primary key (tenant_id, site_id, visitor_id)
);
grant select, insert, update, delete on kws8.visitors to erp_client;

create table kws8.hold (
  site_id uuid not null,
  point text not null,
  lock int not null,
  primary key (site_id, point)
);

create table kws8.log (
  seq bigint generated always as identity primary key,
  at timestamptz not null default clock_timestamp(),
  tenant_id uuid not null,
  what text not null,
  op text not null,
  id uuid not null,
  old jsonb,
  new jsonb
);
create index on kws8.log (tenant_id, seq);

create function kws8.note() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $fn$
begin
  insert into kws8.log (tenant_id, what, op, id, old, new)
  values (
    coalesce(new.tenant_id, old.tenant_id), tg_argv[0], lower(tg_op), coalesce(new.id, old.id),
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return null;
end
$fn$;
create trigger kws8_note after insert or update or delete on tenant.site_entries
  for each row execute function kws8.note('entry');
create trigger kws8_note after insert or update or delete on tenant.site_outcomes
  for each row execute function kws8.note('outcome');
create trigger kws8_note after insert or update or delete on ${records}
  for each row execute function kws8.note('lead');

create function kws8.stand_still() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $fn$
declare held int;
begin
  select h.lock into held from kws8.hold h where h.site_id = new.site_id and h.point = tg_argv[0];
  if held is not null then
    perform pg_advisory_xact_lock(${LOCK_CLASS}, held);
  end if;
  return null;
end
$fn$;
-- Behind the other triggers of the row, by its name. Only a form comes from the process that is to
-- be killed; a booking and an order are the worker's own.
create trigger kws8_z_row after insert on tenant.site_entries
  for each row when (new.kind = 'form') execute function kws8.stand_still('row');
create constraint trigger kws8_z_commit after insert on tenant.site_entries
  deferrable initially deferred
  for each row when (new.kind = 'form') execute function kws8.stand_still('commit');
create constraint trigger kws8_z_done after update on tenant.site_entries
  deferrable initially deferred
  for each row when (new.state = 'done' and old.state <> 'done')
  execute function kws8.stand_still('done');
`;
