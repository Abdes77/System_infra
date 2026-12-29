-- Limits that were stored as one JSON string become the object they are the text of. Its name sorts
-- before `0646_limits_zero`, which reads the keys of every row and stops at one that is no object, and
-- with it the release (found by TUI08, board order 1016). `0646_limits_zero` itself is not edited: a
-- database that has run it holds its checksum. There this file runs late and finds what is left.
--
-- `trials.offers.save` sent JSON as text for a `jsonb` parameter, which the driver of the platform pool
-- encodes once more. The column then held a string. An offer repaired so also gets the limits against
-- abuse of a trial that it lacks, with the default of the column (0640, `TRIAL_DEFAULTS` of
-- @erp/config); a value that is there stands: the same as `5984_trial_limits_repair` of TUI08, which
-- then finds nothing. `platform.plans` cannot hold such a row (`plans_limits_object`).
--
-- Data only. A second run finds nothing; only the rows that change are locked, and each value is
-- computed from the row itself. What is no object and no text of one is nobody's to guess: the file
-- stops and names the rows, in place of `cannot call jsonb_each on a non-object`.

update platform.trial_offers
   set limits = '{"email.external":0,"ai.tokens_month":200000,"storage.bytes":1073741824,"rate.key":60}'::jsonb
                || (limits #>> '{}')::jsonb
 where case
         when jsonb_typeof(limits) = 'string' and pg_input_is_valid(limits #>> '{}', 'jsonb')
           then jsonb_typeof((limits #>> '{}')::jsonb) = 'object'
         else false
       end;

update platform.tenant_overrides
   set limits = (limits #>> '{}')::jsonb
 where case
         when jsonb_typeof(limits) = 'string' and pg_input_is_valid(limits #>> '{}', 'jsonb')
           then jsonb_typeof((limits #>> '{}')::jsonb) = 'object'
         else false
       end;

do $$
declare
  v_rows text;
begin
  select string_agg(r.name, ', ') into v_rows
    from (select 'trial_offers ' || o.id as name
            from platform.trial_offers o where jsonb_typeof(o.limits) <> 'object'
          union all
          select 'tenant_overrides ' || t.tenant_id
            from platform.tenant_overrides t where jsonb_typeof(t.limits) <> 'object'
          limit 20) r;
  if v_rows is not null then
    raise exception 'limits that are no JSON object, to be set by hand first: %', v_rows;
  end if;
end;
$$;
