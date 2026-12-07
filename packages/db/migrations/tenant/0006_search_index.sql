-- The search index of records (extra `records.search`): one row per record with the text of its
-- text, long text, email, phone and URL fields as a `simple` tsvector. It is a copy of record
-- data, keyed by tenant, type and record (SPEC section 5): the reader takes only ids from it and
-- gets the rows from the record store. The record store keeps it in the same transaction as the
-- record write; existing records are indexed by the online step 0002_search_index.
create table tenant.search_index (
  tenant_id uuid not null,
  type_id uuid not null,
  record_id uuid not null,
  tsv tsvector not null,
  primary key (tenant_id, type_id, record_id)
);
create index search_index_tsv_idx on tenant.search_index using gin (tsv);
select tenant_fn.protect('tenant.search_index');
