-- Unified inbox (bundle 4, review finding M1; docs/design/part-36.md D13 and 13 L2): what is known of
-- who sent an inbound message, kept after its staged payload is cleared.
-- `sender_proven`: of an email, whether its sender is proven (the receiving server says DMARC
-- passed, no Reply-To names somebody else, and it is the person of the conversation); null for the
-- other channels and for every row written before this file, which counts as not proven.
-- `automated`: the adapter's mark of a message no automatic turn may answer (`dmarc_fail`).
-- `seq`: the thread's `message_seq` the message got when it was stored, so that the messages a turn
-- answers (`seq > handled_through_seq`) are known exactly.
-- Additive: nullable columns, no default, nothing rewritten.
alter table tenant.inbox_messages
  add column sender_proven boolean,
  add column automated text,
  add column seq integer;
