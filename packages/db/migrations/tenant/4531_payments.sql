-- Tenant payments (track TWS9, docs/design/part-45.md section 4, Q45.903): a payment a tenant
-- takes from its own customer through its own connected account, and the tokens of its pay
-- addresses. The database holds the rules: `state` always follows from the facts beside it (a
-- check), what was agreed never changes, and a fact, once there, stays (the guard below).
--
-- Locks: the tables of 4531 to 4533 reference `tenant.payments`, and such a reference takes a
-- key-share lock on the payment. So every lock on a payment, here and in all code of the track,
-- is `for no key update`, never `for update`: it shuts out a second writer and does not hold up
-- the insert of a token. `session_id` and `intent_id` are unique by partial indexes for the same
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
  opens_until timestamptz not null,
  expires_at timestamptz not null,
  session_id text,
  session_url text,
  intent_id text,
  paid_at timestamptz,
  expired_at timestamptz,
  refunded_minor bigint not null default 0,
  dispute_count integer not null default 0,
  dispute_state text,
  state text not null,
  alarm_code text,
  -- Last compared with the provider.
  looked_at timestamptz,
  -- When the next look is due; null: none.
  look_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint payments_purpose_check check (purpose ~ '^[a-z][a-z0-9_.]{0,39}$'),
  constraint payments_reference_id_len check (char_length(reference_id) between 1 and 200),
  constraint payments_amount_check check (amount_minor between 1 and 99999999),
  constraint payments_currency_check check (currency ~ '^[A-Z]{3}$'),
  constraint payments_lines_check check (jsonb_typeof(lines) = 'array'),
  constraint payments_email_len check (char_length(email) <= 320),
  constraint payments_success_url_len check (char_length(success_url) <= 2000),
  constraint payments_cancel_url_len check (char_length(cancel_url) <= 2000),
  constraint payments_account_id_check
    check (char_length(account_id) between 1 and 100 and account_id ~ '^[A-Za-z0-9_]+$'),
  constraint payments_expires_check check (expires_at > opens_until),
  constraint payments_session_id_len check (char_length(session_id) between 1 and 255),
  constraint payments_intent_id_len check (char_length(intent_id) between 1 and 255),
  constraint payments_refunded_check
    check (refunded_minor between 0 and amount_minor and (paid_at is not null or refunded_minor = 0)),
  constraint payments_dispute_count_check check (dispute_count >= 0),
  constraint payments_dispute_state_check check (dispute_state in ('open', 'won', 'lost')),
  constraint payments_alarm_code_len check (char_length(alarm_code) <= 64),
  -- The order is the rule: a dispute that is open or lost, then money that came (also after the
  -- page had expired), then the end of the page.
  constraint payments_state_check check (
    state = case
      when dispute_state in ('open', 'lost') then 'disputed'
      when paid_at is not null then
        case
          when refunded_minor >= amount_minor then 'refunded'
          when refunded_minor > 0 then 'partly_refunded'
          else 'paid'
        end
      when expired_at is not null then 'expired'
      else 'started'
    end
  )
);
create unique index payments_command_idx on tenant.payments (tenant_id, command_id);
create unique index payments_session_idx on tenant.payments (tenant_id, session_id)
  where session_id is not null;
create unique index payments_intent_idx on tenant.payments (tenant_id, intent_id)
  where intent_id is not null;
create index payments_look_idx on tenant.payments (tenant_id, look_at) where state = 'started';
create index payments_reference_idx on tenant.payments (tenant_id, purpose, reference_id);
create index payments_opened_idx on tenant.payments (tenant_id, created_at)
  where session_id is not null;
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
       or new.paid_at is not null or new.expired_at is not null or new.looked_at is not null
       or new.refunded_minor is distinct from 0
       or new.dispute_count is distinct from 0 or new.dispute_state is not null then
      raise exception 'a new payment is started, without a fact of the provider'
        using errcode = '42501';
    end if;
    return new;
  end if;
  if (new.tenant_id, new.id, new.purpose, new.reference_id, new.command_id, new.amount_minor,
      new.currency, new.lines, new.automatic_tax, new.success_url, new.cancel_url,
      new.account_id, new.opens_until, new.expires_at, new.created_at)
     is distinct from
     (old.tenant_id, old.id, old.purpose, old.reference_id, old.command_id, old.amount_minor,
      old.currency, old.lines, old.automatic_tax, old.success_url, old.cancel_url,
      old.account_id, old.opens_until, old.expires_at, old.created_at) then
    raise exception 'what was agreed for a payment never changes' using errcode = '42501';
  end if;
  if (old.session_id is not null and new.session_id is distinct from old.session_id)
     or (old.intent_id is not null and new.intent_id is distinct from old.intent_id)
     or (old.paid_at is not null and new.paid_at is distinct from old.paid_at)
     or (old.expired_at is not null and new.expired_at is distinct from old.expired_at) then
    raise exception 'a fact of a payment is set once' using errcode = '42501';
  end if;
  if new.email is not null and new.email is distinct from old.email then
    raise exception 'the e-mail address of a payment is only removed' using errcode = '42501';
  end if;
  if new.dispute_count < old.dispute_count then
    raise exception 'the disputes of a payment never become fewer' using errcode = '42501';
  end if;
  return new;
end
$fn$;
create trigger payments_guard before insert or update on tenant.payments
  for each row execute function tenant_fn.payments_guard();

-- The tokens of the pay addresses of a payment: the SHA-256 of each, never the token. Not a
-- column of the payment: a caller that prepares the same payment again gets a working address,
-- and a stored hash cannot give the first one back.
create table tenant.payment_tokens (
  tenant_id uuid not null,
  token_hash text not null,
  payment_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (tenant_id, token_hash),
  constraint payment_tokens_hash_check check (token_hash ~ '^[0-9a-f]{64}$'),
  foreign key (tenant_id, payment_id) references tenant.payments (tenant_id, id)
);
create index payment_tokens_payment_idx
  on tenant.payment_tokens (tenant_id, payment_id, created_at);
select tenant_fn.protect('tenant.payment_tokens');
revoke update on tenant.payment_tokens from erp_client, erp_admin;
