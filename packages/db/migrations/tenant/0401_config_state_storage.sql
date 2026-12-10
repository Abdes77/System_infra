-- How a tenant's versions are stored: 1 whole documents, 2 one row per object and version.
alter table tenant.config_state add column storage smallint not null default 1;
alter table tenant.config_state add constraint config_state_storage_check check (storage in (1, 2));
