create or replace function tenant_fn.rule_of_restore(p_table pg_catalog.text) returns pg_catalog.text
language plpgsql
stable
set search_path = pg_catalog, pg_temp
as $fn$
begin
  -- Not by staff_reach.staff_role(), which a comment does not ask.
  if p_table = 'sites' then
    return 'refuse';
  end if;
  return 'replace';
end
$fn$;
