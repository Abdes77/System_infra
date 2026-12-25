-- The end of a connection's refresh token (track TPO1, docs/design/part-58.md section 4): after it
-- the person has to sign in again. Null where the vendor gives none. The expiry of the access token
-- stays `expires_at`. No default, so the rows that exist are not rewritten. Safe to run again.
alter table tenant.integration_oauth add column if not exists refresh_ends_at timestamptz;
