-- An entity's row may hold no account (part 15, design R5): the form a tenant restore leaves of a
-- row made after the restore point, so that its version goes on (`EMPTY_FORMS` of the restore).
-- Every reader takes it as no account. The check of the form still holds for an account.
alter table tenant.tax_provider_accounts alter column account_ref drop not null;
