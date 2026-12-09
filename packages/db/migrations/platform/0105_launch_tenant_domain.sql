-- Reserved subdomains (docs/design/part-01.md 2.8 and 3.1, item 1.11, decision 015). The five
-- names of R31 become a list of several hundred plus a look-alike rule, enforced at signup, at
-- provisioning and (in TypeScript, `isReservedSubdomain`) when a hostname is resolved. The list
-- and the rule are held twice, identically: here and in packages/db/src/reserved-subdomains.ts;
-- packages/db/test/reserved-subdomains.test.ts compares them. The check constraint
-- `tenants_subdomain_check` of 0002, with its five names, stays. Workspaces under their own
-- domain (`TENANT_DOMAIN`) are a later step.

-- Every name is a valid subdomain (`^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$`). No app role writes
-- the list: erp_client has no privilege on it, erp_admin may read it.
create table platform.reserved_subdomains (
  name text primary key,
  reason text not null,
  constraint reserved_subdomains_name_check check (name ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$')
);
revoke insert, update, delete on platform.reserved_subdomains from erp_admin;

insert into platform.reserved_subdomains (name, reason) values
  -- The platform's own addresses and the services it runs or may run.
  ('admin', 'platform'), ('app', 'platform'), ('api', 'platform'), ('www', 'platform'),
  ('staging', 'platform'), ('auth', 'platform'), ('login', 'platform'), ('logout', 'platform'),
  ('signin', 'platform'), ('signout', 'platform'), ('signup', 'platform'), ('sign-in', 'platform'),
  ('sign-up', 'platform'), ('register', 'platform'), ('sso', 'platform'), ('oauth', 'platform'),
  ('saml', 'platform'), ('oidc', 'platform'), ('account', 'platform'), ('accounts', 'platform'),
  ('billing', 'platform'), ('payment', 'platform'), ('payments', 'platform'), ('pay', 'platform'),
  ('checkout', 'platform'), ('invoice', 'platform'), ('invoices', 'platform'),
  ('subscription', 'platform'), ('subscriptions', 'platform'), ('support', 'platform'),
  ('help', 'platform'), ('helpdesk', 'platform'), ('docs', 'platform'),
  ('documentation', 'platform'), ('files', 'platform'), ('file', 'platform'),
  ('download', 'platform'), ('downloads', 'platform'), ('upload', 'platform'),
  ('uploads', 'platform'), ('cdn', 'platform'), ('static', 'platform'), ('assets', 'platform'),
  ('media', 'platform'), ('images', 'platform'), ('img', 'platform'), ('security', 'platform'),
  ('secure', 'platform'), ('staff', 'platform'), ('internal', 'platform'), ('status', 'platform'),
  ('customers', 'platform'), ('customer', 'platform'), ('console', 'platform'),
  ('dashboard', 'platform'), ('portal', 'platform'), ('home', 'platform'), ('blog', 'platform'),
  ('news', 'platform'), ('press', 'platform'), ('careers', 'platform'), ('jobs', 'platform'),
  ('legal', 'platform'), ('privacy', 'platform'), ('terms', 'platform'), ('policy', 'platform'),
  ('trust', 'platform'), ('compliance', 'platform'), ('gdpr', 'platform'), ('cookies', 'platform'),
  ('sales', 'platform'), ('marketing', 'platform'), ('partners', 'platform'),
  ('partner', 'platform'), ('affiliates', 'platform'), ('developer', 'platform'),
  ('developers', 'platform'), ('dev', 'platform'), ('test', 'platform'), ('testing', 'platform'),
  ('sandbox', 'platform'), ('demo', 'platform'), ('preview', 'platform'), ('beta', 'platform'),
  ('alpha', 'platform'), ('canary', 'platform'), ('prod', 'platform'), ('production', 'platform'),
  ('stage', 'platform'), ('uat', 'platform'), ('local', 'platform'), ('localhost', 'platform'),
  ('intranet', 'platform'), ('extranet', 'platform'), ('ops', 'platform'), ('devops', 'platform'),
  ('infra', 'platform'), ('monitor', 'platform'), ('monitoring', 'platform'),
  ('metrics', 'platform'), ('health', 'platform'), ('healthcheck', 'platform'),
  ('uptime', 'platform'), ('logs', 'platform'), ('analytics', 'platform'), ('stats', 'platform'),
  ('telemetry', 'platform'), ('tracking', 'platform'), ('events', 'platform'),
  ('webhook', 'platform'), ('webhooks', 'platform'), ('hooks', 'platform'),
  ('callback', 'platform'), ('redirect', 'platform'), ('link', 'platform'), ('links', 'platform'),
  ('url', 'platform'), ('share', 'platform'), ('public', 'platform'), ('private', 'platform'),
  ('system', 'platform'), ('root', 'platform'), ('platform', 'platform'), ('service', 'platform'),
  ('services', 'platform'), ('cloud', 'platform'), ('edge', 'platform'), ('origin', 'platform'),
  ('proxy', 'platform'), ('gateway', 'platform'), ('backend', 'platform'),
  ('frontend', 'platform'), ('web', 'platform'), ('website', 'platform'), ('site', 'platform'),
  ('mobile', 'platform'), ('ios', 'platform'), ('android', 'platform'), ('desktop', 'platform'),
  ('client', 'platform'), ('clients', 'platform'), ('tenant', 'platform'), ('tenants', 'platform'),
  ('workspace', 'platform'), ('workspaces', 'platform'), ('org', 'platform'),
  ('organization', 'platform'), ('organizations', 'platform'), ('team', 'platform'),
  ('teams', 'platform'), ('user', 'platform'), ('users', 'platform'), ('member', 'platform'),
  ('members', 'platform'), ('profile', 'platform'), ('settings', 'platform'),
  ('config', 'platform'), ('setup', 'platform'), ('onboarding', 'platform'),
  ('welcome', 'platform'), ('invite', 'platform'), ('invitation', 'platform'),
  ('invitations', 'platform'), ('verify', 'platform'), ('verification', 'platform'),
  ('confirm', 'platform'), ('reset', 'platform'), ('password', 'platform'),
  ('recover', 'platform'), ('recovery', 'platform'), ('2fa', 'platform'), ('mfa', 'platform'),
  ('otp', 'platform'), ('token', 'platform'), ('tokens', 'platform'), ('session', 'platform'),
  ('sessions', 'platform'), ('identity', 'platform'), ('idp', 'platform'),
  ('directory', 'platform'), ('ldap', 'platform'), ('vpn', 'platform'), ('remote', 'platform'),
  ('ssh', 'platform'), ('sftp', 'platform'), ('ftp', 'platform'), ('git', 'platform'),
  ('build', 'platform'), ('deploy', 'platform'), ('release', 'platform'), ('releases', 'platform'),
  ('update', 'platform'), ('updates', 'platform'), ('upgrade', 'platform'), ('store', 'platform'),
  ('shop', 'platform'), ('marketplace', 'platform'), ('apps', 'platform'), ('plugins', 'platform'),
  ('extensions', 'platform'), ('integrations', 'platform'), ('connect', 'platform'),
  ('sync', 'platform'), ('import', 'platform'), ('export', 'platform'), ('backup', 'platform'),
  ('backups', 'platform'), ('archive', 'platform'), ('data', 'platform'), ('database', 'platform'),
  ('sql', 'platform'), ('postgres', 'platform'), ('redis', 'platform'), ('cache', 'platform'),
  ('queue', 'platform'), ('worker', 'platform'), ('workers', 'platform'), ('cron', 'platform'),
  ('tasks', 'platform'), ('search', 'platform'), ('graphql', 'platform'), ('rpc', 'platform'),
  ('wss', 'platform'), ('socket', 'platform'), ('realtime', 'platform'), ('live', 'platform'),
  ('stream', 'platform'), ('chat', 'platform'), ('forum', 'platform'), ('community', 'platform'),
  ('feedback', 'platform'), ('roadmap', 'platform'), ('changelog', 'platform'),
  ('wiki', 'platform'), ('faq', 'platform'), ('learn', 'platform'), ('academy', 'platform'),
  ('training', 'platform'), ('guides', 'platform'), ('manual', 'platform'),
  ('sitemap', 'platform'), ('robots', 'platform'), ('favicon', 'platform'),
  ('manifest', 'platform'), ('well-known', 'platform'), ('wellknown', 'platform'),
  ('erp', 'platform'), ('crm', 'platform'), ('handoff', 'platform'),
  -- A common service or mail host name.
  ('mail', 'service'), ('email', 'service'), ('smtp', 'service'), ('imap', 'service'),
  ('pop', 'service'), ('pop3', 'service'), ('mx1', 'service'), ('mx2', 'service'),
  ('ns1', 'service'), ('ns2', 'service'), ('ns3', 'service'), ('ns4', 'service'),
  ('dns', 'service'), ('dns1', 'service'), ('dns2', 'service'), ('ntp', 'service'),
  ('webmail', 'service'), ('autodiscover', 'service'), ('autoconfig', 'service'),
  ('exchange', 'service'), ('owa', 'service'), ('calendar', 'service'), ('contacts', 'service'),
  ('caldav', 'service'), ('carddav', 'service'), ('webdav', 'service'), ('mta-sts', 'service'),
  ('mtasts', 'service'), ('dkim', 'service'), ('dmarc', 'service'), ('bimi', 'service'),
  ('imaps', 'service'), ('smtps', 'service'), ('relay', 'service'), ('mailer', 'service'),
  ('newsletter', 'service'), ('lists', 'service'), ('listserv', 'service'), ('mailman', 'service'),
  -- A role mailbox name (RFC 2142 and common practice).
  ('postmaster', 'mail'), ('hostmaster', 'mail'), ('webmaster', 'mail'), ('abuse', 'mail'),
  ('noc', 'mail'), ('soc', 'mail'), ('noreply', 'mail'), ('no-reply', 'mail'),
  ('donotreply', 'mail'), ('do-not-reply', 'mail'), ('mailer-daemon', 'mail'),
  ('mailerdaemon', 'mail'), ('bounce', 'mail'), ('bounces', 'mail'), ('info', 'mail'),
  ('office', 'mail'), ('hello', 'mail'), ('usenet', 'mail'), ('uucp', 'mail'),
  ('notifications', 'mail'), ('notification', 'mail'), ('notify', 'mail'), ('alerts', 'mail'),
  ('alert', 'mail'), ('reply', 'mail'), ('inbox', 'mail'), ('spam', 'mail'), ('phishing', 'mail'),
  ('unsubscribe', 'mail'),
  -- A role or system name that reads as official.
  ('administrator', 'role'), ('administrators', 'role'), ('admins', 'role'), ('superuser', 'role'),
  ('superadmin', 'role'), ('sysadmin', 'role'), ('webadmin', 'role'), ('moderator', 'role'),
  ('owner', 'role'), ('owners', 'role'), ('operator', 'role'), ('manager', 'role'),
  ('employee', 'role'), ('employees', 'role'), ('payroll', 'role'), ('finance', 'role'),
  ('accounting', 'role'), ('auditor', 'role'), ('audit', 'role'), ('ceo', 'role'), ('cfo', 'role'),
  ('cto', 'role'), ('ciso', 'role'), ('official', 'role'), ('verified', 'role'),
  ('everyone', 'role'), ('nobody', 'role'), ('guest', 'role'), ('anonymous', 'role'),
  ('default', 'role'), ('null', 'role'), ('undefined', 'role'), ('unknown', 'role'),
  ('none', 'role'), ('example', 'role'), ('invalid', 'role'),
  -- A look-alike with 1 for i that the digit folding alone does not catch.
  ('admln', 'look-alike'), ('logln', 'look-alike'), ('signln', 'look-alike'),
  ('slgnin', 'look-alike'), ('slgnln', 'look-alike'),
  -- A well-known brand, the platform's own first.
  ('vanyre', 'brand'), ('vanyretech', 'brand'), ('vanyretechnologies', 'brand'),
  ('vanyreapp', 'brand'), ('vanyre-app', 'brand'), ('google', 'brand'), ('gmail', 'brand'),
  ('youtube', 'brand'), ('microsoft', 'brand'), ('office365', 'brand'), ('outlook', 'brand'),
  ('hotmail', 'brand'), ('azure', 'brand'), ('windows', 'brand'), ('apple', 'brand'),
  ('icloud', 'brand'), ('amazon', 'brand'), ('aws', 'brand'), ('facebook', 'brand'),
  ('instagram', 'brand'), ('whatsapp', 'brand'), ('twitter', 'brand'), ('linkedin', 'brand'),
  ('github', 'brand'), ('gitlab', 'brand'), ('bitbucket', 'brand'), ('atlassian', 'brand'),
  ('jira', 'brand'), ('slack', 'brand'), ('dropbox', 'brand'), ('paypal', 'brand'),
  ('stripe', 'brand'), ('visa', 'brand'), ('mastercard', 'brand'), ('amex', 'brand'),
  ('klarna', 'brand'), ('adyen', 'brand'), ('shopify', 'brand'), ('salesforce', 'brand'),
  ('hubspot', 'brand'), ('oracle', 'brand'), ('ibm', 'brand'), ('cloudflare', 'brand'),
  ('vercel', 'brand'), ('netlify', 'brand'), ('heroku', 'brand'), ('digitalocean', 'brand'),
  ('okta', 'brand'), ('auth0', 'brand'), ('docusign', 'brand'), ('adobe', 'brand'),
  ('netflix', 'brand'), ('spotify', 'brand'), ('airbnb', 'brand'), ('yahoo', 'brand'),
  ('bing', 'brand'), ('openai', 'brand'), ('anthropic', 'brand'), ('claude', 'brand'),
  ('chatgpt', 'brand'), ('telegram', 'brand'), ('discord', 'brand'), ('tiktok', 'brand'),
  ('snapchat', 'brand'), ('pinterest', 'brand'), ('reddit', 'brand'), ('wordpress', 'brand'),
  ('mailchimp', 'brand'), ('sendgrid', 'brand'), ('twilio', 'brand'), ('xero', 'brand'),
  ('quickbooks', 'brand'), ('intuit', 'brand'), ('zendesk', 'brand'), ('revolut', 'brand'),
  ('coinbase', 'brand'), ('binance', 'brand'), ('dhl', 'brand'), ('fedex', 'brand'),
  ('ups', 'brand'), ('usps', 'brand');

-- True when the name may not be a workspace subdomain: it is in the table; or, after folding
-- `0`→`o`, `1`→`l`, `3`→`e`, `4`→`a`, `5`→`s`, `7`→`t` and dropping hyphens, it equals a name of
-- the table; or a hyphen-separated part, as written or folded, is one of the reserved parts.
-- ASCII letters count without their case (`translate`, not the collation's `lower`, so that the
-- TypeScript rule is the same). Null is not reserved (the callers refuse it as invalid first).
-- Not SECURITY DEFINER: only the functions below, owned by erp_migrator, call it. plpgsql, so
-- that the plan of its query is cached for the session (the guard below calls it once a tenant).
create function platform.subdomain_reserved(p_name text)
returns boolean
language plpgsql
stable
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_lowered text := translate(p_name, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz');
  v_folded text := translate(v_lowered, '013457', 'oleast');
  v_parts constant text[] := array['admin', 'login', 'signin', 'sso', 'auth', 'secure',
    'security', 'support', 'billing', 'account', 'staff', 'internal', 'status', 'api', 'app',
    'www', 'mail'];
begin
  if p_name is null then
    return false;
  end if;
  return exists (select 1 from platform.reserved_subdomains r
                  where r.name in (v_lowered, replace(v_folded, '-', '')))
      or string_to_array(v_lowered, '-') && v_parts
      or string_to_array(v_folded, '-') && v_parts;
end
$fn$;
revoke all on function platform.subdomain_reserved(text) from public;

-- The two functions of 0003 that held the five names, replaced with the same signature, body,
-- owner, search_path and grants; the only change in each body is the reserved line, which now
-- calls platform.subdomain_reserved. `signup_insert` serves signup_create and
-- signup_create_staff.
create or replace function platform.signup_insert(
  p_id uuid, p_email text, p_user_id uuid, p_company_name text, p_subdomain text,
  p_plan_key text, p_seats int, p_status text
) returns setof platform.signups
language plpgsql
set search_path = pg_catalog, platform
as $fn$
declare
  v_row platform.signups;
begin
  -- The same id again: the existing row, unchanged.
  if exists (select 1 from platform.signups s where s.id = p_id) then
    return query select * from platform.signups s where s.id = p_id;
    return;
  end if;
  if p_subdomain is null or p_subdomain !~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$' then
    raise exception 'INVALID_SUBDOMAIN';
  end if;
  if platform.subdomain_reserved(p_subdomain) then
    raise exception 'RESERVED_SUBDOMAIN';
  end if;
  if exists (select 1 from platform.tenants t where t.subdomain = p_subdomain)
     or exists (select 1 from platform.signups s
                 where s.subdomain = p_subdomain and s.status in ('paid', 'provisioned')) then
    raise exception 'SUBDOMAIN_TAKEN';
  end if;
  if p_plan_key is null or not exists (select 1 from platform.plans p where p.key = p_plan_key) then
    raise exception 'UNKNOWN_PLAN';
  end if;
  if p_seats is null or p_seats < 1 then
    raise exception 'INVALID_SEATS';
  end if;
  insert into platform.signups
    (id, email, user_id, company_name, subdomain, plan_key, seats, status, created_at)
  values
    (p_id, p_email, p_user_id, p_company_name, p_subdomain, p_plan_key, p_seats, p_status, now())
  returning * into v_row;
  return next v_row;
end
$fn$;

create or replace function platform_api.provision_tenant(
  p_signup_id uuid, p_tenant_id uuid, p_owner_user_id uuid, p_hostname text
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog, platform
as $fn$
declare
  v_signup platform.signups;
  v_region text;
  v_constraint text;
begin
  select * into v_signup from platform.signups s where s.id = p_signup_id for update;
  if not found then
    raise exception 'SIGNUP_NOT_FOUND';
  end if;
  if v_signup.status = 'provisioned' then
    return v_signup.tenant_id;
  end if;
  if v_signup.status <> 'paid' then
    raise exception 'SIGNUP_NOT_PAID';
  end if;
  if platform.subdomain_reserved(v_signup.subdomain) then
    raise exception 'RESERVED_SUBDOMAIN';
  end if;
  if exists (select 1 from platform.tenants t where t.subdomain = v_signup.subdomain) then
    raise exception 'SUBDOMAIN_TAKEN';
  end if;
  if p_hostname is null or p_hostname <> lower(p_hostname)
     or left(p_hostname, length(v_signup.subdomain) + 1) <> v_signup.subdomain || '.' then
    raise exception 'INVALID_HOSTNAME';
  end if;

  select d.region into v_region from platform.databases d where d.id = 'main';
  begin
    insert into platform.tenants
      (id, name, subdomain, status, region, database_id, plan_key, created_at)
    values
      (p_tenant_id, v_signup.company_name, v_signup.subdomain, 'active', v_region, 'main',
       v_signup.plan_key, now());
    insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
    values (p_hostname, p_tenant_id, 'subdomain', 'active', now());
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'tenants_pkey' then
      raise;
    end if;
    raise exception 'SUBDOMAIN_TAKEN';
  end;
  insert into platform.tenant_billing (tenant_id, billing_user_id, updated_at)
  values (p_tenant_id, p_owner_user_id, now());
  update platform.signups s set status = 'provisioned', tenant_id = p_tenant_id
   where s.id = p_signup_id;
  update platform.funnel_events f set tenant_id = p_tenant_id
   where f.signup_id = p_signup_id and f.tenant_id is null;
  return p_tenant_id;
end
$fn$;

-- The guard: no existing workspace may hold a name the new rule reserves. A tenant left with
-- such a name must be renamed by hand before this migration can run.
do $guard$
declare
  v_subdomain text;
begin
  select t.subdomain into v_subdomain
    from platform.tenants t
   where platform.subdomain_reserved(t.subdomain)
   order by t.subdomain
   limit 1;
  if found then
    raise exception 'RESERVED_SUBDOMAIN_IN_USE: the tenant subdomain % is reserved', v_subdomain;
  end if;
end
$guard$;
