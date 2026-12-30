-- Which index of a generated table PostgreSQL takes as a condition under forced row security.
-- Repeat (about a minute; roles come from `pnpm db:setup`), as root on the local cluster:
--   su postgres -c "createdb erp_plan_ts10b"
--   su postgres -c "psql -X -q -d erp_plan_ts10b" < index-forms.sql > index-forms.txt 2>&1
--   su postgres -c "dropdb erp_plan_ts10b"
-- "cond" lists the value comparisons that are an index condition (tenant and type always are);
-- "filter" those PostgreSQL makes on each entry or row it reads. pages: buffers the statement touched
-- (8 kB each). ms: the middle one of three runs.
\set ON_ERROR_STOP on
\pset footer off
set client_min_messages = warning;
set max_parallel_workers_per_gather = 0;
select version();

\echo '== 1. Leakproof by pg_proc (what an index condition under row security needs)'
select p.oid::regprocedure as function, p.proleakproof as leakproof, p.provolatile as volatile
  from pg_proc p
 where p.oid in ('left(text,int)'::regprocedure, 'md5(text)'::regprocedure, 'texteq'::regproc,
   'text_ge'::regproc, 'numeric_eq'::regproc, 'numeric_ge'::regproc, 'numeric_cmp'::regproc,
   'float8(numeric)'::regprocedure, 'int8(numeric)'::regprocedure, 'float8eq'::regproc,
   'float8ge'::regproc, 'int8eq'::regproc, 'int8ge'::regproc, 'date_ge'::regproc,
   'timestamptz_ge'::regproc, 'uuid_eq'::regproc, 'textlike'::regproc, 'lower(text)'::regprocedure)
 order by 2 desc, 1::text;
select count(*) as "leakproof functions that take a numeric"
  from pg_proc where proleakproof and 'numeric'::regtype = any (proargtypes);

-- The tables. The policy is the text of tenant_fn.protect (migration 0090).
create schema tenant authorization erp_migrator;
grant usage on schema tenant to erp_client;
set role erp_migrator;
create table tenant.rt (
  tenant_id uuid not null, id uuid not null, type_id uuid not null,
  created_at timestamptz not null default now(), deleted_at timestamptz,
  f_left text, f_md5 text, f_plain text, f_status text, f_name text, f_name2 text,
  f_num numeric, f_cast numeric, f_gen numeric,
  f_gen8 double precision generated always as (f_gen::double precision) stored,
  f_date date, f_time timestamptz, f_ref uuid, f_money bigint, f_money_currency text,
  extra jsonb not null default '{}', primary key (tenant_id, id));
create table tenant.record_index (
  tenant_id uuid not null, type_id uuid not null, record_id uuid not null, field_id uuid not null,
  v_num numeric, v_date date, v_text text collate "C",
  primary key (tenant_id, type_id, record_id, field_id));
-- The shared record table of today, its values in `data`: what a list reads that no index serves.
create table tenant.records (
  tenant_id uuid not null, id uuid not null, type_id uuid not null,
  created_at timestamptz not null default now(), deleted_at timestamptz, data jsonb not null,
  primary key (tenant_id, id));
do $$ declare t text; begin
  foreach t in array array['tenant.rt', 'tenant.record_index', 'tenant.records'] loop
    execute format('alter table %s enable row level security', t);
    execute format('alter table %s force row level security', t);
    execute format('create policy tenant_isolation on %s for all to public '
      || 'using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::pg_catalog.uuid) '
      || 'with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::pg_catalog.uuid)', t);
    execute format('grant select, insert on %s to erp_client', t);
  end loop; end $$;
reset role;

-- 300,000 records of one type; 1,000 of another tenant beside them.
\set t '''00000000-0000-4000-8000-000000000001'''
\set ty '''00000000-0000-4000-8000-0000000000aa'''
select setseed(0.5) \gset
insert into tenant.rt (tenant_id, id, type_id, f_left, f_md5, f_plain, f_status, f_name, f_name2, f_num, f_cast,
    f_gen, f_date, f_time, f_ref, f_money, f_money_currency, extra)
