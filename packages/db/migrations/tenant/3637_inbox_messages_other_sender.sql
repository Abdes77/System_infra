-- Unified inbox (track TINB4, step TINB4S08f): who may speak in an email conversation.
-- `other_sender`: of an inbound email, whether it came from another address than the person of its
-- conversation (whoever knows a Message-ID can write into a thread); null for the other channels and
-- for every row written before this file, of which nothing is known.
-- Additive: a nullable column, no default, nothing rewritten.
alter table tenant.inbox_messages add column other_sender boolean;
