-- The administrator's statement about the application of an OpenID Connect connection: only people of
-- the company can sign in through it (`signin.ssoSave`, `oidc.companyOnly`). Off for every stored
-- connection: nobody has said it yet. It counts in place of the provider's `email_verified` where the
-- issuer is not known to be shared (`packages/server/src/sso/issuer.ts`).
alter table tenant.sso_connections add column oidc_company_only boolean not null default false;
