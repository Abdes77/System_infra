-- Unified inbox (track TINB2, step TINB2S16; autobuild/SPEC.md QINB.36, email part): a mailbox
-- address is held only after the platform proved the tenant reads its mail. An email channel is
-- written `unverified` with no route; a verification message goes to the claimed address with a
-- random token in its subject, of which only the SHA-256 is kept here (`verify_hash`), valid until
-- `verify_expires_at`. The channel's own poll finds the message and only then claims the route and
-- sets the channel `active`. The status check is replaced in this file's one transaction; every
-- old row stays valid. The new columns are nullable.
alter table tenant.inbox_channels drop constraint inbox_channels_status_check;
alter table tenant.inbox_channels add constraint inbox_channels_status_check
  check (status in ('active', 'paused', 'error', 'disabled', 'unverified'));
alter table tenant.inbox_channels add column verify_hash text;
alter table tenant.inbox_channels add column verify_sent_at timestamptz;
alter table tenant.inbox_channels add column verify_expires_at timestamptz;
