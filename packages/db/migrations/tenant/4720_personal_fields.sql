-- The own fields of a user (track TUP2, docs/design/part-47.md; autobuild/SPEC.md Q47.202): a field
-- one person added to a record type for themselves alone. `label` and the labels in `options`
-- (`[{ id, label }]`) are that person's own words. `removed_at`: since when the field is taken
-- away, null for one in use; the row stays 30 days, so that its owner can take it back.
-- `command_id`: the same command again finds the field it made. The twelve types are
-- `PERSONAL_FIELD_TYPES` of `@erp/records/model`; packages/db/test/personal-fields-table.test.ts
-- compares the two lists. The row has no save counter: a restore gives a column of that name new
-- numbers. `user_id` and `type_id` have no foreign key: users stand in the platform database, types
-- in the configuration. The wall between two users of one tenant is code (`packages/db/src/personal.ts`).
create table tenant.personal_fields (
  tenant_id uuid not null,
  id uuid not null,
  user_id uuid not null,
  type_id uuid not null,
  label text not null,
  field_type text not null,
  options jsonb not null default '[]',
  position int not null,
  removed_at timestamptz,
  command_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint personal_fields_command_key unique (tenant_id, user_id, command_id),
  constraint personal_fields_label_len check (char_length(label) between 1 and 80),
  constraint personal_fields_field_type_check check (field_type in (
    'text', 'longText', 'number', 'money', 'date', 'dateTime', 'boolean', 'choice', 'multiChoice',
    'email', 'phone', 'url'
  )),
  constraint personal_fields_position_check check (position >= 0),
  constraint personal_fields_options_array check (jsonb_typeof(options) = 'array'),
  constraint personal_fields_options_size check (octet_length(options::text) <= 32768)
);
create index personal_fields_type_idx on tenant.personal_fields (tenant_id, user_id, type_id);
select tenant_fn.protect('tenant.personal_fields');
