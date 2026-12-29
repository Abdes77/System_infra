-- Tenant payments (track TWS9, docs/design/part-45.md section 4, Q45.903): a payment a tenant
-- takes from its own customer through its own connected account. The database holds the rules:
-- `state` always follows from the facts beside it (a check), what was agreed never changes, and a
-- fact, once there, stays (the guard below).
--
-- Money that came in (`received_minor`, in `received_currency`) is one thing, a payment that counts
-- as paid (`paid_at`) another: with another sum than ours the payment `differs` until somebody
-- decides. A dispute stands beside the state and changes nothing of it.
--
-- `merged_look_at` is the beginning of the latest look at the provider whose facts were merged, by
-- the clock of this database (`clock_timestamp()`). A dispute can go back again and counts only
-- from a look that began later. `looked_at` is "last tried", also when that learned nothing; it
-- chooses what the daily run looks at and is never compared with a look.
--
-- `refunded_minor` is the provider's own total of what was given back, whoever gave it, and it can
-- fall again when a bank returns a refund. So the daily run keeps looking at a payment of any age
-- while `refund_pending` (the latest look showed a refund that is under way) and for 30 days after
-- `refunded_at` (when a list last had a new refund and money was given back, also when the total
-- did not rise with it, because another one had failed).
--
-- `refunds_listed` and `refunds_failed` say which list of refunds that total comes from: how many it
-- had, by whomever, and how many of them had failed or were cancelled. The provider takes none off
-- its list, and one that failed stays failed, so neither number falls there: a list with fewer of
-- either was read earlier than the stored one, whenever its look began, and changes nothing here.
--
-- The pay address: `pay_token_hash` is the SHA-256 of its token, never the token. The token is
-- derived from the payment and a key of the server (tenant-payments/pay-token.ts), so the same
-- address can be given out again. It makes a page until `pay_until`, an hour after the start.
--
-- Locks: the tables of 4532 and 4533 reference `tenant.payments`, and such a reference takes a
-- key-share lock on the payment. So every lock on a payment, here and in all code of the track,
-- is `for no key update`, never `for update`: it shuts out a second writer and does not hold up
-- the insert of an event. `session_id` and `intent_id` are unique by partial indexes for the same
-- reason: an update of a column of a plain unique index takes the stronger lock.
create table tenant.payments (
  tenant_id uuid not null,
  id uuid not null,
  purpose text not null,
  reference_id text not null,
  command_id uuid not null,
  amount_minor bigint not null,
  currency text not null,
  lines jsonb not null,
  email text,
  automatic_tax boolean not null,
  success_url text not null,
  cancel_url text not null,
  account_id text not null,
  pay_token_hash text not null,
  pay_until timestamptz not null,
  session_id text,
  session_url text,
  intent_id text,
  paid_at timestamptz,
  expired_at timestamptz,
  -- When the provider said that the money of a finished page comes later.
  waiting_at timestamptz,
  received_minor bigint not null default 0,
  received_currency text,
  refunded_minor bigint not null default 0,
  refund_pending boolean not null default false,
  refunds_listed integer not null default 0,
  refunds_failed integer not null default 0,
  refunded_at timestamptz,
  dispute text,
  state text not null,
  alarm_code text,
  merged_look_at timestamptz,
  looked_at timestamptz,
  -- When the next look is due; null: none.
  look_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint payments_purpose_check check (purpose ~ '^[a-z][a-z0-9_.]{0,39}$'),
  -- An id and not a text, because it goes into audit rows, which nobody can erase.
  constraint payments_reference_id_check
    check (reference_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$'),
  constraint payments_amount_check check (amount_minor between 1 and 99999999),
  constraint payments_currency_check check (currency ~ '^[A-Z]{3}$'),
  constraint payments_lines_check check (jsonb_typeof(lines) = 'array'),
  constraint payments_email_len check (char_length(email) <= 320),
  constraint payments_success_url_len check (char_length(success_url) <= 2000),
  constraint payments_cancel_url_len check (char_length(cancel_url) <= 2000),
  constraint payments_account_id_check
    check (char_length(account_id) between 1 and 100 and account_id ~ '^[A-Za-z0-9_]+$'),
  constraint payments_pay_token_hash_check check (pay_token_hash ~ '^[0-9a-f]{64}$'),
  constraint payments_session_id_len check (char_length(session_id) between 1 and 255),
  constraint payments_intent_id_len check (char_length(intent_id) between 1 and 255),
  -- The most a program can hold exactly; another currency may have many more minor units.
  constraint payments_received_check check (received_minor between 0 and 9007199254740991),
  constraint payments_received_currency_check
    check (received_currency ~ '^[A-Z]{3}$' and (received_currency is null) = (received_minor = 0)),
  constraint payments_paid_check check (paid_at is null or received_minor > 0),
  constraint payments_refunded_check check (refunded_minor between 0 and received_minor),
  constraint payments_refunds_listed_check check (refunds_listed >= 0),
  constraint payments_refunds_failed_check check (refunds_failed between 0 and refunds_listed),
  constraint payments_dispute_check check (dispute in ('open', 'won', 'lost')),
  constraint payments_alarm_code_len check (char_length(alarm_code) <= 64),
  -- The order is the rule: money that came in (also after the page had expired), then the end of
  -- the page, then the wait for a slow method. A differing sum of which only a part was given back
  -- still differs: nobody has decided yet.
  constraint payments_state_check check (
    state = case
      when received_minor > 0 then
        case
          when refunded_minor >= received_minor then 'refunded'
          when paid_at is null then 'differs'
          when refunded_minor > 0 then 'partly_refunded'
          else 'paid'
        end
      when expired_at is not null then 'expired'
      when waiting_at is not null then 'waiting'
      else 'started'
    end
  )
);
create unique index payments_command_idx on tenant.payments (tenant_id, command_id);
create unique index payments_pay_token_idx on tenant.payments (tenant_id, pay_token_hash);
create unique index payments_session_idx on tenant.payments (tenant_id, session_id)
  where session_id is not null;
create unique index payments_intent_idx on tenant.payments (tenant_id, intent_id)
  where intent_id is not null;
create index payments_look_idx on tenant.payments (tenant_id, look_at)
  where state in ('started', 'waiting');
create index payments_reference_idx on tenant.payments (tenant_id, purpose, reference_id);
create index payments_opened_idx on tenant.payments (tenant_id, created_at)
  where session_id is not null;
create index payments_refund_pending_idx on tenant.payments (tenant_id, id) where refund_pending;
create index payments_refunded_idx on tenant.payments (tenant_id, refunded_at)
  where refunded_at is not null;
select tenant_fn.protect('tenant.payments');
revoke delete on tenant.payments from erp_client, erp_admin;

-- The guard of a payment. It binds the two app roles; the owner passes, so the deletion of a
-- tenant and a restore work. `insert ... on conflict do update` passes both branches. Every
-- refusal is 42501, like a missing privilege.
create function tenant_fn.payments_guard() returns pg_catalog.trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $fn$
begin
  if current_user not in ('erp_client', 'erp_admin') then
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
create trigger payments_guard before insert or update on tenant.payments
  for each row execute function tenant_fn.payments_guard();
