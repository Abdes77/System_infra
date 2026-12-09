// The rules of ./definer-rules.ts on bad and good bodies (QSEC1.3, step TSEC1S03): one case per
// rule and form, and the bodies the rules must let through.
import { describe, expect, it } from 'vitest';
import { type DatabaseInfo, definerFindings, type ScopedFunction } from './definer-rules.ts';

const db: DatabaseInfo = {
  schemas: {
    pg_catalog: { temporary: false, creators: [] },
    platform: { temporary: false, creators: [] },
    platform_api: { temporary: false, creators: [] },
    tenant: { temporary: false, creators: [] },
    tenant_fn: { temporary: false, creators: [] },
    open_to_all: { temporary: false, creators: ['PUBLIC'] },
    open_to_client: { temporary: false, creators: ['erp_client'] },
    pg_temp_3: { temporary: true, creators: [] },
  },
  types: [
    'bool',
    'bpchar',
    'bytea',
    'char',
    'date',
    'float8',
    'int2',
    'int4',
    'int8',
    'interval',
    'json',
    'jsonb',
    'name',
    'numeric',
    'record',
    'text',
    'timestamp',
    'timestamptz',
    'uuid',
    'varchar',
  ],
};

const NAME = 'tsec1_probe.f()';
const GOOD_PATH = ['search_path=pg_catalog, platform, pg_temp'];

const fn = (src: string, over: Partial<ScopedFunction> = {}): ScopedFunction => ({
  name: NAME,
  language: 'plpgsql',
  definer: true,
  config: GOOD_PATH,
  src,
  parsed: false,
  ...over,
});
const sql = (src: string, over: Partial<ScopedFunction> = {}) =>
  fn(src, { language: 'sql', ...over });
const findings = (f: ScopedFunction) => definerFindings(f, db);
/** The rule ids of the findings, in order, once each. */
const rules = (f: ScopedFunction) => [
  ...new Set(findings(f).map((line) => /^rule (\S+):/.exec(line)?.[1])),
];
const path = (value: string) => findings(sql('select 1', { config: [`search_path=${value}`] }));
const body = (src: string) => `begin\n  ${src}\n  return 1;\nend`;
const Q = "'";

