-- A limit of 0 allows none (repairs 7 of chain F, finding J-2; docs/DECISIONS.md). Until this
-- release a 0 stored under the keys below was read as "not set": the default of the key, or no quota
-- for one without a default. From this release it is read as zero. What is stored keeps the meaning
-- it had: such a 0 is taken out of every plan, trial offer and override, which is how "not set" is
-- said. An override of 0 over a plan that names a value then follows the plan, as the runbook said
-- of it. Not touched: keys whose 0 meant zero already (`seats`, `aiRequests`, `money.entities`,
-- `org.*`, `email.*`, `webhooks.endpoints`) and the switch `limits.enforce`.
-- It may run before the code: a key that is not there reads the same in both.
do $$
declare
  v_keys constant text[] := array[
    'rate.tenant', 'rate.user', 'rate.key', 'rate.portal', 'db.concurrent', 'records.count',
    'storage.bytes', 'ai.tokens_month', 'webhooks.deliveries_month', 'import.rows',
    'ai.conversationDays', 'datasources.calls_month', 'imports.schedules', 'api.calls_month',
    'api.keys_max', 'config.objects', 'config.rolesPerItem', 'config.pageNodes', 'config.navDepth',
    'roles.perUser', 'portal.rolesPerUser', 'workflows.runsPerMonth', 'workflows.callsPerMonth',
    'workflows.emailsPerDay', 'workflows.active', 'portal.users', 'portal.links', 'voice.user_day_seconds',
    'voice.seconds_month'];
  v_table text;
  v_count bigint;
begin
  foreach v_table in array array['plans', 'trial_offers', 'tenant_overrides'] loop
    execute format(
      'update platform.%I t
          set limits = t.limits - array(select e.key from jsonb_each(t.limits) e
                                         where e.key = any ($1) and e.value = ''0''::jsonb)
        where exists (select 1 from jsonb_each(t.limits) e
                       where e.key = any ($1) and e.value = ''0''::jsonb)', v_table)
      using v_keys;
    get diagnostics v_count = row_count;
    raise notice 'limits of 0 taken out of platform.%: % row(s)', v_table, v_count;
  end loop;
end;
$$;
