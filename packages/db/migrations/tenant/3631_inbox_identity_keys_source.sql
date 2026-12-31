-- Where an identity key comes from (track TINB4, QINB.63, QINB.65): `channel`, the channel itself
-- gave it (every key written before this migration), or `conversation`, a fact found in what the
-- customer wrote. A `conversation` key only suggests a merge; it never attaches an identity to a
-- lead by itself.
alter table tenant.inbox_identity_keys
  add column source text not null default 'channel',
  add constraint inbox_identity_keys_source_check check (source in ('channel', 'conversation'));
