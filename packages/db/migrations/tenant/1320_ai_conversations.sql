-- The chat's conversations (docs/design/part-13.md §3, track T13D): each user's own, kept for
-- `ai.conversationDays` (90 by default) after the last message. The only user who sees a
-- conversation is its `user_id`; `access_digest` (64 hex characters) is the digest of what the
-- user could see when it was last answered, so a conversation whose access changed is closed
-- (`closed_reason = 'access_changed'`). `grounds` of a message holds the record ids its answer
-- showed, at most 200 in all (`grounds_overflow` when there were more). Written through
-- `commitChange` by the client API; staff only read.
create table tenant.ai_conversations (
  tenant_id uuid not null,
  id uuid not null,
  user_id uuid not null,
  title text not null default '',
  access_digest text not null,
  closed_at timestamptz,
  closed_reason text,
  message_count int not null default 0,
  tokens bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null,
  primary key (tenant_id, id),
  constraint ai_conversations_closed_reason_check
    check (closed_reason is null or closed_reason in ('access_changed'))
);
create index ai_conversations_user_idx
  on tenant.ai_conversations (tenant_id, user_id, updated_at desc);
create index ai_conversations_expires_idx on tenant.ai_conversations (tenant_id, expires_at);
select tenant_fn.protect('tenant.ai_conversations');

create table tenant.ai_messages (
  tenant_id uuid not null,
  conversation_id uuid not null,
  seq int not null,
  id uuid not null,
  role text not null,
  parts jsonb not null,
  stopped text,
  grounds jsonb,
  grounds_overflow boolean not null default false,
  model text,
  tokens int not null default 0,
  created_at timestamptz not null default now(),
  primary key (tenant_id, conversation_id, seq),
  unique (tenant_id, id),
  constraint ai_messages_conversation_fkey
    foreign key (tenant_id, conversation_id)
    references tenant.ai_conversations (tenant_id, id) on delete cascade,
  constraint ai_messages_role_check check (role in ('user', 'assistant')),
  constraint ai_messages_stopped_check
    check (stopped is null or stopped in ('done', 'step_limit', 'declined'))
);
select tenant_fn.protect('tenant.ai_messages');

-- The default privileges of 0001 give both app roles all four verbs. Staff never write a
-- conversation; they only read (as for `device_settings`, 1300).
revoke insert, update, delete on tenant.ai_conversations from erp_admin;
revoke insert, update, delete on tenant.ai_messages from erp_admin;