// The two bodies of T14R's 1401_money_fx_rates_qualified_types.sql, as `prosrc` holds them (git
// show origin/claude/final-build-t14r:packages/db/migrations/platform/1401_money_fx_rates_qualified_types.sql).
const T14R_PATH = ['search_path=pg_catalog, platform'];
const FX_RATES_PUT = `
declare
  v_base pg_catalog.text;
  -- The UTC date: no session setting (TimeZone) moves it.
  v_today pg_catalog.date := (now() at time zone 'utc')::pg_catalog.date;
  v_item pg_catalog.jsonb;
  v_day pg_catalog.date;
  v_currency pg_catalog.text;
  v_rate pg_catalog.numeric;
  v_old pg_catalog.numeric;
  v_added pg_catalog.int4;
  v_count pg_catalog.int4 := 0;
begin
  v_base := case p_provider when 'ecb' then 'EUR' end;
  if v_base is null then
    raise exception 'INVALID_BATCH';
  end if;
  if p_batch is null or jsonb_typeof(p_batch) <> 'array' or jsonb_array_length(p_batch) > 5000 then
    raise exception 'INVALID_BATCH';
  end if;

  -- Every item is checked before anything is written.
  for v_item in select e.value from jsonb_array_elements(p_batch) e loop
    if jsonb_typeof(v_item) <> 'object'
       or (select count(*) from jsonb_object_keys(v_item) k) <> 3
       or jsonb_typeof(v_item -> 'day') is distinct from 'string'
       or jsonb_typeof(v_item -> 'currency') is distinct from 'string'
       or jsonb_typeof(v_item -> 'rate') is distinct from 'string' then
      raise exception 'INVALID_BATCH';
    end if;
    if (v_item ->> 'day') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       or (v_item ->> 'currency') !~ '^[A-Z]{3}$'
       or (v_item ->> 'currency') = v_base
       or (v_item ->> 'rate') !~ '^[0-9]{1,12}([.][0-9]{1,12})?$' then
      raise exception 'INVALID_BATCH';
    end if;
    begin
      v_day := (v_item ->> 'day')::pg_catalog.date;
      v_rate := (v_item ->> 'rate')::pg_catalog.numeric;
    exception when invalid_text_representation or datetime_field_overflow
                   or invalid_datetime_format or numeric_value_out_of_range then
      raise exception 'INVALID_BATCH';
    end;
    if v_day > v_today
       or v_day < v_today - 120
       or extract(isodow from v_day) in (6, 7)
       or v_rate <= 0 then
      raise exception 'INVALID_BATCH';
    end if;
  end loop;

  -- In day order, so the 50 % rule sees the earlier days of this call once they are stored.
  for v_day, v_currency, v_rate in
    select (e.value ->> 'day')::pg_catalog.date, e.value ->> 'currency',
           (e.value ->> 'rate')::pg_catalog.numeric
      from jsonb_array_elements(p_batch) e
     order by 1, 2
  loop
    v_old := null;
    select x.rate into v_old
      from platform.fx_rates x
     where x.provider = p_provider
       and x.currency = v_currency
       and x.day < v_day
       and x.day >= v_day - 10
     order by x.day desc
     limit 1;
    if v_old is not null and abs(v_rate - v_old) > v_old * 0.5 then
      raise exception 'INVALID_BATCH';
    end if;
    insert into platform.fx_rates as x (provider, day, base, currency, rate)
    values (p_provider, v_day, v_base, v_currency, v_rate)
    on conflict do nothing;
    get diagnostics v_added = row_count;
    v_count := v_count + v_added;
  end loop;
  return v_count;
end
`;
const FX_RATES_ON = `
declare
  v_day pg_catalog.date;
begin
  if p_provider is null or p_provider <> 'ecb' then
    raise exception 'UNKNOWN_PROVIDER';
  end if;
  if p_day is null then
    return;
  end if;
  select max(x.day) into v_day
    from platform.fx_rates x
   where x.provider = p_provider and x.day <= p_day;
  if v_day is null then
    return;
  end if;
  return query
    select x.day, x.base, x.currency, trim_scale(x.rate)::pg_catalog.text
      from platform.fx_rates x
     where x.provider = p_provider and x.day = v_day
     order by x.currency;
end
`;

describe('the finding line', () => {
  it('reads rule <id>: <what> in <function>', () => {
    expect(findings(sql('select 1::int4'))).toEqual([`rule 2a: ::int4 in ${NAME}`]);
  });

  it('is empty for a function that follows both rules', () => {
    const ok = fn(
      'declare\n  v_x pg_catalog.text := p::pg_catalog.text;\nbegin\n  return pg_catalog.length(v_x);\nend',
    );
    expect(findings(ok)).toEqual([]);
  });
});

