-- The limits of trial offers and the descriptions of plans that the staff API stored as one JSON
-- string (track TUI08, step TUI08S06). Data only; no table, column or function changes.
--
-- `trials.offers.save` and `plans.save` sent JSON as text for a `jsonb` parameter, which the driver
-- of the platform pool encodes once more. The column then held a string: a trial took none of its
-- offer's limits, and a customer saw no description of the plan. Only such a row is changed, one
-- whose column is a string that is the text of a JSON object; the column becomes that object. An
-- offer repaired so also gets the limits against abuse of a trial that it lacks, with the default of
-- the column (0640, `TRIAL_DEFAULTS` of @erp/config); a value that is there stands. Every other row
-- stays as it is, a description that is plain text too.
--
-- A 0 in such a string was written when 0 still said "not set" for the keys that migration 0646 names
-- (a string is only ever written by a server of before), so it is taken out for the same keys, as
-- 0646 did in every object: the limit is then not set, or the default of a guard.
--
-- `billing_state` reads the offer at every call, so the trials that run on a repaired offer, also one
-- that has ended, have its limits from this moment (a server keeps the state for 30 seconds).
--
-- A second run finds nothing. Only the rows that change are locked, and each value is computed from
-- the row itself, so a save that commits meanwhile is repaired and never overwritten. An old server
-- reads the object everywhere, and the string it writes itself not everywhere.
--
-- The plans come first: `trials.offers.save` locks the plan and then the offer, so the other order
-- could end in a deadlock with a save.

update platform.plans
   set description = (description #>> '{}')::jsonb
 where case
         when jsonb_typeof(description) = 'string' and pg_input_is_valid(description #>> '{}', 'jsonb')
           then jsonb_typeof((description #>> '{}')::jsonb) = 'object'
         else false
       end;

update platform.trial_offers
   set limits = '{"email.external":0,"ai.tokens_month":200000,"storage.bytes":1073741824,"rate.key":60}'::jsonb
                || (select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
                      from jsonb_each((limits #>> '{}')::jsonb) e
                     where not (e.value = '0'::jsonb and e.key = any (array[
                       'rate.tenant', 'rate.user', 'rate.key', 'rate.portal', 'db.concurrent',
                       'records.count', 'storage.bytes', 'ai.tokens_month',
                       'webhooks.deliveries_month', 'import.rows', 'ai.conversationDays',
                       'datasources.calls_month', 'imports.schedules', 'api.calls_month',
                       'api.keys_max', 'config.objects', 'config.rolesPerItem', 'config.pageNodes',
                       'config.navDepth', 'roles.perUser', 'portal.rolesPerUser',
                       'workflows.runsPerMonth', 'workflows.callsPerMonth',
                       'workflows.emailsPerDay', 'workflows.active', 'portal.users', 'portal.links',
                       'voice.user_day_seconds', 'voice.seconds_month'])))
 where case
         when jsonb_typeof(limits) = 'string' and pg_input_is_valid(limits #>> '{}', 'jsonb')
           then jsonb_typeof((limits #>> '{}')::jsonb) = 'object'
         else false
       end;
