-- What a visitor may see of an offer before they confirm anything (track TOF1, step TOF1S01,
-- docs/design/part-42.md 4.1). Additive; it replaces nothing and reads tables of 06xx only.
--
-- `signup.terms` says what an offer leaves out, its limits, and the name of its plan, which need not
-- be public. The client role reads no table of these, and `trial_offer_resolve` (0642) answers the
-- id, the days and the card rule only.
--
-- `offer_get`: of an ACTIVE offer one object, else null (an unknown id and an ended offer are the
-- same):
--   plan         name, description (a language map, as stored) and limits of its plan
--   featuresOff  the features the offer leaves out that its plan has, sorted
--   limits       the offer's own
-- Both `limits` hold the stored keys `seats` and `records.count` only, each only when it is stored:
-- the two stand beside each other, so that the server decides which one holds. A stored value that is
-- no map (as the staff API once wrote them, see 5984) gives no limits. Never in the answer: the
-- code, the address, the uses, who made the offer, any date.
--
-- Security definer, `pg_temp` last in the search_path, every table and type named with its schema,
-- no dynamic SQL, executable by name only.

create function platform_api.offer_get(p_offer_id pg_catalog.uuid)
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
              where jsonb_typeof(o.limits) = 'object' and o.limits ? k.key))
    from platform.trial_offers o
    join platform.plans p on p.key = o.plan_key
   where o.id = p_offer_id
     and o.status = 'active'
$fn$;

revoke all on function platform_api.offer_get(pg_catalog.uuid) from public;
grant execute on function platform_api.offer_get(pg_catalog.uuid) to erp_client, erp_admin;
