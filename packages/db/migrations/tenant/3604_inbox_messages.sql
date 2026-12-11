-- Unified inbox (track TINB, docs/design/part-36.md 4.1 and D3): the delivery state of each
-- message record (`message_id` is the record's id). An inbound message is staged here with its
-- `payload` and the ids of the records it will create (`command_id` for the message,
-- `conversation_command_id` for a new conversation: records.md §6.14 forbids one key for two
-- creates); `payload` is cleared when the records are stored, so it is null in every state but
-- `staged` and `draft`. The provider's message id dedupes per channel and direction.
create table tenant.inbox_messages (
  tenant_id uuid not null,
  message_id uuid not null,
  type_id uuid not null,
  conversation_id uuid not null,
  channel_id uuid not null,
  direction text not null,
  state text not null,
  external_id text,
  command_id uuid not null,
  conversation_command_id uuid,
  payload jsonb,
  attempts int not null default 0,
  error_code text,
  received_at timestamptz,
  queued_at timestamptz,
  sent_at timestamptz,
  delivered_at timestamptz,
  read_at timestamptz,
  failed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, message_id),
  constraint inbox_messages_direction_check check (direction in ('in', 'out')),
  constraint inbox_messages_state_check check (
    state in ('staged', 'stored', 'draft', 'queued', 'sending', 'sent', 'delivered', 'read',
              'failed', 'skipped')
  ),
  constraint inbox_messages_payload_size
    check (payload is null or octet_length(payload::text) <= 262144),
  constraint inbox_messages_payload_state
    check (payload is null or state in ('staged', 'draft'))
);
create unique index inbox_messages_external_idx on tenant.inbox_messages
  (tenant_id, channel_id, direction, external_id) where external_id is not null;
create index inbox_messages_state_idx on tenant.inbox_messages (tenant_id, state, updated_at);
create index inbox_messages_conversation_idx on tenant.inbox_messages
  (tenant_id, conversation_id, created_at);
select tenant_fn.protect('tenant.inbox_messages');
