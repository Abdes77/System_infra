-- The refusals in a row of a connection's refresh (review R7 of chain F): since when, and the last
-- code of the vendor. A refusal nobody listed used to leave no trace and had no end; after a day of
-- them the connection is marked and its administrators are told.
alter table tenant.integration_oauth
  add column refresh_refused_since timestamptz,
  add column refresh_refused_code text,
  add constraint integration_oauth_refused_code_pattern
    check (refresh_refused_code is null or refresh_refused_code ~ '^[a-z0-9_]{1,60}$');
