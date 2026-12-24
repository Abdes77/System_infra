-- Meeting scheduling (track TSCH2, design part 37 M3, Q37.51 and Q37.58): the times offered to a
-- caller, one row per caller and slot, so that a booking accepts only a time offered to that same
-- caller, with or without an inbox conversation. `caller_key` is the inbox conversation's id
-- (`inbox_lead`), the lower-case hex SHA-256 of the visitor's token (`website_visitor`) or the
-- user's id (`user`); `slot_id` is the id `slotIdOf` of `@erp/scheduling` gives a slot (its start
-- in UTC). The checks allow only these forms: no record data, name, address, token or text. A
-- tenant restore keeps the rows (restore kind `keep`): they are short-lived, and a booking checks
-- that the slot is free anyway.
create table tenant.schedule_offers (
  tenant_id uuid not null,
  caller_kind text not null,
  caller_key text not null,
  slot_id text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  primary key (tenant_id, caller_kind, caller_key, slot_id),
  constraint schedule_offers_caller_kind_check
    check (caller_kind in ('inbox_lead', 'website_visitor', 'user')),
  constraint schedule_offers_caller_key_check check (case
    when caller_kind in ('inbox_lead', 'user')
      then caller_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    when caller_kind = 'website_visitor' then caller_key ~ '^[0-9a-f]{64}$'
  end),
  constraint schedule_offers_slot_id_check
    check (slot_id ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}Z$')
);
create index schedule_offers_expires_idx on tenant.schedule_offers (tenant_id, expires_at);
select tenant_fn.protect('tenant.schedule_offers');
