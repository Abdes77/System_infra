-- Computed fields (part 7, docs/design/part-07.md 2.22 and 3.3): the state of a stored computed
-- field (mode `save` or `job`) per tenant. A field is ready when its row has the hash of the
-- current formula and state `ready`; until then nothing filters, sorts, groups or totals on it.
-- `formula_hash` is the sha256 hex of mode, a colon and the formula text (and the hashes of the
-- computed fields it reads); `cursor` is the last record id done, rows being passed in id order.
create table tenant.computed_fields (
  tenant_id uuid not null,
  field_id uuid not null,
  type_id uuid not null,
  formula_hash text not null,
  state text not null,
  cursor uuid,
  done bigint not null default 0,
  total bigint,
  error text,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key (tenant_id, field_id),
  constraint computed_fields_state_check check (state in ('filling', 'ready', 'failed'))
);
select tenant_fn.protect('tenant.computed_fields');
