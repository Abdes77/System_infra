-- The values a user wrote in their own fields (track TUP2, docs/design/part-47.md;
-- autobuild/SPEC.md Q47.202): one row per record and user. `data` maps the id of an own field
-- (`tenant.personal_fields`, 4720) to its value; a record without a value has no row. `lost_since`:
-- since when the sweep finds the record out of the user's reach, null while it is in reach.
-- `personal_values_data_size` is a last stop, not the limit people meet: that is 16 KB of JSON,
-- kept by the code, and the text of a `jsonb` can be much longer than the JSON that was sent.
-- No save counter and no foreign key, for the reasons of 4720; what a record's removal does to its
-- rows is the code's. The wall between two users of one tenant is code (`packages/db/src/personal.ts`).
create table tenant.personal_values (
  tenant_id uuid not null,
  type_id uuid not null,
  record_id uuid not null,
  user_id uuid not null,
  data jsonb not null,
  lost_since timestamptz,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, type_id, record_id, user_id),
  constraint personal_values_data_object check (jsonb_typeof(data) = 'object'),
  constraint personal_values_data_filled check (data <> '{}'::jsonb),
  constraint personal_values_data_size check (octet_length(data::text) <= 65536)
);
-- What one user wrote, by type: the reading of a page of records, and the walk of the sweep.
create index personal_values_user_idx
  on tenant.personal_values (tenant_id, user_id, type_id, record_id);
select tenant_fn.protect('tenant.personal_values');
