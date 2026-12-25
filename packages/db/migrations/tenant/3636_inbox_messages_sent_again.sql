-- Unified inbox (track TINB4, step TINB4S08e): the daily limit of a channel counts a message that is
-- sent again in the day it is sent again, each time.
-- `sent_again`: how many more times the message was queued on the UTC day of its `queued_at`, after the
-- first time that day; a message queued on another day than it was written starts at 0 there.
-- Additive: a constant default, nothing rewritten.
alter table tenant.inbox_messages add column sent_again integer not null default 0;