describe('rule 1: the search_path', () => {
  it('a definer function without a search_path', () => {
    expect(findings(sql('select 1', { config: null }))).toEqual([
      `rule 1: no search_path in ${NAME}`,
    ]);
    expect(findings(sql('select 1', { config: ['work_mem=64kB'] }))).toEqual([
      `rule 1: no search_path in ${NAME}`,
    ]);
  });

  it('a path without pg_temp', () => {
    expect(path('pg_catalog, platform')).toEqual([
      `rule 1: search_path "pg_catalog, platform" does not end with pg_temp in ${NAME}`,
    ]);
  });

  it('pg_temp first', () => {
    expect(path('pg_temp, pg_catalog')).toEqual([
      `rule 1: search_path "pg_temp, pg_catalog" does not end with pg_temp in ${NAME}`,
      `rule 1: pg_temp before the end of search_path "pg_temp, pg_catalog" in ${NAME}`,
    ]);
  });

  it('pg_temp last and also before', () => {
    expect(path('pg_catalog, pg_temp, platform, pg_temp')).toEqual([
      `rule 1: pg_temp before the end of search_path "pg_catalog, pg_temp, platform, pg_temp" in ${NAME}`,
    ]);
  });

  it('a function that is not definer but sets a path without pg_temp', () => {
    const f = sql('select 1', { definer: false, config: ['search_path=pg_catalog'] });
    expect(rules(f)).toEqual(['1']);
  });

  it('"$user"', () => {
    expect(path('pg_catalog, "$user", pg_temp')).toEqual([
      `rule 1: "$user" in search_path "pg_catalog, "$user", pg_temp" in ${NAME}`,
    ]);
  });

  it('a schema that does not exist', () => {
    expect(path('pg_catalog, missing, pg_temp')).toEqual([
      `rule 1: schema "missing" of search_path "pg_catalog, missing, pg_temp" does not exist in ${NAME}`,
    ]);
    // An unquoted name is folded to lower case, a quoted one is not.
    expect(path('pg_catalog, PLATFORM, pg_temp')).toEqual([]);
    expect(path('pg_catalog, "PLATFORM", pg_temp')).toHaveLength(1);
  });

  it('a schema in which PUBLIC or another role may create', () => {
    expect(path('pg_catalog, open_to_all, pg_temp')).toEqual([
      `rule 1: PUBLIC may create in schema "open_to_all" of search_path "pg_catalog, open_to_all, pg_temp" in ${NAME}`,
    ]);
    expect(path('pg_catalog, open_to_client, pg_temp')).toEqual([
      `rule 1: erp_client may create in schema "open_to_client" of search_path "pg_catalog, open_to_client, pg_temp" in ${NAME}`,
    ]);
  });

  it('a temporary schema named in the path', () => {
    expect(path('pg_catalog, pg_temp_3, pg_temp')).toEqual([
      `rule 1: temporary schema "pg_temp_3" in search_path "pg_catalog, pg_temp_3, pg_temp" in ${NAME}`,
    ]);
  });

  it('a path that ends with pg_temp, after schemas only their owners may create in', () => {
    expect(path('pg_catalog, pg_temp')).toEqual([]);
    expect(path('pg_catalog, platform, pg_temp')).toEqual([]);
    expect(path('"pg_catalog", "platform", "pg_temp"')).toEqual([]);
  });
});

describe('a body the rules cannot read, or need not', () => {
  it('a language other than sql and plpgsql fails rule 2', () => {
    expect(findings(fn('f_c', { language: 'c' }))).toEqual([
      `rule 2: a body in language c, which the rules cannot read in ${NAME}`,
    ]);
  });

  it('a body stored parsed passes rule 2, not rule 1', () => {
    expect(rules(sql('', { parsed: true, config: ['search_path=pg_catalog'] }))).toEqual(['1']);
    expect(findings(sql('select 1::int4', { parsed: true }))).toEqual([]);
  });
});

describe('rule 2a: every :: is followed by a schema', () => {
  it('a bare type', () => {
    expect(findings(sql('select 1::int4'))).toEqual([`rule 2a: ::int4 in ${NAME}`]);
    expect(findings(sql("select '{}'::jsonb"))).toEqual([`rule 2a: ::jsonb in ${NAME}`]);
  });

  it('text[]', () => {
    expect(findings(sql("select '{}'::text[]"))).toEqual([`rule 2a: ::text[] in ${NAME}`]);
    expect(findings(sql("select '{}'::pg_catalog.text[]"))).toEqual([]);
  });

  it('a quoted type name, pg_temp, a temporary schema and a schema that does not exist', () => {
    expect(rules(sql(`select 'x'::"date"`))).toEqual(['2a']);
    expect(rules(sql("select 'x'::pg_temp.date"))).toEqual(['2a']);
    expect(rules(sql("select 'x'::pg_temp_3.date"))).toEqual(['2a']);
    expect(rules(sql("select 'x'::nowhere.date"))).toEqual(['2a']);
  });

  it('a cast inside a dynamic SQL string', () => {
    expect(findings(fn(body("execute 'select 1::int4';")))).toEqual([
      `rule 2a: ::int4 inside a string literal in ${NAME}`,
    ]);
    expect(rules(fn(body('execute $s$select 1::int4$s$;')))).toEqual(['2a']);
    // A literal inside the dynamic SQL is read too.
    expect(rules(fn(body("execute 'select ''1''::int4';")))).toEqual(['2a']);
  });

  it('qualified casts pass', () => {
    const src = 'select 1::pg_catalog.int4, x::platform.signups, y:: pg_catalog . text';
    expect(findings(sql(src))).toEqual([]);
    expect(findings(sql(`select 'x'::"pg_catalog"."date"`))).toEqual([]);
    expect(findings(fn(body("execute 'select 1::pg_catalog.int4';")))).toEqual([]);
  });
});