select case when n > 300000 then '00000000-0000-4000-8000-000000000002' else :t end::uuid,
       md5('id' || n)::uuid, :ty::uuid, u, u, u, 'opt-' || (n % 5), 'Name ' || md5('n' || n), 'Name ' || md5('n' || n), a, a, a,
       date '2020-01-01' + (n % 2000), timestamptz '2020-01-01 00:00Z' + n * interval '1 minute',
       md5('ref' || (n % 5000))::uuid, (a * 100)::bigint, case when n % 3 = 0 then 'USD' else 'EUR' end,
       jsonb_build_object('note', repeat(md5(n::text), 4))
  from (select n, 'https://example.test/' || md5(n::text) || '/' || n as u,
               round((random() * 200000 - 100000)::numeric, 2) as a
          from generate_series(1, 301000) n) x;
insert into tenant.record_index
select tenant_id, type_id, id, md5('num')::uuid, f_num, null::date, null::text from tenant.rt
union all select tenant_id, type_id, id, md5('url')::uuid, null, null, left(f_left, 200) from tenant.rt
union all select tenant_id, type_id, id, md5('status')::uuid, null, null, f_status from tenant.rt
union all select tenant_id, type_id, id, md5('day')::uuid, null, f_date, null from tenant.rt;

insert into tenant.records
select tenant_id, id, type_id, created_at, null, extra || jsonb_build_object('name', f_name, 'url', f_left, 'status', f_status,
       'num', f_num, 'money', jsonb_build_object('amount', f_money, 'currency', f_money_currency)) from tenant.rt;

set role erp_migrator;
create index i_left on tenant.rt (tenant_id, type_id, left(f_left, 200), id) where deleted_at is null;
create index i_md5 on tenant.rt (tenant_id, type_id, md5(f_md5), id) where deleted_at is null;
create index i_plain on tenant.rt (tenant_id, type_id, f_plain, id) where deleted_at is null;
create index i_status on tenant.rt (tenant_id, type_id, md5(f_status), id) where deleted_at is null;
create index i_status_c on tenant.rt (tenant_id, type_id, f_status collate "C", id) where deleted_at is null and 500 >= length(f_status);
create index i_url_c on tenant.rt (tenant_id, type_id, f_md5 collate "C", id) where deleted_at is null and 500 >= length(f_md5);
create index i_name_sort on tenant.rt (tenant_id, type_id, f_name collate "und-x-icu", id) where deleted_at is null;
create index i_num on tenant.rt (tenant_id, type_id, f_num, id) where deleted_at is null;
create index i_cast on tenant.rt (tenant_id, type_id, (f_cast::double precision), id) where deleted_at is null;
create index i_gen8 on tenant.rt (tenant_id, type_id, f_gen8, id) where deleted_at is null;
create index i_date on tenant.rt (tenant_id, type_id, f_date, id) where deleted_at is null;
create index i_time on tenant.rt (tenant_id, type_id, f_time, id) where deleted_at is null;
create index i_ref on tenant.rt (tenant_id, type_id, f_ref, id) where deleted_at is null;
create index i_money on tenant.rt (tenant_id, type_id, f_money_currency collate "C", f_money, id) where deleted_at is null;
create index ri_num on tenant.record_index (tenant_id, type_id, field_id, v_num, record_id) where v_num is not null;
create index ri_date on tenant.record_index (tenant_id, type_id, field_id, v_date, record_id) where v_date is not null;
create index ri_text on tenant.record_index (tenant_id, type_id, field_id, v_text, record_id) where v_text is not null;
reset role;
vacuum (analyze) tenant.rt;
vacuum (analyze) tenant.record_index;
vacuum (analyze) tenant.records;

