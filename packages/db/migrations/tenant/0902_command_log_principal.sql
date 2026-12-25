-- A commandId belongs to one caller, and every API key is its own caller, though all keys have a
-- null user and staff id (docs/contracts/records.md §6.14). `actor_principal` names that caller:
-- `apikey:<key id>` for a write of an API key, else null. Rows from before this file stay null.
alter table tenant.command_log add column actor_principal text;
comment on column tenant.command_log.actor_principal is
  'apikey:<key id> for a command of an API key, else null';
