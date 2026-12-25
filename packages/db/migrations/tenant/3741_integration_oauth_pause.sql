-- A refresh the vendor refused through a fault of ours (the platform's client secret, say): when the
-- connection is asked for again, and how many times in a row it was refused. Such a refusal is no
-- mark (`refresh_failed_at`): the refresh token lives, nobody has to sign in again.
alter table tenant.integration_oauth
  add column refresh_retry_at timestamptz,
  add column refresh_tries int not null default 0,
  add constraint integration_oauth_tries_min check (refresh_tries >= 0);
