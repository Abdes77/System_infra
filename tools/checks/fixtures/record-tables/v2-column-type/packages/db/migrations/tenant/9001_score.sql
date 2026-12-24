-- A type the renderer of generated tables does not hold.
alter table tenant.records_v2
  add column score numeric(12, 2);
