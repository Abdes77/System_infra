-- Lead-centred inbox (track TINB, docs/design/part-36.md 13 L2 and L3, QINB.91): every identity
-- resolves to a lead record. `lead_id` and `lead_type_id` are plain columns of the identity (a
-- merge of TINB4 repoints them); `lead_command_id` is the `commandId` of the lead record the
-- identity creates, written before the create so a retry creates it once. The new columns are
-- nullable: an additive change to the table 3602 creates in the same release.
alter table tenant.inbox_identities
  add column lead_id uuid,
  add column lead_type_id uuid,
  add column lead_command_id uuid;

-- The normalized keys an identity proves (lower-case email address, E.164 phone number), so a
-- new identity finds the lead of an earlier one with the same key.
create table tenant.inbox_identity_keys (
  tenant_id uuid not null,
  kind text not null,
  value text not null,
  identity_id uuid not null,
  lead_id uuid,
  primary key (tenant_id, kind, value, identity_id),
  constraint inbox_identity_keys_kind_check check (kind in ('email', 'phone'))
);
create index inbox_identity_keys_value_idx on tenant.inbox_identity_keys (tenant_id, kind, value);
select tenant_fn.protect('tenant.inbox_identity_keys');

-- The inbox state of each lead: unread per lead (a shared inbox), the times the list sorts by.
create table tenant.inbox_lead_state (
  tenant_id uuid not null,
  lead_id uuid not null,
  type_id uuid not null,
  unread_count int not null default 0,
  last_inbound_at timestamptz,
  last_message_at timestamptz,
  last_read_at timestamptz,
  last_read_by uuid,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, lead_id),
  constraint inbox_lead_state_unread_check check (unread_count >= 0)
);
create index inbox_lead_state_recent_idx on tenant.inbox_lead_state
  (tenant_id, last_message_at desc);
select tenant_fn.protect('tenant.inbox_lead_state');
