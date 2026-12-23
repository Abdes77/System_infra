-- The journal of the ledger (part 18, design D4 to D7, 3.1; track T18L): entries, their lines, and
-- the triggers that hold the books together whatever the application does. A posting is the update
-- of an entry from `draft` to `posted`. The database refuses one that does not balance, adds a
-- posted entry's lines to the monthly balances of 1801, and never lets a posted entry change (the
-- guards of 1510). An account that posted lines use keeps its number, its kind and its place.
--
-- Codes, each SQLSTATE P0001 with the code as the whole message, as in 1510: DOCUMENT_TRANSITION,
-- DOCUMENT_DELETE, LEDGER_UNBALANCED, LEDGER_LINE, LEDGER_ACCOUNT, LEDGER_ACCOUNT_PACK,
-- ACCOUNT_IN_USE.
--
-- Rules of the functions here:
--   - They are `security invoker` and read under the tenant's row security: a row of another
--     tenant is a row that does not exist. The app roles hold no USAGE on schema tenant_fn, so
--     none calls a helper function there.
--   - The owner (`erp_migrator`: tenant_fn.purge_tenant, tenant_fn.restore_swap, migrations) may
--     insert a posted entry and delete rows, because a restore does. Its updates are checked like
--     everyone's.
--   - Triggers of one table and event fire in the order of their names. The document guard of an
--     entry is named to run first: it takes the lock on the legal entity, and only then does the
--     check lock the accounts. Whoever applies a country pack locks in the same order, so the two
--     wait for each other and never deadlock.
--   - No table has a foreign key: one with `cascade` or `set null` would run as the owner, whom the
--     guards let pass (1510).
--
-- Names: a check on the value of one column is `<table>_<column>_check` and no other check is named
-- so, because the record store finds the field by it; a money pair is `<table>_<column>_pair`.
-- Columns a person must fill are nullable: the record store judges `required`.
create table tenant.rt_ledger_entry (
  tenant_id uuid not null,
  id uuid not null,
  type_id uuid not null,
  owner_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version int not null default 1,
  deleted_at timestamptz,
  kind text not null default 'manual',
  status text not null default 'draft',
  number text,
  legal_entity_id uuid,
  entry_date date,
  description text,
  reference text,
  source text,
  source_id text,
  source_ref text,
  reverses_id uuid,
  reversed_by_id uuid,
  currency text,
  total bigint,
  total_currency text,
  posted_at timestamptz,
  posted_by uuid,
  extra jsonb not null default '{}',
  primary key (tenant_id, id),
  constraint rt_ledger_entry_version_min check (version >= 1),
  constraint rt_ledger_entry_extra_object check (jsonb_typeof(extra) = 'object'),
  constraint rt_ledger_entry_kind_check check (kind ~ '^[a-z][a-z_]{0,29}$'),
  constraint rt_ledger_entry_status_check check (status in ('draft', 'posted', 'reversed')),
  constraint rt_ledger_entry_source_check check (source ~ '^[a-z][a-z_]{0,29}$'),
  constraint rt_ledger_entry_source_id_check
    check (source_id ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'),
  constraint rt_ledger_entry_currency_check check (currency ~ '^[A-Z]{3}$'),
  constraint rt_ledger_entry_total_pair check ((total is null) = (total_currency is null))
);
create index rt_ledger_entry_type_idx on tenant.rt_ledger_entry (tenant_id, type_id, id) where deleted_at is null;
create index rt_ledger_entry_owner_idx on tenant.rt_ledger_entry (tenant_id, type_id, owner_id) where deleted_at is null;
create unique index rt_ledger_entry_number_key on tenant.rt_ledger_entry (tenant_id, legal_entity_id, number)
  where number is not null;
create unique index rt_ledger_entry_source_key on tenant.rt_ledger_entry (tenant_id, source_id, kind)
  where source_id is not null and deleted_at is null;
create index rt_ledger_entry_date_idx on tenant.rt_ledger_entry (tenant_id, legal_entity_id, entry_date)
  where status <> 'draft' and deleted_at is null;
select tenant_fn.protect('tenant.rt_ledger_entry');
revoke delete on tenant.rt_ledger_entry from erp_client, erp_admin;
-- Area, date column, entity column, system columns, operational columns (1510). The `a` in the name
-- makes it the first trigger of the table (see the head of this file).
create trigger rt_ledger_entry_a_guard before insert or update or delete on tenant.rt_ledger_entry
  for each row execute function tenant_fn.document_guard('ledger', 'entry_date', 'legal_entity_id',
    'kind,status,number,source,source_id,source_ref,reverses_id,reversed_by_id,currency,total,total_currency,posted_at,posted_by',
    'status,reversed_by_id');

create table tenant.rt_ledger_line (
  tenant_id uuid not null,
  id uuid not null,
  type_id uuid not null,
  owner_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version int not null default 1,
  deleted_at timestamptz,
  entry_id uuid,
  position numeric,
  account_id uuid,
  description text,
  debit bigint,
  debit_currency text,
  credit bigint,
  credit_currency text,
  -- The amount in a foreign currency, for information; `_currency` is its currency code.
  amount_currency bigint,
  amount_currency_currency text,
  cost_center_id uuid,
  project_id uuid,
  partner_id uuid,
  vat_number text,
  tax_code text,
  -- Copies of the entry, written when it is posted (design D7): `entry_number` is its number.
  legal_entity_id uuid,
  entry_date date,
  entry_kind text,
  entry_number text,
  posted boolean not null default false,
  balance bigint,
  balance_currency text,
  vat_role text,
  extra jsonb not null default '{}',
  primary key (tenant_id, id),
  constraint rt_ledger_line_version_min check (version >= 1),
  constraint rt_ledger_line_extra_object check (jsonb_typeof(extra) = 'object'),
  constraint rt_ledger_line_debit_pair check ((debit is null) = (debit_currency is null)),
  constraint rt_ledger_line_credit_pair check ((credit is null) = (credit_currency is null)),
  constraint rt_ledger_line_amount_currency_pair
    check ((amount_currency is null) = (amount_currency_currency is null)),
  constraint rt_ledger_line_balance_pair check ((balance is null) = (balance_currency is null)),
  constraint rt_ledger_line_tax_code_check check (tax_code ~ '^[A-Z0-9_]{1,12}$'),
  constraint rt_ledger_line_vat_role_check
    check (vat_role in ('sales_base', 'sales_tax', 'purchase_base', 'purchase_tax'))
);
create index rt_ledger_line_type_idx on tenant.rt_ledger_line (tenant_id, type_id, id) where deleted_at is null;
create index rt_ledger_line_owner_idx on tenant.rt_ledger_line (tenant_id, type_id, owner_id) where deleted_at is null;
create index rt_ledger_line_parent_idx on tenant.rt_ledger_line (tenant_id, entry_id)
  where deleted_at is null;
create index rt_ledger_line_account_idx on tenant.rt_ledger_line (tenant_id, legal_entity_id, account_id, entry_date)
  where posted and deleted_at is null;
create index rt_ledger_line_date_idx on tenant.rt_ledger_line (tenant_id, legal_entity_id, entry_date)
  where posted and deleted_at is null;
create index rt_ledger_line_tax_idx on tenant.rt_ledger_line (tenant_id, legal_entity_id, tax_code, entry_date)
  where posted and tax_code is not null and deleted_at is null;
select tenant_fn.protect('tenant.rt_ledger_line');
revoke delete on tenant.rt_ledger_line from erp_client, erp_admin;
-- Parent table, parent column, system columns (1510).
create trigger rt_ledger_line_guard before insert or update or delete on tenant.rt_ledger_line
  for each row execute function tenant_fn.document_line_guard('rt_ledger_entry', 'entry_id',
    'legal_entity_id,entry_date,entry_kind,entry_number,posted,balance,balance_currency,vat_role');

-- A new entry of an app role is a draft, whatever the setting `erp.document_write` says: the check
-- and the balances below hang on the update from draft to posted, so an entry inserted as posted
-- would pass both. `document_guard` refuses the same; this rule does not lean on it.
create function tenant_fn.ledger_entry_state() returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $fn$
begin
  if current_user <> 'erp_migrator' and new.status is distinct from 'draft' then
    raise exception 'DOCUMENT_TRANSITION';
  end if;
  return new;
end
$fn$;
create trigger rt_ledger_entry_state before insert on tenant.rt_ledger_entry
  for each row execute function tenant_fn.ledger_entry_state();

-- The last guard of a posting. The entry's row is locked by the update before this runs, and the
-- line guard locks that row for every write of a line: so the lines read here are the lines the
-- entry keeps. Sums are `numeric` and cannot wrap.
create function tenant_fn.ledger_entry_check() returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $fn$
declare
  v_lines pg_catalog.int8;
  v_good pg_catalog.bool;
  v_debit pg_catalog.numeric;
  v_credit pg_catalog.numeric;
  v_accounts pg_catalog.uuid[];
  v_pack pg_catalog.text;
  v_usable pg_catalog.int8;
  v_of_pack pg_catalog.int8;
begin
  -- An endless day lies in no month and in no period.
  if not isfinite(new.entry_date) then
    raise exception 'DOCUMENT_TRANSITION';
  end if;

  -- A comparison with a missing value counts as wrong; only a missing side counts as 0.
  select count(*),
         bool_and(coalesce(
           l.account_id is not null
           and l.posted
           and l.legal_entity_id = new.legal_entity_id
           and l.entry_date = new.entry_date
           and l.entry_kind = new.kind
           and l.entry_number = new.number
           and coalesce(l.debit, 0) >= 0
           and coalesce(l.credit, 0) >= 0
           and (coalesce(l.debit, 0) > 0) <> (coalesce(l.credit, 0) > 0)
           and l.balance = coalesce(l.debit, 0)::pg_catalog.numeric - coalesce(l.credit, 0)
           and coalesce(l.debit_currency, new.currency) = new.currency
           and coalesce(l.credit_currency, new.currency) = new.currency
           and l.balance_currency = new.currency, false)),
         coalesce(sum(l.debit), 0),
         coalesce(sum(l.credit), 0),
         array_agg(distinct l.account_id)
    into v_lines, v_good, v_debit, v_credit, v_accounts
    from tenant.rt_ledger_line l
   where l.tenant_id = new.tenant_id and l.entry_id = new.id and l.deleted_at is null;
  if v_lines not between 2 and 1000 then
    raise exception 'LEDGER_UNBALANCED';
  end if;
  if not v_good then
    raise exception 'LEDGER_LINE';
  end if;
  if v_debit <> v_credit or v_debit is distinct from new.total
     or new.total_currency is distinct from new.currency then
    raise exception 'LEDGER_UNBALANCED';
  end if;

  -- The share lock makes a removal, a deactivation or another change of an account that runs at the
  -- same moment wait for this posting, and this posting for one that came first; the row is then
  -- read as that one left it. The order of the ids keeps two postings from a deadlock.
  select p.pack_id into v_pack
    from tenant.country_pack_entities p
   where p.tenant_id = new.tenant_id and p.legal_entity_id = new.legal_entity_id;
  select count(*) filter (where a.deleted_at is null and a.active),
         count(*) filter (where a.pack_id = v_pack)
    into v_usable, v_of_pack
    from (select r.deleted_at, r.active, r.pack_id
            from tenant.rt_ledger_account r
           where r.tenant_id = new.tenant_id and r.id = any (v_accounts)
           order by r.id
             for share) a;
  if v_usable <> cardinality(v_accounts) then
    raise exception 'LEDGER_ACCOUNT';
  end if;
  if v_of_pack <> cardinality(v_accounts) then
    raise exception 'LEDGER_ACCOUNT_PACK';
  end if;
  return new;
end
$fn$;
create trigger rt_ledger_entry_check before update on tenant.rt_ledger_entry
  for each row when (old.status = 'draft' and new.status = 'posted')
  execute function tenant_fn.ledger_entry_check();

-- Adds a posted entry's lines to the monthly balances. A posted entry never changes and is never
-- deleted, and a correction is an entry of its own: so the balances are the sums of the posted
-- lines. The check above has made every line carry the entry's entity and day.
create function tenant_fn.ledger_entry_balances() returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $fn$
begin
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
create trigger rt_ledger_entry_balances after update on tenant.rt_ledger_entry
  for each row when (old.status = 'draft' and new.status = 'posted')
  execute function tenant_fn.ledger_entry_balances();

-- An account with a posted line keeps what the reports read it by: its id, number, kind, pack and
-- the statement of its report line (`bs` or `pl`; the line within the statement may change). It
-- cannot be removed, but it can be deactivated. The update has locked the account's row before
-- this runs, so it has waited for a posting that uses the account, and the query below, which has a
-- snapshot of its own under READ COMMITTED, sees that posting's lines. Under REPEATABLE READ and
-- SERIALIZABLE it could miss them, so there the account counts as used.
create function tenant_fn.ledger_account_guard() returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $fn$
begin
  if tg_op = 'DELETE' then
    if current_user <> 'erp_migrator' then
      raise exception 'DOCUMENT_DELETE';
    end if;
    return old;
  end if;
  if new.id <> old.id or new.number <> old.number or new.kind <> old.kind
     or new.pack_id <> old.pack_id
     or left(new.report_line, 3) <> left(old.report_line, 3)
     or (old.deleted_at is null and new.deleted_at is not null) then
    if current_setting('transaction_isolation') not in ('read committed', 'read uncommitted')
       or exists (
         select from tenant.rt_ledger_line l
          where l.tenant_id = old.tenant_id and l.account_id = old.id
            and l.posted and l.deleted_at is null
       ) then
      raise exception 'ACCOUNT_IN_USE';
    end if;
  end if;
  return new;
end
$fn$;
create trigger rt_ledger_account_guard before update or delete on tenant.rt_ledger_account
  for each row execute function tenant_fn.ledger_account_guard();