describe('rule 2b: no cast(', () => {
  it('cast( in any case, with or without a space, qualified type or not', () => {
    expect(findings(sql('select cast(1 as text)'))).toEqual([`rule 2b: cast( in ${NAME}`]);
    expect(rules(sql('select CAST (1 AS pg_catalog.text)'))).toEqual(['2b']);
    expect(findings(fn(body("execute 'select cast(1 as pg_catalog.text)';")))).toEqual([
      `rule 2b: cast( inside a string literal in ${NAME}`,
    ]);
  });

  it('a word that ends with cast is no cast', () => {
    expect(findings(sql('select forecast(x), my_cast(x), pg_catalog.length(x)'))).toEqual([]);
  });
});

describe('rule 2c: every plpgsql declaration names its type with a schema', () => {
  it('a bare type', () => {
    expect(findings(fn('declare\n  v_x text;\nbegin\n  return 1;\nend'))).toEqual([
      `rule 2c: declaration "v_x text" in ${NAME}`,
    ]);
  });

  it('text[], constant, not null, :=, default, %type and the wrong schemas', () => {
    const decls = [
      'v_a text[];',
      "v_b constant text := 'a';",
      'v_c date not null := now();',
      'v_d int4 default 0;',
      'v_e timestamp with time zone;',
      'v_f pg_temp.date;',
      'v_g pg_temp_3.date;',
      'v_h signups.id%type;',
      'v_i "date";',
    ];
    const src = `declare\n  ${decls.join('\n  ')}\nbegin\n  return 1;\nend`;
    expect(findings(fn(src)).filter((l) => l.startsWith('rule 2c: '))).toHaveLength(decls.length);
  });

  it('a nested declare', () => {
    const src = [
      'declare',
      '  v_a pg_catalog.int4;',
      'begin',
      '  <<inner>>',
      '  declare',
      '    v_b int4;',
      '  begin',
      '    null;',
      '  end;',
      '  return v_a;',
      'end',
    ].join('\n');
    expect(findings(fn(src))).toEqual([`rule 2c: declaration "v_b int4" in ${NAME}`]);
  });

  it('two declarations on one line are two declarations', () => {
    const src = 'declare\n  v_a pg_catalog.int4; v_b int4;\nbegin\n  return 1;\nend';
    expect(findings(fn(src))).toEqual([`rule 2c: declaration "v_b int4" in ${NAME}`]);
  });

  it('qualified types, alias, cursors without parameters and #variable_conflict pass', () => {
    const src = [
      '#variable_conflict use_variable',
      'declare',
      '  v_a pg_catalog.text[];',
      "  v_b constant pg_catalog.text := 'a';",
      '  v_c pg_catalog.date not null := now();',
      '  v_d pg_catalog.int4 default 0;',
      '  v_row platform.signups;',
      '  v_rec platform.signups%rowtype;',
      '  v_id platform.signups.id%type;',
      '  v_q "pg_catalog"."text";',
      '  v_p alias for $1;',
      '  c_all cursor for select 1;',
      '  c_more no scroll cursor for select 2;',
      '  -- a comment: v_x text;',
      'begin',
      '  return 1;',
      'end',
    ].join('\n');
    expect(findings(fn(src))).toEqual([]);
  });

  it('sql functions have no declarations', () => {
    expect(findings(sql('select 1'))).toEqual([]);
  });
});

