-- Whom a member confirmed as one person when they merged two leads (track TINB4, docs/design/part-36.md
-- 13 L5): one row per identity that was the person of its side at that moment, on both sides, under
-- the merge suggestion the member decided. Rows of one suggestion join their identities in the
-- scope the AI may read (`SCOPE_IDENTITIES_SQL` of packages/server/src/inbox/lead-scope.ts), as long
-- as they are on the same lead. An automatic merge writes none. `from_lead_id` is the lead the
-- identity was on when it was confirmed. No foreign key, as every inbox table.
create table tenant.inbox_identity_confirmations (
  tenant_id uuid not null,
  suggestion_id uuid not null,
  identity_id uuid not null,
  from_lead_id uuid not null,
  confirmed_by uuid not null,
  confirmed_at timestamptz not null default now(),
  primary key (tenant_id, suggestion_id, identity_id)
);
create index inbox_identity_confirmations_identity_idx on tenant.inbox_identity_confirmations
  (tenant_id, identity_id);
select tenant_fn.protect('tenant.inbox_identity_confirmations');
