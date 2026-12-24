-- Invoicing settings of a legal entity (part 15, design 3.3, Q15.62): payment terms, the accounts an
-- invoice is paid to, the payment reference, the Peppol id, the pages of the printed invoice and of
-- its email, the email sender and the footer. One row per legal entity, written on the first save;
-- an entity without a row has the defaults below. Ids of entities, pages and senders are checked in
-- code, not tied to other tables. The form of each account and of the footer texts is checked by the
-- procedures; the checks here are the backstop. Existing tenants get an empty table; nothing is
-- converted. The default grants of 0001 apply (both roles, all verbs).
create table tenant.invoicing_settings (
  tenant_id uuid not null,
  legal_entity_id uuid not null,
  payment_terms_days smallint not null default 30,
  accounts jsonb not null default '[]',
  ocr boolean not null default false,
  peppol_id text not null default '',
  print_page_id uuid,
  email_page_id uuid,
  sender_id text not null default '',
  footer jsonb not null default '{}',
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (tenant_id, legal_entity_id),
  constraint invoicing_settings_terms_check check (payment_terms_days between 0 and 365),
  -- `case`, not `and`: the length of a value that is no array is an error, not false.
  constraint invoicing_settings_accounts_check check (
    case when jsonb_typeof(accounts) = 'array' then jsonb_array_length(accounts) <= 3 else false end
  ),
  constraint invoicing_settings_peppol_length check (char_length(peppol_id) <= 64),
  constraint invoicing_settings_sender_length check (char_length(sender_id) <= 200),
  constraint invoicing_settings_footer_check check (jsonb_typeof(footer) = 'object'),
  constraint invoicing_settings_version_check check (version >= 1)
);
select tenant_fn.protect('tenant.invoicing_settings');

comment on table tenant.invoicing_settings is
  'Invoicing settings, one row per tenant and legal entity; no row means the defaults.';
comment on column tenant.invoicing_settings.tenant_id is 'The tenant the row belongs to.';
comment on column tenant.invoicing_settings.legal_entity_id is
  'The legal entity (tenant.legal_entities) the settings are of; checked in code.';
comment on column tenant.invoicing_settings.payment_terms_days is
  'Days from the invoice date to the due date, 0 to 365.';
comment on column tenant.invoicing_settings.accounts is
  'At most 3 accounts an invoice is paid to: { kind: iban | bankgiro | plusgiro, account, bic? }.';
comment on column tenant.invoicing_settings.ocr is
  'Whether an invoice carries an OCR payment reference.';
comment on column tenant.invoicing_settings.peppol_id is
  'The Peppol participant id of the entity; empty when it has none.';
comment on column tenant.invoicing_settings.print_page_id is
  'The page an invoice is printed with; null for the built-in one.';
comment on column tenant.invoicing_settings.email_page_id is
  'The page the email of an invoice is made from; null for the built-in one.';
comment on column tenant.invoicing_settings.sender_id is
  'The email sender invoices are sent from; empty for the default sender.';
comment on column tenant.invoicing_settings.footer is
  'Footer texts of the invoice, an object.';
comment on column tenant.invoicing_settings.version is
  'Goes up with every write; a write names the version it read.';
comment on column tenant.invoicing_settings.updated_at is 'The time of the last write.';
comment on column tenant.invoicing_settings.updated_by is
  'The user of the last write; null for the system.';
