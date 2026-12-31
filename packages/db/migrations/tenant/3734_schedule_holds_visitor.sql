-- Unified inbox and scheduling (track TINB4, step TINB4S08f): what the AI books for website visitors is
-- limited per tenant and day, and per email address or phone number. The number is of the block of the
-- table: one of 36xx would run before the table exists.
-- `visitor_keys`: set on a hold the AI made for a lead only a website chat knows, null on every other
-- and on every row written before this file. One entry per contact detail the visitor gave: the SHA-256
-- (hex) of the tenant, the kind and the detail, so no address or number is here.
-- Additive: the column is new and nullable, so every existing row keeps its meaning. No
-- index: the holds of a day and those ahead are found by the ones there are (`visitorLimit`).
alter table tenant.schedule_holds
  add column visitor_keys text[],
  add constraint schedule_holds_visitor_keys_check
    check (cardinality(visitor_keys) between 1 and 2
           and visitor_keys[1] ~ '^[0-9a-f]{64}$'
           and (cardinality(visitor_keys) = 1 or visitor_keys[2] ~ '^[0-9a-f]{64}$'));
