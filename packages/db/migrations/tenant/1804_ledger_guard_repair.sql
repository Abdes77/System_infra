-- Repairs of the journal's guards (part 18, design D4 and D5; track T18L): three ways past 1800 to
-- 1802, found by packages/db/test/ledger/guards.test.ts. All three change `app.tenant_id` inside the
-- attacking statement. An expression of that statement runs between two guards, and each guard
-- reads under the row security of whatever tenant is current at that moment.
--
-- Both refusals are SQLSTATE 42501, the code of a row of another tenant, with the code as the whole
-- message: LEDGER_BALANCE_WRITE and LEDGER_TENANT.

-- 1. A posting whose RETURNING clause changed the tenant. The trigger runs after that clause, at the
-- end of the statement; it then saw no line and added nothing, and the entry was posted without
-- balances. Now the posting is refused. The rest of the function is that of 1802.
create or replace function tenant_fn.ledger_entry_balances() returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $fn$
begin
  if new.tenant_id is distinct from
     nullif(current_setting('app.tenant_id', true), '')::pg_catalog.uuid then
    raise exception 'LEDGER_BALANCE_WRITE' using errcode = 'insufficient_privilege';
  end if;
  perform set_config('erp.ledger_balance', 'on', true);
  insert into tenant.ledger_balances as b
    (tenant_id, legal_entity_id, account_id, month, debit, credit, lines)
  select new.tenant_id, new.legal_entity_id, l.account_id,
         -- As a time without a zone: the session's time zone has no say in the month.
         date_trunc('month', new.entry_date::pg_catalog.timestamp)::pg_catalog.date,
         coalesce(sum(l.debit), 0), coalesce(sum(l.credit), 0), count(*)
    from tenant.rt_ledger_line l
   where l.tenant_id = new.tenant_id and l.entry_id = new.id and l.deleted_at is null
   group by l.account_id
   order by l.account_id
  on conflict (tenant_id, legal_entity_id, account_id, month) do update
    set debit = b.debit + excluded.debit,
        credit = b.credit + excluded.credit,
        lines = b.lines + excluded.lines,
        updated_at = now();
  perform set_config('erp.ledger_balance', 'off', true);
  return null;
end
$fn$;

-- 2 and 3. An update that gives a row to another tenant and makes that tenant the current one in the
-- same statement: row security accepts the new row, and the guards look for its lines or its entry
-- in the other tenant. So an account in use left its tenant, and so did a line of a posted entry when
-- the other tenant had a draft of the same id. No account and no line ever changes its tenant.
create function tenant_fn.ledger_tenant_fixed() returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $fn$
begin
  raise exception 'LEDGER_TENANT' using errcode = 'insufficient_privilege';
end
$fn$;
create trigger rt_ledger_account_tenant before update on tenant.rt_ledger_account
  for each row when (old.tenant_id is distinct from new.tenant_id)
  execute function tenant_fn.ledger_tenant_fixed();
create trigger rt_ledger_line_tenant before update on tenant.rt_ledger_line
  for each row when (old.tenant_id is distinct from new.tenant_id)
  execute function tenant_fn.ledger_tenant_fixed();
