-- The guards of a payment (4531) and of a refund (4533) bind every role but the owner of the table
-- (track T12H, T12HS03b). They named the roles they bind and let every other one pass, so a role
-- that was given the same rights on these tables later was bound by no rule of a payment. Now they
-- name none: whoever is not the owner is bound, also a role made later. The owner still passes, so
-- the deletion of a tenant and a restore work, whose functions run as the owner.
--
-- Only the first test of each body is new; the rest is that of 4531 and 4533, word for word.
-- `create or replace` keeps the owner and the rights of a function (nobody may call these two) and
-- the triggers.
create or replace function tenant_fn.payments_guard() returns pg_catalog.trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $fn$
begin
  if exists (
    select 1 from pg_catalog.pg_class c
     where c.oid = tg_relid and pg_get_userbyid(c.relowner) = current_user
  ) then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.state is distinct from 'started'
       or new.session_id is not null or new.session_url is not null or new.intent_id is not null
       or new.paid_at is not null or new.expired_at is not null or new.waiting_at is not null
       or new.looked_at is not null or new.merged_look_at is not null
       or new.received_minor is distinct from 0 or new.received_currency is not null
       or new.refunded_minor is distinct from 0 or new.refund_pending
       or new.refunds_listed is distinct from 0 or new.refunds_failed is distinct from 0
       or new.refunded_at is not null or new.dispute is not null then
      raise exception 'a new payment is started, without a fact of the provider'
        using errcode = '42501';
    end if;
    return new;
  end if;
  if (new.tenant_id, new.id, new.purpose, new.reference_id, new.command_id, new.amount_minor,
      new.currency, new.lines, new.automatic_tax, new.success_url, new.cancel_url,
      new.account_id, new.pay_token_hash, new.pay_until, new.created_at)
     is distinct from
     (old.tenant_id, old.id, old.purpose, old.reference_id, old.command_id, old.amount_minor,
      old.currency, old.lines, old.automatic_tax, old.success_url, old.cancel_url,
      old.account_id, old.pay_token_hash, old.pay_until, old.created_at) then
    raise exception 'what was agreed for a payment never changes' using errcode = '42501';
  end if;
  -- The session may be known before the address of its page, so each is set for itself.
  if (old.session_id is not null and new.session_id is distinct from old.session_id)
     or (old.session_url is not null and new.session_url is distinct from old.session_url)
     or (old.intent_id is not null and new.intent_id is distinct from old.intent_id)
     or (old.paid_at is not null and new.paid_at is distinct from old.paid_at)
     or (old.expired_at is not null and new.expired_at is distinct from old.expired_at)
     or (old.waiting_at is not null and new.waiting_at is distinct from old.waiting_at)
     or (old.received_minor <> 0 and new.received_minor is distinct from old.received_minor)
     or (old.received_currency is not null
         and new.received_currency is distinct from old.received_currency) then
    raise exception 'a fact of a payment is set once' using errcode = '42501';
  end if;
  if new.email is not null and new.email is distinct from old.email then
    raise exception 'the e-mail address of a payment is only removed' using errcode = '42501';
  end if;
  if old.dispute is not null and new.dispute is null then
    raise exception 'a dispute of a payment is decided, never forgotten' using errcode = '42501';
  end if;
  return new;
end
$fn$;

create or replace function tenant_fn.payment_refunds_guard() returns pg_catalog.trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $fn$
declare
  received pg_catalog.int8;
  refunded pg_catalog.int8;
  asked_minor pg_catalog.numeric;
begin
  if exists (
    select 1 from pg_catalog.pg_class c
     where c.oid = tg_relid and pg_get_userbyid(c.relowner) = current_user
  ) then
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
