-- What a version of an offer gives never changes (track TOF1, step TOF1S06b, docs/design/part-42.md 3.4
-- and 4.5, requirement Q42.113): whoever was shown a version, or holds it, keeps exactly that. Additive;
-- it goes with 4201, whose header says what a version is and in which order its rows are locked. The
-- trigger reads no row and takes no lock.
--
-- Of a row that is not a draft, whoever writes it, these are refused:
--   scope, plan_key, code, email, days, card_required, features_off, limits, record_types, next_family,
--   per_person, title, description, created_by, and the way back to `draft`
-- These may change: status, offered, valid_until, max_uses, uses. A row may be deleted.
-- A draft may change in everything but its family until it is published; the statement that publishes it
-- changes none of the columns above. `family` changes on no row: the numbers of a family are equal by the
-- triggers of 4201, and those do not see a row that comes into a family by an update.
--
-- ONE change of `limits` is let through, because 5984 and `pnpm db:repair-5984` make it: a string that
-- holds the text of an object becomes the limits against abuse of a trial with that object over them,
-- without the zeros of the keys 5984 names. The expression below is the one of 5984, word for word; any
-- other new value is refused, the plain object too.
--
-- The refusal is a `check_violation` with the message OFFER_VERSION_FIXED and the column as its detail.

create function platform.trial_offer_version_fixed()
returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_field pg_catalog.text;
  v_repaired pg_catalog.jsonb;
begin
  if new.family is distinct from old.family then
    v_field := 'family';
  elsif old.status = 'draft' and new.status = 'draft' then
    return new;
  end if;

  if new.limits is distinct from old.limits
     and old.status <> 'draft'
     and jsonb_typeof(old.limits) = 'string' then
    if pg_input_is_valid(old.limits #>> '{}', 'jsonb') then
      if jsonb_typeof((old.limits #>> '{}')::pg_catalog.jsonb) = 'object' then
        v_repaired := '{"email.external":0,"ai.tokens_month":200000,"storage.bytes":1073741824,"rate.key":60}'::pg_catalog.jsonb
                || (select coalesce(jsonb_object_agg(e.key, e.value), '{}'::pg_catalog.jsonb)
                      from jsonb_each((old.limits #>> '{}')::pg_catalog.jsonb) e
                     where not (e.value = '0'::pg_catalog.jsonb and e.key = any (array[
                       'rate.tenant', 'rate.user', 'rate.key', 'rate.portal', 'db.concurrent',
                       'records.count', 'storage.bytes', 'ai.tokens_month',
                       'webhooks.deliveries_month', 'import.rows', 'ai.conversationDays',
                       'datasources.calls_month', 'imports.schedules', 'api.calls_month',
                       'api.keys_max', 'config.objects', 'config.rolesPerItem', 'config.pageNodes',
                       'config.navDepth', 'roles.perUser', 'portal.rolesPerUser',
                       'workflows.runsPerMonth', 'workflows.callsPerMonth',
                       'workflows.emailsPerDay', 'workflows.active', 'portal.users', 'portal.links',
                       'voice.user_day_seconds', 'voice.seconds_month'])));
      end if;
    end if;
  end if;

  v_field := coalesce(v_field, case
    when new.status = 'draft' and old.status <> 'draft' then 'status'
    when new.scope is distinct from old.scope then 'scope'
    when new.plan_key is distinct from old.plan_key then 'plan_key'
    when new.code is distinct from old.code then 'code'
    when new.email is distinct from old.email then 'email'
    when new.days is distinct from old.days then 'days'
    when new.card_required is distinct from old.card_required then 'card_required'
    when new.features_off is distinct from old.features_off then 'features_off'
    when new.limits is distinct from old.limits and new.limits is distinct from v_repaired then 'limits'
    when new.record_types is distinct from old.record_types then 'record_types'
    when new.next_family is distinct from old.next_family then 'next_family'
    when new.per_person is distinct from old.per_person then 'per_person'
    when new.title is distinct from old.title then 'title'
    when new.description is distinct from old.description then 'description'
    when new.created_by is distinct from old.created_by then 'created_by'
  end);
  if v_field is not null then
    raise exception 'OFFER_VERSION_FIXED' using errcode = 'check_violation', detail = v_field;
  end if;
  return new;
end
$fn$;

revoke all on function platform.trial_offer_version_fixed() from public;

create trigger trial_offers_version_fixed
  before update on platform.trial_offers
  for each row execute function platform.trial_offer_version_fixed();
