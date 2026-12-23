-- The refunds of a payment (track TWS9, Q45.907): `own` ones, asked for here, and `provider`
-- ones, made by hand at the provider. The guard below keeps the own refunds of a payment within
-- what was paid, whatever the calling code does.
create table tenant.payment_refunds (
  tenant_id uuid not null,
  id uuid not null,
  payment_id uuid not null,
  source text not null,
  command_id uuid,
  amount_minor bigint not null,
  state text not null,
  provider_refund_id text,
  error_code text,
  created_by uuid,
  -- When the handler of the payment's purpose was called for this refund.
  told_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint payment_refunds_source_check check (source in ('own', 'provider')),
  constraint payment_refunds_command_check check ((source = 'own') = (command_id is not null)),
  constraint payment_refunds_amount_check check (amount_minor > 0),
  constraint payment_refunds_state_check
    check (state in ('requested', 'pending', 'succeeded', 'failed')),
  constraint payment_refunds_provider_refund_id_len
    check (char_length(provider_refund_id) between 1 and 255),
  constraint payment_refunds_error_code_len check (char_length(error_code) <= 200),
  foreign key (tenant_id, payment_id) references tenant.payments (tenant_id, id)
);
create unique index payment_refunds_command_idx on tenant.payment_refunds (tenant_id, command_id)
  where command_id is not null;
create unique index payment_refunds_provider_idx
  on tenant.payment_refunds (tenant_id, provider_refund_id) where provider_refund_id is not null;
create index payment_refunds_payment_idx on tenant.payment_refunds (tenant_id, payment_id);
create index payment_refunds_open_idx on tenant.payment_refunds (tenant_id, updated_at)
  where state in ('requested', 'pending');
select tenant_fn.protect('tenant.payment_refunds');
revoke delete on tenant.payment_refunds from erp_client, erp_admin;

-- The guard of a refund, for the two app roles as in 4531. An own refund first locks its
-- payment (`for no key update`, see 4531), so two at once are decided one after the other: the
-- sum is read by a statement of its own after the wait, and under read committed that statement
-- sees what the other one stored. Under repeatable read or serializable it would not, so such a
-- transaction is refused. A refund of the provider is a fact and is never refused.
create function tenant_fn.payment_refunds_guard() returns pg_catalog.trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $fn$
declare
  paid_minor pg_catalog.int8;
  taken_minor pg_catalog.numeric;
begin
  if current_user not in ('erp_client', 'erp_admin') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.source = 'own' then
      if current_setting('transaction_isolation') not in ('read committed', 'read uncommitted') then
        raise exception 'a refund needs a read committed transaction' using errcode = '42501';
      end if;
      select case when p.paid_at is not null then p.amount_minor end into paid_minor
        from tenant.payments p
       where p.tenant_id = new.tenant_id and p.id = new.payment_id
         for no key update;
      if paid_minor is null then
        raise exception 'only a paid payment is refunded' using errcode = '42501';
      end if;
      select coalesce(sum(r.amount_minor), 0) into taken_minor
        from tenant.payment_refunds r
       where r.tenant_id = new.tenant_id and r.payment_id = new.payment_id
         and r.state <> 'failed';
      if taken_minor + new.amount_minor > paid_minor then
        raise exception 'the refunds of a payment never exceed what was paid'
          using errcode = '42501';
      end if;
    end if;
    return new;
  end if;
  if (new.tenant_id, new.id, new.payment_id, new.source, new.command_id, new.amount_minor,
      new.created_by, new.created_at)
     is distinct from
     (old.tenant_id, old.id, old.payment_id, old.source, old.command_id, old.amount_minor,
      old.created_by, old.created_at) then
    raise exception 'what was asked for a refund never changes' using errcode = '42501';
  end if;
  if (old.provider_refund_id is not null
      and new.provider_refund_id is distinct from old.provider_refund_id)
     or (old.told_at is not null and new.told_at is distinct from old.told_at) then
    raise exception 'a fact of a refund is set once' using errcode = '42501';
  end if;
  -- A state that is not in the list has no place and is left to the check of the table.
  if array_position(array['requested', 'pending', 'succeeded', 'failed'], new.state)
     < array_position(array['requested', 'pending', 'succeeded', 'failed'], old.state) then
    raise exception 'the state of a refund only goes forward' using errcode = '42501';
  end if;
  return new;
end
$fn$;
create trigger payment_refunds_guard before insert or update on tenant.payment_refunds
  for each row execute function tenant_fn.payment_refunds_guard();
