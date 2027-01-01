-- An offer has versions (track TOF1, step TOF1S06a, docs/design/part-42.md 3.4 and 4.5, requirement
-- Q42.113). Additive; it uses no table or function of 59xx and replaces none of them, so it runs before
-- them on a new database and after them on one that exists.
--
-- A row of `platform.trial_offers` is one VERSION of an offer; the versions of one offer share `family`,
-- at first the row's own id, so every offer of before is a family with one version.
--   days          null: no end, only without a card
--   record_types  the keys of the record types the company may add to and change; null: all
--   offered       the version a new visitor gets, at most one in a family. An older one stays `active`
--                 with `offered` false: a signup that was shown it finishes on it
--   next_family   the offer a company may go on with after this one; null: none
--   per_person    of an offer without an end: how many open workspaces one address may have on it
--   title, description   language maps
--   status `draft`       made, and given to nobody
-- `trial_uses.no_end`: the use of an offer without an end; the two rules against repetition count apart.
-- `tenant_billing.offer_taken_at`: when the company went on with another offer.
--
-- EQUAL OVER A FAMILY, by the two triggers below and not by their callers: `uses`, `max_uses`,
-- `valid_until` and the status `ended`. `provision_tenant` (3111), `plan_by_offer` and
-- `signup_plan_by_offer` (5986) know one row only, so each row says what is true of the offer. A new
-- version starts with the numbers of its family, whatever the insert says, and is `ended` in a family
-- that has ended. Whoever ends one version ends all, a draft too; whoever opens an ended one again opens
-- all. `family` is never changed on a row.
--
-- THE ORDER OF LOCKS. A transaction takes only what it needs of this list, from the top down, and never
-- something above what it holds.
--    1. the row of `platform.signups`, `for update`
--    2. `platform.hostname:<hostname>` (2002, 3111)
--    3. `auth.seats:<tenant>` (packages/server/src/auth/seats.ts)
--    4. `auth.subscription:attach:<tenant>` (0645, 5980, 5981)
--    5. the row of `platform.tenants`, `for no key update`; staff: `lockTenant`
--    6. the rows of `auth.subscription` (only payments lock them)
--    7. the row of `platform.tenant_billing`, then that of `platform.tenant_overrides`, `for update`
--    8. the row of `platform.plans`: `for share` by staff's procedures, `for key share` by who gives a
--       company the plan
--    9. `trial_offer_plan:<plan>`, then `trial_offer_code:<code>`
--   10. THE FAMILY (`platform.trial_offer_family_lock`), one family in a transaction
--   11. the rows of `platform.trial_offers` of that family, in the order of their ids, `for no key
--       update`: a foreign key that names an offer does not wait for that (see `billing_clock_save` below)
--   12. `platform.trial_uses:email:<hash>`, then `platform.trial_uses:ip:<hash>`; then the counts and
--       the row of `trial_uses`
--   13. last, `tenants.plan_key` and `tenant_billing.trial_ends_at` are written: their triggers take the
--       one lock of the token meter (0670), after which nothing is waited for
-- Who takes what: `signup_mark_trial` 1, 10, 11, 12. Provisioning 1, 2, 10 by `offer_family_lock`, then
-- `provision_tenant` itself. `tenant_take_offer` 4, 5, 7, 8, 10 to 13, and a caller that counts people 3
-- before it. Staff's changes of an offer 8 to 11. The start values 9. A payment 4 to 8, 13.
-- Out of this order, and harmless as long as the reason holds:
--   - `provision_tenant`, which is not replaced: the foreign key of the new company takes 8 after 10.
--     Nobody who holds a plan `for update` waits for anything but the meter.
--   - the same: the meter may be taken (13) before the use is written (11). Those rows are free by then,
--     since whoever writes them holds 10.
--   - a payment takes 8 before 6 and 7: the same reason as the first.
--   - the deletion of a company takes its signup rows after 5. They are `provisioned`, and whoever finds
--     a signup so waits for nothing more.
--   - `billing_clock_save` (5981) writes the row of `tenant_billing` twice. The second write makes the
--     foreign key look at the company's offer (11, `for key share`) while the meter is held (13). So
--     whoever may wait for the meter, or for somebody who does, holds no offer's row `for update`.
--     `provision_tenant` does, for an offer with a card (since 0642). Where a plan bills tokens beyond
--     its allowance the two can wait for each other; PostgreSQL then ends one of them, which writes
--     nothing and is asked for again (`signup.status`, the payment event). Neither is replaced here.
--   - a change of an offer with ONE version holds its row (11) and takes no family lock: the trigger
--     asks for it only when there is another version. So staff's procedures of before S06b, which lock
--     the row first, wait for nobody who waits for them. What makes that safe is the row itself: a new
--     version locks the rows of its family before it reads their numbers.
--
-- Every function: `pg_temp` last in its search_path, every table and type named with its schema, no
-- dynamic SQL, executable by name only. Those of `platform_api` are security definer, those of `platform`
-- run with the rights of their caller. The unique indexes that go with this are in the files
-- `4201_offers_*.sql`, built beside the traffic; the last of them takes the old ones away.