-- Runs a statement three times under explain and answers the scan of the table read first.
create function pg_temp.probe(q text) returns table (scan text, cond text, filter text, rows_out bigint, pages bigint, ms numeric)
language plpgsql as $$
declare j jsonb; n jsonb; best numeric[] := '{}'; k int;
  -- tenant, type, field and deleted_at are in every plan; only what is said about a value is shown
  noise text := '\(\(?(i\.)?(tenant_id|type_id|field_id) = [^)]*\)(::text\))?(, ''''::text\)\)::uuid\))?|::text|::double precision|::numeric';
begin
  for k in 1..3 loop
    execute 'explain (analyze, buffers, format json) ' || q into j;
    best := best || (j #>> '{0,Execution Time}')::numeric;
  end loop;
  select x into n from jsonb_path_query(j, '$.** ? (exists(@."Relation Name") || @."Node Type" == "Bitmap Index Scan")') x
   order by (x ? 'Index Cond') desc limit 1;
  scan := (n ->> 'Node Type') || coalesce(' ' || (n ->> 'Index Name'), '');
  cond := (select string_agg(distinct m[1], ' ') from regexp_matches(coalesce(n ->> 'Index Cond', ''),
    '((?:f_[a-z0-9_]+|v_[a-z]+|md5\(+f_[a-z0-9]+\)?|left\W+f_[a-z]+)(?:\)?::[a-z ]+\)?)?(?: COLLATE "[^"]+"\)?)?(?:, 200\))? (?:=|>=|<=|>|<|IS NOT NULL))', 'g') m);
  filter := (select string_agg(distinct m[1], ' ') from regexp_matches(coalesce(n ->> 'Filter', ''),
    '((?:f_[a-z0-9_]+|v_[a-z]+|"left"\(f_[a-z]+, 200\)|md5\(f_[a-z0-9]+\)|\(f_[a-z]+\)::[a-z ]+)\)?(?: COLLATE "[^"]+"\)?)? (?:=|>=|<=|>|<|~~))', 'g') m);
  rows_out := (j #>> '{0,Plan,Actual Rows}')::numeric;
  pages := (j #>> '{0,Plan,Shared Hit Blocks}')::numeric + (j #>> '{0,Plan,Shared Read Blocks}')::numeric;
  ms := (select round(b, 2) from unnest(best) b order by b offset 1 limit 1);
  return next;
end $$;
create temp table asked (n serial, what text, q text);
-- `g` adds a statement over the generated table (`rt`), `s` one over the shared index of today, in the shapes
-- of index-plan.ts (lookupStatement, walkStatement) with their conditions.
create function pg_temp.g(what text, match text, tail text default 'limit 20001') returns void language sql as $$
  insert into asked (what, q) values ('rt: ' || what, format($q$select i.id from tenant.rt i where
    i.tenant_id = '00000000-0000-4000-8000-000000000001'::uuid and i.type_id = '00000000-0000-4000-8000-0000000000aa'::uuid
    and i.deleted_at is null and %s %s$q$, match, tail)) $$;
create function pg_temp.s(what text, field text, match text, tail text default 'limit 20001') returns void language sql as $$
  insert into asked (what, q) values ('shared: ' || what, format($q$select i.record_id from tenant.record_index i where
    i.tenant_id = '00000000-0000-4000-8000-000000000001'::uuid and i.type_id = '00000000-0000-4000-8000-0000000000aa'::uuid
    and i.field_id = %L::uuid and %s %s$q$, md5(field), match, tail)) $$;
select f_left as u, f_num as a from tenant.rt where id = md5('id777')::uuid \gset
\o /dev/null
select pg_temp.s('text eq (today)', 'url', format('i.v_text is not null and i.v_text = any(array(select left(v::text, 200) from jsonb_array_elements_text(%L::jsonb) e(v)))', jsonb_build_array(:'u'))),
 pg_temp.g('text eq, left(f, 200)', format('left(i.f_left, 200) = left(%L, 200) and i.f_left = %1$L', :'u')),
 pg_temp.g('text eq, md5(f)', format('md5(i.f_md5) = md5(%L) and i.f_md5 = %1$L', :'u')),
 pg_temp.g('text in (3), md5(f), as the store writes it', format('i.f_md5 is not null and md5(i.f_md5) = any(array(select md5(v) from jsonb_array_elements_text(%L::jsonb) e(v)))', jsonb_build_array(:'u', 'x', 'y'))),
 pg_temp.g('text eq, plain column', format('i.f_plain = %L', :'u')),
 pg_temp.g('text eq as `list` writes a filter', format('((i.f_plain = %L) is true)', :'u')),
 pg_temp.s('choice eq, 60,000 match, first 20,001 (today)', 'status', 'i.v_text is not null and i.v_text = ''opt-1'''),
 pg_temp.g('choice eq, 60,000 match, first 20,001, md5(f)', 'md5(i.f_status) = md5(''opt-1'')'),
 pg_temp.g('the same, whole value "C", up to 500 characters', '500 >= length(i.f_status) and i.f_status collate "C" = any(array(select v from jsonb_array_elements_text(''["opt-1"]''::jsonb) e(v)))'),
 pg_temp.g('text in (3), whole value "C", up to 500 characters', format('500 >= length(i.f_md5) and i.f_md5 collate "C" = any(array(select v from jsonb_array_elements_text(%L::jsonb) e(v)))', jsonb_build_array(:'u', 'x', 'y'))),
 pg_temp.g('text prefix, md5(f)', 'i.f_md5 like ''https://example.test/abc%'''),
 pg_temp.g('text contains', 'i.f_md5 like ''%abcde%''');
