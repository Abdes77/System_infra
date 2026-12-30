-- Since when in a row the vendor of a connection could not be reached at a refresh (repairs 26 of chain
-- F): apart from the refusals (`refresh_refused_since`), for a vendor that is away says nothing of
-- them. Staff are warned after hours, the connection's page says so after a day.
alter table tenant.integration_oauth add column refresh_away_since timestamptz;
