-- Our own refunds of a payment (track TWS9, Q45.907): each was asked for here, by a command of a
-- member. One made by hand at the provider has no row; it counts through `refunded_minor` of the
-- payment (4531), which is the provider's total. A row is `asked` until it is known what became of
-- it, and holds its amount until then: `done` when the total has it, `failed` when no money left or
-- the bank returned it. The guard below keeps them within what came in, whatever the calling code
-- does.
create table tenant.payment_refunds (
  tenant_id uuid not null,
  id uuid not null,
  payment_id uuid not null,
  command_id uuid not null,
  amount_minor bigint not null,
  state text not null,
  -- Why it failed. Of one that is `asked`: `refund_stuck`, nobody could find out for 7 days, or
  -- `account_closed`, nobody ever will.
  error_code text,
  provider_refund_id text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint payment_refunds_amount_check check (amount_minor > 0),
  constraint payment_refunds_state_check check (state in ('asked', 'done', 'failed')),
  constraint payment_refunds_done_check check (state <> 'done' or provider_refund_id is not null),
  constraint payment_refunds_provider_refund_id_len
    check (char_length(provider_refund_id) between 1 and 255),
  constraint payment_refunds_error_code_len check (char_length(error_code) <= 200),
  foreign key (tenant_id, payment_id) references tenant.payments (tenant_id, id)
);
create unique index payment_refunds_command_idx on tenant.payment_refunds (tenant_id, command_id);
create unique index payment_refunds_provider_idx
  on tenant.payment_refunds (tenant_id, provider_refund_id) where provider_refund_id is not null;
create index payment_refunds_payment_idx on tenant.payment_refunds (tenant_id, payment_id);
create index payment_refunds_changed_idx on tenant.payment_refunds (tenant_id, updated_at);
create index payment_refunds_asked_idx on tenant.payment_refunds (tenant_id, updated_at)
  where state = 'asked';
select tenant_fn.protect('tenant.payment_refunds');
revoke delete on tenant.payment_refunds from erp_client, erp_admin;

-- The guard of a refund, for the two app roles as in 4531. A new one first locks its payment
-- (`for no key update`, see 4531), so two at once are decided one after the other: what was asked for
-- is read by a statement of its own after the wait, and under read committed that statement sees
-- what the other one stored. Under repeatable read or serializable it would not, so such a
-- transaction is refused. A refund that is `done` is in `refunded_minor`, so only the rows that are
-- `asked` count beside it.
create function tenant_fn.payment_refunds_guard() returns pg_catalog.trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $fn$
declare
  received pg_catalog.int8;
  refunded pg_catalog.int8;
  asked_minor pg_catalog.numeric;
begin
  if current_user not in ('erp_client', 'erp_admin') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if current_setting('transaction_isolation') not in ('read committed', 'read uncommitted') then
      raise exception 'a refund needs a read committed transaction' using errcode = '42501';
    end if;
    -- A state that is not in the list is left to the check of the table.
    if new.state in ('done', 'failed') or new.provider_refund_id is not null
       or new.error_code is not null then
      raise exception 'a new refund is asked for, without a fact of the provider'
        using errcode = '42501';
    end if;
    select p.received_minor, p.refunded_minor into received, refunded
      from tenant.payments p
     where p.tenant_id = new.tenant_id and p.id = new.payment_id
       for no key update;
    if coalesce(received, 0) = 0 then
      raise exception 'only money that came in is given back' using errcode = '42501';
    end if;
    select coalesce(sum(r.amount_minor), 0) into asked_minor
      from tenant.payment_refunds r
     where r.tenant_id = new.tenant_id and r.payment_id = new.payment_id and r.state = 'asked';
    if new.amount_minor > received - refunded - asked_minor then
      raise exception 'the refunds of a payment never exceed what came in' using errcode = '42501';
    end if;
    return new;
  end if;
  if (new.tenant_id, new.id, new.payment_id, new.command_id, new.amount_minor, new.created_by,
      new.created_at)
     is distinct from
     (old.tenant_id, old.id, old.payment_id, old.command_id, old.amount_minor, old.created_by,
      old.created_at) then
    raise exception 'what was asked for a refund never changes' using errcode = '42501';
  end if;
  if old.provider_refund_id is not null
     and new.provider_refund_id is distinct from old.provider_refund_id then
    raise exception 'a fact of a refund is set once' using errcode = '42501';
  end if;
  -- One that was refused is `done` after all only when it turns out that the provider has it: two
  -- senders of one command were under way, and the other one's money left.
  if (old.state <> 'asked' and new.state = 'asked')
     or (old.state = 'failed' and new.state = 'done'
         and (old.provider_refund_id is not null or new.provider_refund_id is null)) then
    raise exception 'the state of a refund does not go back' using errcode = '42501';
  end if;
  return new;
end
$fn$;
create trigger payment_refunds_guard before insert or update on tenant.payment_refunds
  for each row execute function tenant_fn.payment_refunds_guard();
