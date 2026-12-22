-- AI replies of the unified inbox (track TINB3, docs/design/part-36.md 4.3, QINB.40). Additive:
-- every new column has a default or is nullable, so every existing row stays valid and nothing
-- is converted.
--
-- `tenant.inbox_settings.ai`: the tenant's AI settings, one JSON object checked by the zod schema
-- `inboxAiSettingsSchema` (packages/server/src/inbox/ai/settings.ts) before it is written; the
-- table only bounds its type and size (16,384 bytes of `ai::text`, AI_SETTINGS_MAX_BYTES).
alter table tenant.inbox_settings
  add column ai jsonb not null default '{}',
  add constraint inbox_settings_ai_object check (jsonb_typeof(ai) = 'object'),
  add constraint inbox_settings_ai_size check (octet_length(ai::text) <= 16384);

-- `tenant.inbox_channels.ai_mode`: what the AI does on the channel: nothing (`off`), write a draft
-- a member approves (`draft`), or send its reply (`auto`).
alter table tenant.inbox_channels
  add column ai_mode text not null default 'off',
  add constraint inbox_channels_ai_mode_check check (ai_mode in ('off', 'draft', 'auto'));

-- `tenant.inbox_threads`, the AI state of a conversation. Contract for every later step:
--   ai_paused_until   null: the AI is not paused; a future time: paused until then (a past time
--                     counts as not paused); 'infinity': paused until a member releases it.
--   ai_paused_reason  who paused it: 'member' (a member replied or took over), 'provider' (a
--                     reply from the provider's own app), 'ai' (the AI handed over). Null when
--                     not paused.
--   ai_paused_by      the member who paused it when the reason is 'member'; null otherwise.
--   reply_lease_until the reply job's claim on the conversation; null or past: unclaimed.
--   handled_through_seq the highest `message_seq` an AI turn has answered (or chose not to); a
--                     turn starts only when `message_seq` is greater.
alter table tenant.inbox_threads
  add column ai_paused_until timestamptz,
  add column ai_paused_by uuid,
  add column ai_paused_reason text,
  add column reply_lease_until timestamptz,
  add column handled_through_seq int not null default 0,
  add constraint inbox_threads_ai_paused_reason_check
    check (ai_paused_reason in ('member', 'provider', 'ai')),
  add constraint inbox_threads_handled_seq_check check (handled_through_seq >= 0);