describe('rule 2d: no type name before a literal', () => {
  it('date, interval, the SQL spellings and the other forms', () => {
    expect(findings(sql("select date '2026-01-02'"))).toEqual([
      `rule 2d: date before a string literal in ${NAME}`,
    ]);
    for (const typed of [
      "interval '1 day'",
      "int '1'",
      "boolean 'true'",
      "timestamp '2026-01-01'",
      "timestamp with time zone '2026-01-01'",
      "time without time zone '10:00'",
      "double precision '1.5'",
      "character varying 'x'",
      "varchar(3) 'abc'",
      "numeric(10, 2) '1.5'",
      `"date" '2026-01-02'`,
      'date $$2026-01-02$$',
      "date'2026-01-02'",
      "jsonb '{}'",
      // A Unicode literal is a literal too; float, dec and nchar are SQL spellings.
      "date U&'2026-01-02'",
      "date u&'2026-01-02'",
      "float '1.5'",
      "float(53) '1.5'",
      "dec '2'",
      "nchar 'x'",
    ]) {
      expect(rules(sql(`select ${typed}`)), typed).toEqual(['2d']);
    }
  });

  it('a typed literal inside dynamic SQL', () => {
    expect(findings(fn(body("execute 'select interval ''1 day''';")))).toEqual([
      `rule 2d: interval before a string literal inside a string literal in ${NAME}`,
    ]);
  });

  it('a qualified type, a type name inside a literal, raise log and at time zone pass', () => {
    const qualified = "select pg_catalog.date '2026-01-02', pg_catalog.interval '1 day'";
    expect(findings(sql(qualified))).toEqual([]);
    const logged = "if jsonb_typeof(v) <> 'boolean' then raise log 'x'; end if;";
    expect(findings(fn(body(logged)))).toEqual([]);
    expect(findings(sql("select (now() at time zone 'utc')::pg_catalog.date"))).toEqual([]);
    const raised = "raise exception 'X' using errcode = 'restrict_violation';";
    expect(findings(fn(body(raised)))).toEqual([]);
  });
});

describe('rule 2e: no backslash', () => {
  it('a backslash in a literal or in code', () => {
    expect(findings(fn(body("if x !~ '^\\d+$' then return 0; end if;")))).toEqual([
      `rule 2e: a backslash in '^\\d+$' in ${NAME}`,
    ]);
    expect(rules(sql("select E'a\\'b'"))).toEqual(['2e']);
    expect(rules(sql('select $s$a\\.b$s$'))).toEqual(['2e']);
  });

  it('a backslash in a comment passes', () => {
    expect(findings(sql("-- the pattern was '^\\d+$'\nselect 1 /* \\. */"))).toEqual([]);
  });
});