select pg_temp.s('number eq (today)', 'num', format('i.v_num is not null and i.v_num = any(array(select v::numeric from jsonb_array_elements_text(%L::jsonb) e(v)))', jsonb_build_array(:a))),
 pg_temp.g('number eq, numeric column', format('i.f_num is not null and i.f_num = any(array(select v::numeric from jsonb_array_elements_text(%L::jsonb) e(v)))', jsonb_build_array(:a))),
 pg_temp.g('number eq, index on f::float8', format('i.f_cast::double precision = %s::double precision', :a)),
 pg_temp.g('number eq, stored float8 column', format('i.f_gen8 = %s::double precision and i.f_gen = %1$s', :a)),
 pg_temp.s('number range, 300 match (today)', 'num', 'i.v_num is not null and i.v_num >= 99800'),
 pg_temp.g('number range, 300 match, numeric column', 'i.f_num is not null and i.f_num >= 99800'),
 pg_temp.g('number range, 300 match, stored float8 column', 'i.f_gen8 >= 99800::double precision and i.f_gen >= 99800'),
 pg_temp.s('number sort desc, first 2,000 (today)', 'num', 'i.v_num is not null', 'order by i.v_num desc limit 2000'),
 pg_temp.g('number sort desc, first 2,000, numeric column', 'i.f_num is not null', 'order by i.f_num desc limit 2000'),
 pg_temp.s('number sort desc, cursor in the middle (today)', 'num', 'i.v_num is not null and i.v_num <= 0', 'order by i.v_num desc limit 2000'),
 pg_temp.g('number sort desc, cursor in the middle, numeric column', 'i.f_num is not null and i.f_num <= 0', 'order by i.f_num desc limit 2000'),
 pg_temp.g('number sort desc, cursor in the middle, stored float8', 'i.f_gen8 <= 0::double precision', 'order by i.f_gen8 desc limit 2000');
select pg_temp.g('money eq (bigint)', format('i.f_money_currency collate "C" = ''EUR'' and i.f_money = %s', (select f_money from tenant.rt where id = md5('id778')::uuid))),
 pg_temp.g('money range (bigint)', 'i.f_money_currency collate "C" = ''EUR'' and i.f_money >= 9980000'),
 pg_temp.s('date range (today)', 'day', 'i.v_date is not null and i.v_date >= date ''2025-06-20'''),
 pg_temp.g('date range', 'i.f_date is not null and i.f_date >= date ''2025-06-20'''),
 pg_temp.g('date-time range', 'i.f_time is not null and i.f_time < timestamptz ''2020-01-01 05:00Z'''),
 pg_temp.g('reference eq (uuid)', 'i.f_ref = md5(''ref7'')::uuid');
-- Sorted pages as `list` writes them: the order with `nulls last`, and after a cursor the condition of `afterSql`.
create function pg_temp.pages(what text, tab text, e text[], dir text) returns void language plpgsql as $$
declare o text := (select string_agg(x || ' ' || dir || ' nulls last', ', ') from unnest(e) x); v text[]; id uuid; k text := 'i.id > %L'; n int;
  live text := 'i.tenant_id = ''00000000-0000-4000-8000-000000000001'' and i.type_id = ''00000000-0000-4000-8000-0000000000aa'' and i.deleted_at is null';
  op text := case dir when 'asc' then '>' else '<' end; q text;
begin
  execute format('select array[%s], i.id from tenant.%I i where %s order by %s, i.id offset 150000 limit 1',
    (select string_agg('(' || x || ')::text', ', ') from unnest(e) x), tab, live, o) into v, id;
  k := format('i.id > %L', id);
  for n in reverse cardinality(e)..1 loop
    k := format('(%s is null or %1$s %s %L or (%1$s = %3$L and %s))', e[n], op, v[n], k);
  end loop;
  q := 'select i.id from tenant.' || tab || ' i where ' || live || '%s order by ' || o || ', i.id limit 51';
  insert into asked (what, q) values (what || ' ' || dir || ', first page', format(q, '')),
    (what || ' ' || dir || ', after record 150,000', format(q, ' and ' || replace(k, '%', '%%')));