alter table platform.trial_offers
  add column record_types text[],
  -- The nil id stands for "none was named": the trigger puts the row's own id there.
  add column family uuid not null default '00000000-0000-0000-0000-000000000000',
  add column offered boolean not null default true,
  add column next_family uuid,
  add column per_person smallint not null default 1,
  add column title jsonb,
  add column description jsonb,
  alter column days drop not null,
  drop constraint trial_offers_days_check,
  drop constraint trial_offers_status_check;

update platform.trial_offers set family = id;

alter table platform.trial_offers
  add constraint trial_offers_days_check
    check (case when days is null then not card_required else days between 1 and 90 end),
  add constraint trial_offers_status_check check (status in ('draft', 'active', 'ended')),
  add constraint trial_offers_family_check check (family <> '00000000-0000-0000-0000-000000000000'),
  add constraint trial_offers_record_types_check
    check (record_types is null
           or (cardinality(record_types) > 0 and array_position(record_types, null) is null)),
  add constraint trial_offers_per_person_check check (per_person >= 1),
  add constraint trial_offers_title_check check (jsonb_typeof(title) = 'object'),
  add constraint trial_offers_description_check check (jsonb_typeof(description) = 'object');

alter table platform.trial_uses add column no_end boolean not null default false;
alter table platform.tenant_billing add column offer_taken_at timestamptz;

-- The lock of a family (10 in the list above), until the transaction ends. Also for staff's procedures.
create function platform.trial_offer_family_lock(p_family pg_catalog.uuid)
returns pg_catalog.void
language sql
volatile
security invoker
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select pg_advisory_xact_lock(hashtextextended('platform.trial_offers:family:' || p_family, 0))
$fn$;

revoke all on function platform.trial_offer_family_lock(pg_catalog.uuid) from public;
grant execute on function platform.trial_offer_family_lock(pg_catalog.uuid) to erp_admin;

-- A new row: its own family when it names none, else the numbers of the one it names. The rows of the
-- family are locked before they are read, so a change that is not committed yet is waited for.
create function platform.trial_offer_version_new()
returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_known platform.trial_offers;
begin
  if new.family is null or new.family = '00000000-0000-0000-0000-000000000000'::pg_catalog.uuid then
    new.family := new.id;
    return new;
  end if;
  perform platform.trial_offer_family_lock(new.family);
  perform 1 from platform.trial_offers o
    where o.family = new.family order by o.id for no key update;
  select * into v_known from platform.trial_offers o
   where o.family = new.family order by o.id limit 1;
  if found then
    new.uses := v_known.uses;
    new.max_uses := v_known.max_uses;
    new.valid_until := v_known.valid_until;
    if v_known.status = 'ended' then
      new.status := 'ended';
    end if;
  end if;
  return new;
end
$fn$;