describe('rule 2f: column definition lists name types with a schema', () => {
  it('as t(…), as (…), t(…) without as, with ordinality and in dynamic SQL', () => {
    const typed = "select t.a from pg_catalog.json_to_record('{}') as t(a int4)";
    expect(findings(sql(typed))).toEqual([`rule 2f: column definition "a int4" in ${NAME}`]);
    expect(rules(sql("select * from f('{}') as (a int4, b pg_catalog.text)"))).toEqual(['2f']);
    expect(findings(sql("select * from f('{}') t(a pg_catalog.int4, b text)"))).toEqual([
      `rule 2f: column definition "b text" in ${NAME}`,
    ]);
    const numbered = "select * from f('{}') with ordinality as t(a int4, n int8)";
    expect(rules(sql(numbered))).toEqual(['2f']);
    expect(rules(fn(body("execute 'select * from f() as t(a int4)';")))).toEqual(['2f']);
  });

  it('an alias that is a keyword after as or ordinality', () => {
    expect(findings(sql("select * from pg_catalog.json_to_record('{}') as first(a int4)"))).toEqual(
      [`rule 2f: column definition "a int4" in ${NAME}`],
    );
    const numbered = "select * from f('{}') with ordinality as key(a int4, n pg_catalog.int8)";
    expect(rules(sql(numbered))).toEqual(['2f']);
    expect(rules(sql("select * from f('{}') with ordinality range(a int4, n int8)"))).toEqual([
      '2f',
    ]);
  });

  it('a window definition is no column definition list', () => {
    const src = [
      'select count(*) over w, max(x) over v from g',
      'window w as (partition by y order by z),',
      '  v as (order by z rows between unbounded preceding and current row)',
    ].join('\n');
    expect(findings(sql(src))).toEqual([]);
  });

  it('alias lists, qualified types and look-alikes pass', () => {
    const src = [
      "select t.a from pg_catalog.json_to_record('{}') as t(a pg_catalog.int4)",
      "union all select a from f('{}') as t(a, b)",
      'union all select count(distinct x) over (partition by y order by z) from g',
      'union all select a from h where (a) in (1, 2) and exists (select 1) and (a is not null)',
    ].join('\n');
    expect(findings(sql(src))).toEqual([]);
    const insert = [
      'with c as (select 1 as a), d as materialized (select 2 as b)',
      'insert into platform.usage_daily as u (tenant_id, day, metric, value)',
      "values (v_tenant, v_day, v_item ->> 'metric', v_value)",
      'on conflict (tenant_id, day, metric) do update set value = excluded.value',
    ].join('\n');
    expect(findings(sql(insert))).toEqual([]);
  });
});

describe('rule 2g: no xmltable( or json_table(, nor a bare type in their kin', () => {
  it('xmltable and json_table', () => {
    expect(findings(sql("select * from xmltable('/a' passing x columns b int4)"))).toEqual([
      `rule 2g: xmltable( in ${NAME}`,
    ]);
    expect(rules(sql("select * from JSON_TABLE(x, '$' columns (b int4))"))).toEqual(['2g']);
  });

  it('the type clauses of xmlserialize and of the JSON constructors', () => {
    expect(rules(sql('select xmlserialize(content x as text)'))).toEqual(['2g']);
    expect(rules(sql("select json_object('a': 1 returning text)"))).toEqual(['2g']);
    expect(findings(sql('select xmlserialize(content x as pg_catalog.text)'))).toEqual([]);
    expect(findings(sql('select json_array(1, 2 returning pg_catalog.jsonb)'))).toEqual([]);
  });
});

describe('rule 2h: no cursor with parameters', () => {
  it('a cursor with parameters', () => {
    const src = 'declare\n  c cursor (p pg_catalog.date) for select p;\nbegin\n  return 1;\nend';
    expect(findings(fn(src))).toEqual([
      `rule 2h: cursor with parameters "cursor (p pg_catalog.date)" in ${NAME}`,
    ]);
  });
});

