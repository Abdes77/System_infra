-- Unified inbox (track TINB2, review repair F-1 and F-4; docs/design/part-36.md 13 L2 and L5): the
-- kind of channel an identity wrote on, kept on the identity. Whether an identity's keys are proven
-- (an email, a phone number) or only typed (the website chat) follows from it, and must still be
-- known after an administrator removed the channel. Additive: nullable; a row written before this
-- file has null, and the reader takes the kind of its channel while that exists. A row with
-- neither is of a channel removed before this file: no website chat was released then.
alter table tenant.inbox_identities add column channel_kind text;