revoke all on function platform.trial_offer_version_new() from public;

create trigger trial_offers_version_new
  before insert on platform.trial_offers
  for each row execute function platform.trial_offer_version_new();

-- What was written to one version is written to the others in the same transaction.
create function platform.trial_offer_family_equal()
returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if not exists (select 1 from platform.trial_offers o
                  where o.family = new.family and o.id <> new.id) then
    return null;
  end if;
  perform platform.trial_offer_family_lock(new.family);
  perform 1 from platform.trial_offers o
    where o.family = new.family order by o.id for no key update;
  -- Only rows that differ, so the same trigger on those finds nothing more to do.
  update platform.trial_offers o
     set uses = new.uses,
         max_uses = new.max_uses,
         valid_until = new.valid_until,
         status = case when new.status = 'ended' or o.status = 'ended' then new.status
                       else o.status end
   where o.family = new.family
     and o.id <> new.id
     and (o.uses is distinct from new.uses
          or o.max_uses is distinct from new.max_uses
          or o.valid_until is distinct from new.valid_until
          or (o.status = 'ended') is distinct from (new.status = 'ended'));
  return null;
end
$fn$;

revoke all on function platform.trial_offer_family_equal() from public;

create trigger trial_offers_family_equal
  after update of uses, max_uses, valid_until, status on platform.trial_offers
  for each row
  when (old.uses is distinct from new.uses
        or old.max_uses is distinct from new.max_uses
        or old.valid_until is distinct from new.valid_until
        or (old.status = 'ended') is distinct from (new.status = 'ended'))
  execute function platform.trial_offer_family_equal();

-- The open workspaces of an address on an offer without an end, over its versions, without those of
-- `p_except` (null: none is left out). A use whose workspace is not made yet counts; one whose workspace
-- is closed or gone does not.
create function platform.trial_open_workspaces(
  p_email_hash pg_catalog.text,
  p_family pg_catalog.uuid,
  p_except pg_catalog.uuid
) returns pg_catalog.int8
language sql
stable
security invoker
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select count(distinct coalesce(u.tenant_id, u.id))
    from platform.trial_uses u
    join platform.trial_offers o on o.id = u.offer_id
   where u.email_hash = p_email_hash
     and u.no_end
     and o.family = p_family
     and (p_except is null or u.tenant_id is distinct from p_except)
     and (u.tenant_id is null
          or exists (select 1 from platform.tenants t
                      where t.id = u.tenant_id and t.status <> 'closed'))
$fn$;

revoke all on function platform.trial_open_workspaces(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.uuid) from public;

-- A company went on with another offer: a date to shut that staff gave goes when it is not after the new
-- end, as `trials.extend` does; it would close the company before. Without an end no date is after it.
-- Nothing else of `tenant_overrides` changes. A trigger, as `billing_clock_turned` (5985): no function the
-- client role may run writes `tenant_overrides` itself (TSET attack 3 in
-- packages/server/test/isolation/settings-module.test.ts). `tenant_take_offer` holds the row already.
create function platform.tenant_offer_taken()
returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_days pg_catalog.int4;
begin
  select f.days into v_days from platform.trial_offers f where f.id = new.trial_offer_id;
  update platform.tenant_overrides o set shut_until = null
   where o.tenant_id = new.tenant_id
     and o.shut_until <= coalesce(new.offer_taken_at + pg_catalog.make_interval(days => v_days),
                                  'infinity'::pg_catalog.timestamptz);
  return null;
end
$fn$;

revoke all on function platform.tenant_offer_taken() from public;

create trigger tenant_billing_offer_taken
  after update of offer_taken_at on platform.tenant_billing
  for each row
  when (new.offer_taken_at is not null and old.offer_taken_at is distinct from new.offer_taken_at)
  execute function platform.tenant_offer_taken();

