-- Unified inbox (track TINB, docs/design/part-36.md 4.1): the parts of an outbound message a
-- channel sends as several provider messages (a long text split, an attachment sent apart), so a
-- retry sends only the parts not yet sent.
create table tenant.inbox_message_parts (
  tenant_id uuid not null,
  message_id uuid not null,
  part int not null,
  external_id text,
  state text not null,
  sent_at timestamptz,
  error_code text,
  primary key (tenant_id, message_id, part),
  constraint inbox_message_parts_state_check check (state in ('sent', 'failed'))
);
select tenant_fn.protect('tenant.inbox_message_parts');
