-- Which facts on a lead's record come from an email whose sender nobody proved (track TINB4,
-- TINB4S08d, QINB.68; `inbox_messages.sender_proven`, 3618): the members see them marked, and nothing
-- automatic uses one as a contact detail. Field ids only, never a value:
--   { "fields": [...], "pending": [...] }
-- `fields`: those of the values on the record (what an assessment wrote, and the name the ingest took);
-- `pending`: those of the write that is stored and not confirmed. It says something only while
-- `writing_seq` is set; the confirmation moves it to `fields`.
-- Additive: a constant default, nothing rewritten.
alter table tenant.inbox_lead_assessments
  add column unconfirmed jsonb not null default '{}',
  add constraint inbox_lead_assessments_unconfirmed_object
    check (jsonb_typeof(unconfirmed) = 'object'),
  add constraint inbox_lead_assessments_unconfirmed_size
    check (octet_length(unconfirmed::text) <= 8192);
