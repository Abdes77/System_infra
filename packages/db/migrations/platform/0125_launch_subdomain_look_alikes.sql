-- Reserved subdomains, correction of the look-alike rule of 0105 (the independent review of
-- T01AS06, autobuild/reports/T01AS06.fable.md; item 1.11, decision 015). The names of the table
-- of 0105 are unchanged; the table gets each name's folded forms as generated columns,
-- `platform.subdomain_reserved` is replaced, and the same rule is `isReservedSubdomain` in
-- packages/db/src/reserved-subdomains.ts (packages/db/test/reserved-subdomains.test.ts compares
-- them).
--
-- Before. 0105 folded the digits of the name it was given and compared the result with the list
-- as it is written. Two kinds of look-alike passed:
--   1. A listed name that itself holds one of the folded digits (`office365`, `auth0`, `ns1`,
--      `ns3`, `ns4`, `mx1`, `dns1`, `pop3`) could never equal a folded name, so `office-365`,
--      `0ffice365`, `4uth0`, `ns-1`, `mx-1`, `pop-3` were free, while `ns-2`, `mx-2` and `2-fa`
--      (digits that do not fold) were reserved.
--   2. `1` was read as `l` only. Five whole names with `1` for `i` are rows of the list
--      (`admln`, `logln`, ...), so `adm1n` was reserved, but `acme-adm1n`, `adm1n-portal`,
--      `ma1l`, `b1lling`, `secur1ty`, `m1crosoft`, `str1pe` and `g1thub` were free.
--
-- Now. Both sides are folded: the name and the list (`0`→`o`, `1`→`l`, `3`→`e`, `4`→`a`, `5`→`s`,
-- `7`→`t`, hyphens dropped), so a listed name with a digit has its look-alikes too. And a name
-- that holds the digit `1` is compared once more with `i` and `l` counted as one letter, on both
-- sides, since `1` stands for either (`m1crosoft`, `10g1n`, `ma1l`). The look-alike comparison
-- is made only for a name that holds a folded digit or a hyphen: a name of letters alone is
-- reserved only when it is listed, so `pope` (what `pop3` folds to) and `mall` stay free. A
-- hyphen-separated part is reserved as written, folded, and, when the name holds a `1`, with `i`
-- and `l` as one letter (`acme-adm1n`, `acme-ap1`); `acme-4pl` and `acme-mall` stay free. Every
-- name 0105 reserved is still reserved.
--
-- As in 0105: ASCII letters count without their case (`translate`, not the collation's `lower`),
-- null is not reserved, the function is not SECURITY DEFINER and no app role may execute it; only
-- `platform.signup_insert` and `platform_api.provision_tenant`, owned by erp_migrator, call it.
-- Its search_path ends in pg_temp and its types are written with their schema, since it runs
-- inside SECURITY DEFINER functions.

-- Each listed name folded, and folded with `i` as `l`; hyphens dropped. Generated, so they cannot
-- differ from the name; stored, so that the rule compares two columns of a row instead of folding
-- 439 names on every call (the guard below calls the rule once a tenant).
alter table platform.reserved_subdomains
  add column folded text
    generated always as (replace(translate(name, '013457', 'oleast'), '-', '')) stored,
  add column skeleton text
    generated always as (replace(translate(name, '013457i', 'oleastl'), '-', '')) stored;

create or replace function platform.subdomain_reserved(p_name pg_catalog.text)
returns pg_catalog.bool
language plpgsql
stable
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_lowered pg_catalog.text :=
    translate(p_name, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz');
  -- The digits read as letters, hyphens kept (for the parts) and dropped (for the list).
  v_folded pg_catalog.text := translate(v_lowered, '013457', 'oleast');
  v_key pg_catalog.text := replace(v_folded, '-', '');
  -- `1` stands for `l` or `i`: only a name that holds a `1` is compared with the two as one.
  v_has_one pg_catalog.bool := position('1' in v_lowered) > 0;
  v_skeleton pg_catalog.text := translate(v_folded, 'i', 'l');
  v_parts constant pg_catalog.text[] := array['admin', 'login', 'signin', 'sso', 'auth', 'secure',
    'security', 'support', 'billing', 'account', 'staff', 'internal', 'status', 'api', 'app',
    'www', 'mail'];
begin
  if p_name is null then
    return false;
  end if;
  if exists (select 1 from platform.reserved_subdomains r where r.name = v_lowered)
     or string_to_array(v_lowered, '-') && v_parts
     or string_to_array(v_folded, '-') && v_parts then
    return true;
  end if;
  if v_key <> v_lowered
     and exists (select 1 from platform.reserved_subdomains r
                  where r.folded = v_key
                     or (v_has_one and r.skeleton = replace(v_skeleton, '-', ''))) then
    return true;
  end if;
  return v_has_one
     and string_to_array(v_skeleton, '-')
         && (select array_agg(translate(p.part, 'i', 'l')) from unnest(v_parts) p(part));
end
$fn$;
revoke all on function platform.subdomain_reserved(pg_catalog.text) from public;

-- The guard of 0105 again, for the names the completed rule adds: no existing workspace may hold
-- a name the rule reserves. A tenant left with such a name must be renamed by hand before this
-- migration can run.
do $guard$
declare
  v_subdomain pg_catalog.text;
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
