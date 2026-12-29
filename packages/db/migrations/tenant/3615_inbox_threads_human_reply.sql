-- Unified inbox (track TINB2, merge repair; docs/design/part-36.md D13): when a person last answered
-- the conversation from the provider's own app (Meta's inbox, WhatsApp on the phone), as the
-- provider timed it. The provider delivers a webhook again after any answer but 200, and what we
-- sent meanwhile moves `last_outbound_at`, so that time cannot tell a reply seen before from a new
-- one; a reply at or before this time is one already applied (or older than one) and changes
-- nothing. Additive: nullable, null on every existing row.
alter table tenant.inbox_threads add column last_human_reply_at timestamptz;
