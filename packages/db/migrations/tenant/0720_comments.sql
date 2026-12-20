-- Comments of a tenant (part 7): the text a member writes about a record, one level of replies.
-- A comment body is user text about a record; it leaves the server only after the record
-- store's get answered for the reader.
create table tenant.comments (
  tenant_id uuid not null,
  id uuid not null,
  type_id uuid not null,
  record_id uuid not null,
  parent_id uuid,
  author_id uuid not null,
  body text not null,
  mentions uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz,
  primary key (tenant_id, id),
  constraint comments_body_len check (char_length(body) <= 10000),
  constraint comments_mentions_max check (cardinality(mentions) <= 20),
  constraint comments_not_own_parent check (parent_id is distinct from id)
);
create index comments_record_idx
  on tenant.comments (tenant_id, type_id, record_id, created_at desc, id);
create index comments_parent_idx
  on tenant.comments (tenant_id, parent_id)
  where parent_id is not null;
select tenant_fn.protect('tenant.comments');
