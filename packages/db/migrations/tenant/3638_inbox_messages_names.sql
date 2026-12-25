-- Unified inbox (track TINB4, step TINB4S08i): which meetings a text of the AI tells the customer of.
-- `names_bookings`: of an outbound message a reply turn wrote, the ids of the live bookings its text
-- names; `names_cancelled`: of those it says are cancelled. Both empty when it names none; null for
-- every other message and for every row written before this file, of which nothing is known.
-- Ids only: what a booking is, is read from its record. Additive: nullable columns, no default,
-- nothing rewritten. No index: they are read of rows found by their state or conversation.
alter table tenant.inbox_messages
  add column names_bookings uuid[],
  add column names_cancelled uuid[];