-- The offer a new signup gets (body of 0642): among the offered versions; `days` null: it has no end.
create or replace function platform_api.trial_offer_resolve(
  p_plan_key pg_catalog.text,
  p_code pg_catalog.text,
  p_email pg_catalog.text
) returns table (
  id pg_catalog.uuid,
  days pg_catalog.int4,
  card_required pg_catalog.bool
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
  select o.id, o.days, o.card_required
    from platform.trial_offers o
   where o.plan_key = p_plan_key
     and o.status = 'active'
     and o.offered
     and (o.valid_until is null or o.valid_until > now())
     and (o.max_uses is null or o.uses < o.max_uses)
     and ((o.scope = 'campaign' and p_code is not null and o.code = lower(p_code))
          or (o.scope = 'prospect' and o.email = lower(p_email))
          or o.scope = 'plan')
   order by case o.scope when 'campaign' then 0 when 'prospect' then 1 else 2 end,
            o.created_at desc, o.id
   limit 1
$$;

revoke all on function platform_api.trial_offer_resolve(pg_catalog.text, pg_catalog.text, pg_catalog.text)
  from public;
grant execute on function platform_api.trial_offer_resolve(pg_catalog.text, pg_catalog.text, pg_catalog.text)
  to erp_client, erp_admin;

-- `signup_set_offer` (0642) stays as it is: it asks for an `active` version and not whether it is the
-- offered one, so it takes an older version and never a draft.

-- A proven started signup with a card-less offer becomes a trial, once (body of 0643). New: the lock of
-- the family before the offer's row, and the rule for an offer without an end. With an end: one trial of
-- an address ever, a prospect offer excepted. Without one: fewer open workspaces of the address on this
-- offer than `per_person`. Neither counts the uses of the other. At most 3 from one network address in 24
-- hours holds for both together.
create or replace function platform_api.signup_mark_trial(
  p_signup_id pg_catalog.uuid,
  p_ip_hash pg_catalog.text
) returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
declare
  v_signup platform.signups;
  v_offer platform.trial_offers;
  v_email_hash pg_catalog.text;
  v_from_ip pg_catalog.int8;
begin
  -- The signup row first: of two concurrent calls the second waits and then sees `trial`.
  select * into v_signup from platform.signups s where s.id = p_signup_id for update;
  if not found or v_signup.status <> 'started' or v_signup.trial_offer_id is null then
    return false;
  end if;
  if p_ip_hash is null or p_ip_hash = '' then
    return false;
  end if;
  -- The family, then the offer's row: the uses of all versions are counted one signup at a time.
  perform platform.trial_offer_family_lock(o.family)
     from platform.trial_offers o where o.id = v_signup.trial_offer_id;
  select * into v_offer from platform.trial_offers o
   where o.id = v_signup.trial_offer_id
     for no key update;
  if not found
     or v_offer.card_required
     or v_offer.status <> 'active'
     or (v_offer.valid_until is not null and v_offer.valid_until <= now())
     or (v_offer.max_uses is not null and v_offer.uses >= v_offer.max_uses) then
    return false;
  end if;
  v_email_hash := encode(sha256(convert_to(lower(v_signup.email), 'UTF8')), 'hex');
  -- One address and one network address at a time, whatever the offer, so two signups of one
  -- address (or network address) through two offers cannot both pass the counts below.
  perform pg_advisory_xact_lock(hashtextextended('platform.trial_uses:email:' || v_email_hash, 0));
  perform pg_advisory_xact_lock(hashtextextended('platform.trial_uses:ip:' || p_ip_hash, 0));
  if v_offer.days is null then
    if platform.trial_open_workspaces(v_email_hash, v_offer.family, null) >= v_offer.per_person then
      return false;
    end if;
  elsif v_offer.scope <> 'prospect' and exists (
    select 1 from platform.trial_uses u
     where u.email_hash = v_email_hash and not u.card_required and not u.no_end
  ) then
    return false;
  end if;
  select count(*) into v_from_ip from platform.trial_uses u
   where u.ip_hash = p_ip_hash
     and not u.card_required
     and u.created_at > now() - '24 hours'::pg_catalog.interval;
  if v_from_ip >= 3 then
    return false;
  end if;
  insert into platform.trial_uses
    (id, offer_id, email_hash, ip_hash, card_required, tenant_id, no_end)
  values (gen_random_uuid(), v_offer.id, v_email_hash, p_ip_hash, false, null, v_offer.days is null);
  update platform.trial_offers o set uses = o.uses + 1 where o.id = v_offer.id;
  update platform.signups s set status = 'trial' where s.id = p_signup_id;
  return true;
end;
$$;

revoke all on function platform_api.signup_mark_trial(pg_catalog.uuid, pg_catalog.text) from public;
grant execute on function platform_api.signup_mark_trial(pg_catalog.uuid, pg_catalog.text)
  to erp_client, erp_admin;

-- What `provision_tenant` is about to wait for, in the order above: the signup's row, the hostname, and
-- the family of the signup's offer. `platformApi().provision_tenant` (packages/db/src/platform-api.ts)
-- calls it first, as a statement of its own, in one read-committed transaction with `provision_tenant`:
-- that one locks one version and then adds to its uses, so two of them on two versions must not run side
-- by side. It refuses nothing and answers nothing; what is wrong with a signup `provision_tenant` says.
create function platform_api.offer_family_lock(
  p_signup_id pg_catalog.uuid,
  p_hostname pg_catalog.text
) returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_status pg_catalog.text;
  v_offer pg_catalog.uuid;
begin
  select s.status, s.trial_offer_id into v_status, v_offer
    from platform.signups s where s.id = p_signup_id for update;
  if not found or v_status = 'provisioned' then
    return;
  end if;
  if p_hostname is not null then
    perform pg_advisory_xact_lock(hashtextextended('platform.hostname:' || p_hostname, 0));
  end if;
  perform platform.trial_offer_family_lock(o.family)
     from platform.trial_offers o where o.id = v_offer;
end;
$fn$;

revoke all on function platform_api.offer_family_lock(pg_catalog.uuid, pg_catalog.text) from public;
grant execute on function platform_api.offer_family_lock(pg_catalog.uuid, pg_catalog.text)
  to erp_client, erp_admin;

-- What a visitor may see of a version (body of 4200), offered or not, as long as it is `active`; never a
-- draft. Beside what 4200 answers:
--   title, description  of the version, language maps or null
--   recordTypes         the keys of the record types it is limited to; null: all
--   next                the title of the offer that follows it (the offered version of `next_family`), only
--                       while that one is active; else null, and null too when it has no title
-- Never in the answer: the code, the address, the uses, who made the offer, any date.
create or replace function platform_api.offer_get(p_offer_id pg_catalog.uuid)
returns pg_catalog.jsonb
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select jsonb_build_object(
           'plan', jsonb_build_object(
             'name', p.name,
             'description', p.description,
             'limits', (
               select coalesce(jsonb_object_agg(k.key, p.limits -> k.key), jsonb_build_object())
                 from unnest(array['seats', 'records.count']) as k (key)
                where jsonb_typeof(p.limits) = 'object' and p.limits ? k.key)),
           'featuresOff', to_jsonb(array(
             select pf.feature_key
               from platform.plan_features pf
              where pf.plan_key = p.key and pf.feature_key = any (o.features_off)
              order by pf.feature_key)),
           'limits', (
             select coalesce(jsonb_object_agg(k.key, o.limits -> k.key), jsonb_build_object())
               from unnest(array['seats', 'records.count']) as k (key)
              where jsonb_typeof(o.limits) = 'object' and o.limits ? k.key),
           'title', o.title,
           'description', o.description,
           'recordTypes', to_jsonb(o.record_types),
           'next', (
             select n.title
               from platform.trial_offers n
              where n.family = o.next_family and n.offered and n.status = 'active'
              limit 1))
    from platform.trial_offers o
    join platform.plans p on p.key = o.plan_key
   where o.id = p_offer_id
     and o.status = 'active'
$fn$;

revoke all on function platform_api.offer_get(pg_catalog.uuid) from public;
grant execute on function platform_api.offer_get(pg_catalog.uuid) to erp_client, erp_admin;

-- The record types a company may add to and change by its offer; null: no offer is in force, or it has
-- all. In force is an offer whose limits `billing_state` answers, and nothing is worked out here: that
-- function says it in whatever version it has. `trial_offers.limits` is never null, so an offer without a
-- single limit is answered as an empty map and holds too. `TENANT_NOT_FOUND`, as `billing_state`.
create function platform_api.tenant_offer_kinds(p_tenant_id pg_catalog.uuid)
returns pg_catalog.text[]
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select o.record_types
    from platform_api.billing_state(p_tenant_id) s
    left join platform.tenant_billing b on b.tenant_id = p_tenant_id and s.trial_limits is not null
    left join platform.trial_offers o on o.id = b.trial_offer_id
$fn$;

revoke all on function platform_api.tenant_offer_kinds(pg_catalog.uuid) from public;
grant execute on function platform_api.tenant_offer_kinds(pg_catalog.uuid) to erp_client, erp_admin;

-- A company that never had a subscription goes on with the offer its present one names as the next. The
-- caller says which version was read; this function decides whether it is the one that may be taken. It
-- does NOT count the people of the company: the caller does, under the lock of the seats (3 in the list
-- above), which it takes before it calls this.
-- Answers { taken, planKey, offerId }: `taken` false when the company is on that version already, and then
-- nothing is changed. Refused by name, the first that fits, and nothing is written:
--   TENANT_NOT_FOUND
--   HAS_SUBSCRIPTION   it ever had one, by the rule of `billing_state` (rule 3 of 0641)
--   NOT_OPEN           it is closed, or `billing_state` answers none of: `trialing`; `restricted` by the
--                      end of a trial; `active` on an offer without a card and without an end
--   NO_OFFER           the present offer names none that follows, or no use names this company
--   OFFER_CHANGED      the version is not the offered, active one of the family that follows, or that is
--                      out of time or used up, or its plan is retired (`plans.save` retires a plan only
--                      while no company is on it, so none comes onto it afterwards)
--   OFFER_NEEDS_CARD
--   ALREADY_USED       the address of the company's newest use has as many OTHER companies on such an
--                      offer as `signup_mark_trial` allows; or the company itself had this offer, and it
--                      is one with an end
create function platform_api.tenant_take_offer(
  p_tenant_id pg_catalog.uuid,
  p_version_id pg_catalog.uuid
) returns pg_catalog.jsonb
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_tenant platform.tenants;
  v_billing platform.tenant_billing;
  v_present platform.trial_offers;
  v_next platform.trial_offers;
  v_state pg_catalog.text;
  v_email_hash pg_catalog.text;
  v_plan_key pg_catalog.text;
  v_ends_at pg_catalog.timestamptz;
begin
  perform pg_advisory_xact_lock(
    hashtextextended('auth.subscription:attach:' || p_tenant_id::pg_catalog.text, 0));
  select * into v_tenant from platform.tenants t where t.id = p_tenant_id for no key update;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  -- A statement after the two locks, so a payment that was just written is seen.
  if exists (select 1 from auth.subscription s
              where s.reference_id = p_tenant_id
                and s.status not in ('incomplete', 'incomplete_expired', 'paused')) then
    raise exception 'HAS_SUBSCRIPTION';
  end if;
  select * into v_billing from platform.tenant_billing b where b.tenant_id = p_tenant_id for update;
  perform 1 from platform.tenant_overrides o where o.tenant_id = p_tenant_id for update;
  select * into v_present from platform.trial_offers o where o.id = v_billing.trial_offer_id;
  select s.state into v_state from platform_api.billing_state(p_tenant_id) s;
  if v_tenant.status <> 'active' or not coalesce(
       v_state = 'trialing'
       or (v_state = 'restricted'
           and v_billing.trial_ends_at is not null and v_billing.past_due_since is null)
       or (v_state = 'active' and not v_present.card_required and v_present.days is null), false) then
    raise exception 'NOT_OPEN';
  end if;
  if p_version_id = v_present.id then
    return jsonb_build_object('taken', false, 'planKey', v_tenant.plan_key, 'offerId', v_present.id);
  end if;
  select u.email_hash into v_email_hash from platform.trial_uses u
   where u.tenant_id = p_tenant_id order by u.created_at desc, u.id desc limit 1;
  if v_present.next_family is null or v_email_hash is null then
    raise exception 'NO_OFFER';
  end if;

  -- The plan's row comes before the family, so its key is read first and compared again below.
  select o.plan_key into v_plan_key from platform.trial_offers o
   where o.id = p_version_id and o.family = v_present.next_family;
  if not found then
    raise exception 'OFFER_CHANGED';
  end if;
  perform 1 from platform.plans p
    where p.key = v_plan_key and p.status = 'active' for key share;
  if not found then
    raise exception 'OFFER_CHANGED';
  end if;
  perform platform.trial_offer_family_lock(v_present.next_family);
  perform 1 from platform.trial_offers o
    where o.family = v_present.next_family order by o.id for no key update;
  select * into v_next from platform.trial_offers o
   where o.id = p_version_id and o.family = v_present.next_family;
  if not found
     or v_next.plan_key <> v_plan_key
     or not v_next.offered
     or v_next.status <> 'active'
     or (v_next.valid_until is not null and v_next.valid_until <= now())
     or (v_next.max_uses is not null and v_next.uses >= v_next.max_uses) then
    raise exception 'OFFER_CHANGED';
  end if;
  if v_next.card_required then
    raise exception 'OFFER_NEEDS_CARD';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('platform.trial_uses:email:' || v_email_hash, 0));
  if v_next.days is null then
    if platform.trial_open_workspaces(v_email_hash, v_next.family, p_tenant_id)
       >= v_next.per_person then
      raise exception 'ALREADY_USED';
    end if;
  elsif exists (
      select 1 from platform.trial_uses u
        join platform.trial_offers o on o.id = u.offer_id
       where u.tenant_id = p_tenant_id and o.family = v_next.family and not u.no_end)
     or (v_next.scope <> 'prospect' and exists (
      select 1 from platform.trial_uses u
       where u.email_hash = v_email_hash and not u.card_required and not u.no_end
         and u.tenant_id is distinct from p_tenant_id)) then
    raise exception 'ALREADY_USED';
  end if;

  -- Null without an end.
  v_ends_at := now() + pg_catalog.make_interval(days => v_next.days);
  insert into platform.trial_uses
    (id, offer_id, email_hash, ip_hash, card_required, tenant_id, no_end)
  values (gen_random_uuid(), v_next.id, v_email_hash, null, false, p_tenant_id, v_next.days is null);
  update platform.trial_offers o set uses = o.uses + 1 where o.id = v_next.id;
  -- The trigger `tenant_billing_offer_taken` clears a date to shut that is not after the new end.
  update platform.tenant_billing b
     set trial_offer_id = v_next.id, offer_taken_at = now(), updated_at = now()
   where b.tenant_id = p_tenant_id;
  -- Last: the triggers of these two take the lock of the token meter (0670).
  update platform.tenants t set plan_key = v_next.plan_key
   where t.id = p_tenant_id and t.plan_key <> v_next.plan_key;
  update platform.tenant_billing b set trial_ends_at = v_ends_at where b.tenant_id = p_tenant_id;
  return jsonb_build_object('taken', true, 'planKey', v_next.plan_key, 'offerId', v_next.id);
end;
$fn$;

revoke all on function platform_api.tenant_take_offer(pg_catalog.uuid, pg_catalog.uuid) from public;
grant execute on function platform_api.tenant_take_offer(pg_catalog.uuid, pg_catalog.uuid)
  to erp_client, erp_admin;
