-- The monthly balances of the ledger (part 18, design D5 and 3.1): per entity, account and calendar
-- month the sums of debit and credit of the posted lines, in minor units of the entity's base
-- currency. Only the posting trigger of the journal (1802) writes them. It runs with the caller's
-- rights, so the app roles hold SELECT, INSERT and UPDATE, and the guard below is what keeps the
-- table unwritable for them. The ids are checked in code, not tied to other tables.
create table tenant.ledger_balances (
  tenant_id uuid not null,
  legal_entity_id uuid not null,
  account_id uuid not null,
  month date not null,
  debit bigint not null default 0,
  credit bigint not null default 0,
  lines integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, legal_entity_id, account_id, month),
  constraint ledger_balances_month_check check (extract(day from month) = 1),
  constraint ledger_balances_debit_check check (debit >= 0),
  constraint ledger_balances_credit_check check (credit >= 0),
  constraint ledger_balances_lines_check check (lines >= 0)
);
select tenant_fn.protect('tenant.ledger_balances');
revoke delete on tenant.ledger_balances from erp_client, erp_admin;

-- An app role passes only when both hold: the posting trigger switched `erp.ledger_balance` on, and
-- the write comes from inside another trigger. A session can set the setting itself, but a statement
-- it sends runs this trigger at depth 1. The owner passes: a tenant restore (3810) writes the
-- balances back with the lines they sum. The refusal is 42501, the code of a row of another
-- tenant: a before-trigger runs before the row policy, and either way the write is not allowed.
create function tenant_fn.ledger_balances_guard() returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $fn$
begin
  if current_user in ('erp_client', 'erp_admin')
     and (pg_catalog.current_setting('erp.ledger_balance', true) is distinct from 'on'
          or pg_catalog.pg_trigger_depth() < 2) then
    raise exception 'LEDGER_BALANCE_WRITE' using errcode = 'insufficient_privilege';
  end if;
  return new;
end
$fn$;
create trigger ledger_balances_guard before insert or update on tenant.ledger_balances
  for each row execute function tenant_fn.ledger_balances_guard();
