-- When a lead was last assessed (track TINB4, QINB.68): the time of the last assessment whose answer is
-- on the record, exact also when that assessment changed nothing. The record's own field is not
-- written for a repeat within the hour, so that its history does not fill with versions that say
-- nothing. Null: none since this migration.
alter table tenant.inbox_lead_assessments
  add column assessed_at timestamptz;
