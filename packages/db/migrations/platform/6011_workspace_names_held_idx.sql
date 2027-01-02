-- erp:no-transaction
-- The names of deleted workspaces that are still held, for `platform.subdomain_held`
-- (6011_workspace_names_held.sql). The table exists and holds rows, so the index is built concurrently,
-- outside a transaction; until it is there the same rows are found without it.
create index concurrently if not exists deletion_certificates_held_idx on platform.deletion_certificates (subdomain)
  where name_freed_at is null;