end $$;
set app.tenant_id = :t;
select pg_temp.pages('today: text sort', 'records', array['(i.data->>''name'') collate "und-x-icu"'], d),
 pg_temp.pages('rt: text sort, no index for it', 'rt', array['i.f_name2 collate "und-x-icu"'], d),
 pg_temp.pages('rt: text sort, index und-x-icu', 'rt', array['i.f_name collate "und-x-icu"'], d),
 pg_temp.pages('today: money sort', 'records', array['(i.data->''money''->>''currency'') collate "C"', '(i.data->''money''->>''amount'')::bigint'], d),
 pg_temp.pages('rt: money sort', 'rt', array['i.f_money_currency collate "C"', 'i.f_money'], d)
 from unnest(array['asc', 'desc']) d;
\o
grant select on asked to erp_client;

\echo
\echo '== 2. As erp_client under forced row security, 300,000 records of the type, cache warm'
select set_config('app.tenant_id', :t, false) as tenant \gset
set role erp_client;
select a.what, p.* from asked a cross join lateral pg_temp.probe(a.q) p order by a.n;
\echo '== 3. The same without row security (superuser): the index forms themselves are right'
reset role;
select a.what, p.* from asked a cross join lateral pg_temp.probe(a.q) p
 where a.what ~ 'left\(f|numeric column|f::float8' order by a.n;

\echo '== 4. A stored float8 beside a numeric: exactness'
select '2^53 + 1 equals 2^53 as float8' as fact, (9007199254740993::numeric::float8 = 9007199254740992::numeric::float8)::text as answer
union all select 'so a strict numeric > needs >= on the float8 and the numeric recheck', (9007199254740993::numeric > 9007199254740992 and not 9007199254740993::numeric::float8 > 9007199254740992::numeric::float8)::text
union all select 'NaN is the largest in both', ('NaN'::numeric > 1e300 and 'NaN'::numeric::float8 > 1e300::float8)::text
union all select 'order kept over 100,001 neighbours in 15 to 18 digits, negatives too', (select bool_and(d >= p)::text from (select v::float8 as d, lag(v::float8) over (order by v) as p from (select (n - 50000) * 1.0000000000000001 * 1e12 as v from generate_series(0, 100000) n) a) b where p is not null)
union all select 'float8 back to numeric loses digits', (0.1234567890123456::numeric::float8::numeric::text);
do $$ begin perform 1e309::numeric::float8; exception when others then
  raise warning 'saving 1e309 with such a column fails: %', sqlerrm; end $$;
\echo '== 5. Adding such a column to a table that exists: every row is rewritten under an exclusive lock'
\timing on
begin;
alter table tenant.rt add column f_new numeric;
alter table tenant.rt add column f_new8 double precision generated always as (f_new::double precision) stored;
rollback;
\timing off
\echo '== 6. Index sizes for the same 300,000 values'
select relname as index, pg_size_pretty(pg_relation_size(oid)) as size from pg_class
 where relname in ('i_left', 'i_md5', 'i_plain', 'i_status', 'i_status_c', 'i_url_c', 'i_name_sort', 'i_num', 'i_gen8') order by 1;
\echo '== 7. Saves: 10,000 random characters (what a computed text may have), 500 of four bytes, with each index'
do $$
declare form text; long text := (select string_agg(md5(random()::text), '') from generate_series(1, 312)) || 'abcdefghijklmnop';
  wide text := (select string_agg(chr(131072 + (random() * 40000)::int), '') from generate_series(1, 500)); v text; answer text;
begin
  foreach form in array array['f collate "und-x-icu", id)', 'f collate "C", id) where 500 >= length(f)', 'md5(f), id)'] loop
    create temp table saved (tenant_id uuid default gen_random_uuid(), type_id uuid default gen_random_uuid(), id uuid default gen_random_uuid(), f text);
    execute 'create index on saved (tenant_id, type_id, ' || form;
    foreach v in array array[long, wide] loop
      begin insert into saved (f) values (v); answer := 'saved';
      exception when others then answer := 'FAILS: ' || sqlerrm; end;
      raise warning '% characters, % bytes, index (%: %', length(v), octet_length(v), form, answer;
    end loop;
    drop table saved;
  end loop;
end $$;
