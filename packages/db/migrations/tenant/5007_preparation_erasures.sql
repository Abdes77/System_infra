-- What was erased for good (docs/design/part-50.md section 4, track TPREP1), so that a tenant restore
-- does not bring it back: kept by a restore, which erases again what is named here. `key` is the id of
-- a checklist, a card (`run`), a place or a partner, or for `address` a keyed hash of an e-mail
-- address with the name of its key in front, never the address. `at` is part of the key: an address
-- that was erased, entered again and erased again has both times. The app roles add and read rows;
-- they change and delete none, and the table goes with the company only.
create table tenant.preparation_erasures (
  tenant_id uuid not null,
  kind text not null,
  key text not null,
  at timestamptz not null default now(),
  by uuid,
  primary key (tenant_id, kind, key, at),
  constraint preparation_erasures_kind_check
    check (kind in ('checklist', 'run', 'place', 'partner', 'address')),
  constraint preparation_erasures_key_len check (char_length(key) between 1 and 200)
);
select tenant_fn.protect('tenant.preparation_erasures');
revoke update, delete on tenant.preparation_erasures from erp_client, erp_admin;
