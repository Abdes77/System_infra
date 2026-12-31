-- Whether an assessment of a lead was made with emails whose sender nobody proved (track TINB4,
-- TINB4S08c, QINB.68; `inbox_messages.sender_proven`, 3618). A lead with nothing but such emails is
-- their writer's own and is assessed from them. Once somebody on it is proven, those emails give it
-- nothing, so the next assessment takes back what they gave: the mark of not being a fit, the keys
-- found in them and the values the inbox wrote. Then it is false again.
-- Additive: a constant default, nothing rewritten.
alter table tenant.inbox_lead_assessments
  add column from_unproven boolean not null default false;