describe('rule 2i: no statement that defines a type-bearing object', () => {
  it('each statement, in code or in a dynamic SQL string', () => {
    for (const stmt of [
      'create table pg_temp.t (a pg_catalog.int4)',
      'create temp table t (a pg_catalog.int4)',
      'create temporary table t as select 1',
      'create unlogged table t (a pg_catalog.int4)',
      'create type pg_temp.t as (a pg_catalog.int4)',
      'create domain pg_temp.d as pg_catalog.int4',
      'create function pg_temp.f() returns pg_catalog.int4 language sql as $x$ select 1 $x$',
      'create or replace procedure pg_temp.p() language sql as $x$ select 1 $x$',
      'create cast (pg_catalog.text as pg_temp.t) with inout',
      'alter table platform.t add column b pg_catalog.int4',
      'alter table platform.t add b pg_catalog.int4',
      'alter table platform.t alter column b type pg_catalog.int8',
      'alter table platform.t alter b set data type pg_catalog.int8',
      'select 1 into temp table t',
      'create foreign table t (a pg_catalog.int4) server s',
      'alter type pg_temp.t add attribute b pg_catalog.int4',
      'alter type pg_temp.t alter attribute b type pg_catalog.int8',
      'prepare p(pg_catalog.int4) as select $1',
    ]) {
      expect(rules(sql(stmt)), stmt).toContain('2i');
      const dynamic = `execute ${Q}${stmt.replaceAll(Q, Q + Q)}${Q};`;
      expect(findings(fn(body(dynamic))), dynamic).toContainEqual(
        expect.stringMatching(/^rule 2i: .* inside a string literal in /),
      );
    }
  });

  it('a comment inside dynamic SQL hides no cast( and no create table', () => {
    expect(rules(fn(body("execute 'select cast/**/(1 as pg_catalog.text)';")))).toEqual(['2b']);
    const created = "execute 'create/* x */table t (a pg_catalog.int4)';";
    expect(rules(fn(body(created)))).toEqual(['2i']);
  });

  it('row level security and the policy of tenant_fn.protect pass', () => {
    const src = [
      'begin',
      "  execute format('alter table %s enable row level security', tbl);",
      "  execute format('alter table %s force row level security', tbl);",
      '  execute format(',
      "    'create policy tenant_isolation on %s for all to public '",
      "    || 'using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::pg_catalog.uuid) '",
      "    || 'with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::pg_catalog.uuid)',",
      '    tbl);',
      "  execute 'alter table platform.t add constraint c check (a > 0)';",
      'end',
    ].join('\n');
    expect(findings(fn(src))).toEqual([]);
  });
});

describe('rule 2j: no is of (', () => {
  it('is of ( and is not of (', () => {
    expect(findings(sql('select x is of (pg_catalog.int4)'))).toEqual([
      `rule 2j: "is of (" in ${NAME}`,
    ]);
    expect(rules(sql('select x IS NOT OF (pg_catalog.int4)'))).toEqual(['2j']);
  });
});

describe('bodies the rules let through', () => {
  it('a comment that holds ::text or a bare declaration', () => {
    const src = [
      'declare',
      '  /* v_y text; */',
      '  v_x pg_catalog.text; -- was: v_x text',
      'begin',
      "  -- '1'::text, cast(1 as text)",
      '  return 1;',
      'end',
    ].join('\n');
    expect(findings(fn(src))).toEqual([]);
  });

  it('a -- or /* inside a literal starts no comment', () => {
    expect(rules(sql("select '--', 1::int4"))).toEqual(['2a']);
    expect(rules(sql("select '/*', 1::int4, '*/'"))).toEqual(['2a']);
  });

  it("the two bodies of T14R's 1401 break rule 1 only, and nothing with pg_temp last", () => {
    for (const src of [FX_RATES_PUT, FX_RATES_ON]) {
      const f = fn(src, { config: T14R_PATH });
      expect(rules(f)).toEqual(['1']);
      expect(findings({ ...f, config: GOOD_PATH })).toEqual([]);
    }
  });
});

describe('forms of the bodies TSEC1S04 repairs', () => {
  it('usage_add: a backslash, a cast and a declaration', () => {
    const src = [
      'declare',
      '  v_item jsonb;',
      'begin',
      "  v_x := (v_item ->> 'tenantId')::uuid;",
      "  if (v_item ->> 'day') !~ '^\\d{4}$' then",
      "    raise exception 'INVALID_BATCH';",
      '  end if;',
      'end',
    ].join('\n');
    expect(rules(fn(src, { config: T14R_PATH }))).toEqual(['1', '2e', '2a', '2c']);
  });

  it('protect: a cast inside the policy it builds', () => {
    const src = [
      'begin',
      "  execute format('create policy p on %s using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)', tbl);",
      'end',
    ].join('\n');
    expect(findings(fn(src, { definer: false, config: ['search_path=pg_catalog'] }))).toEqual([
      `rule 1: search_path "pg_catalog" does not end with pg_temp in ${NAME}`,
      `rule 2a: ::uuid inside a string literal in ${NAME}`,
    ]);
  });
});
