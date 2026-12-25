-- The channels a company posts on (track TPO1, docs/design/part-58.md section 4, D26): one row per
-- account at a network (a Page, a profile, a place). `external_id` is the network's id of it, once
-- per tenant and network.
-- - `connection_id` is the integration connection whose sign-in posts there; the token is in that
--   connection, never here. No foreign key, as in `tenant.inbox_channels`: a channel outlives its
--   connection as `sign_in_again` or `removed`, and only an `active` one must name one.
-- - `checked_at` is when the network was last asked about the account, `check_due_at` when it is asked
--   next (null: due now). Two columns: a missed question is not due again at once.
-- - `consent_*`: who agreed to automatic posting, when, and to which revision of the text (D14).
-- - `org_unit_ids`: the branches that may post there; empty is everybody.
-- - `facts`: what the network says of the account (its limits, whether it pays).
-- - `version` is the lock of a save. A tenant restore keeps the table (kind `keep`).
-- Safe to run again.
create table if not exists tenant.post_channels (
  tenant_id uuid not null,
  id uuid not null,
  network text not null,
  external_id text not null,
  parent_external_id text,
  name text not null,
  connection_id uuid,
  status text not null default 'active',
  sign_in_ends_at timestamptz,
  warned_at timestamptz,
  checked_at timestamptz,
  check_due_at timestamptz,
  automatic boolean not null default false,
  consent_by uuid,
  consent_at timestamptz,
  consent_text_rev int,
  comments boolean not null default false,
  comments_wanted boolean not null default false,
  inbox_channel_id uuid,
  org_unit_ids uuid[] not null default '{}',
  facts jsonb not null default '{}',
  error_code text,
  version int not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint post_channels_network_check check (network ~ '^[a-z][a-z0-9_]{0,39}$'),
  constraint post_channels_external_id_len check (char_length(external_id) between 1 and 300),
  constraint post_channels_parent_external_id_len
    check (char_length(parent_external_id) between 1 and 300),
  constraint post_channels_name_len check (char_length(name) <= 200),
  constraint post_channels_status_check
    check (status in ('active', 'paused', 'sign_in_again', 'removed')),
  constraint post_channels_connection_check
    check (status <> 'active' or connection_id is not null),
  constraint post_channels_facts_object check (jsonb_typeof(facts) = 'object'),
  constraint post_channels_facts_size check (octet_length(facts::text) <= 16384),
  constraint post_channels_error_code_check check (error_code ~ '^[a-z][a-z0-9_]{0,59}$'),
  constraint post_channels_version_min check (version >= 1)
);
create unique index if not exists post_channels_external_idx
  on tenant.post_channels (tenant_id, network, external_id);
create index if not exists post_channels_connection_idx
  on tenant.post_channels (tenant_id, connection_id);
-- `protect` makes the policy anew; both in the migrator's one transaction.
drop policy if exists tenant_isolation on tenant.post_channels;
select tenant_fn.protect('tenant.post_channels');
