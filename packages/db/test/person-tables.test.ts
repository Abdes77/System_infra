// The list of places where a person is (T12IS02, docs/design/part-12-t12i.md, section 6): in every
// tenant database of this run (`main`, and `b` under `pnpm test:split`), every table of schema
// `tenant` has an entry in `PERSON_TABLES`, and every entry has a table. Tables and their columns
// are read from the catalog, never written here.
import { withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import {
  PERSON_ELSEWHERE,
  PERSON_TABLES,
  type PersonCatalogTable,
  type PersonEntry,
  personEntryIssues,
  personPlaceKeys,
  personTableIssues,
  restoredPlaceKeys,
} from '../src/person-tables.ts';
import { TENANT_TABLES } from '../src/tenant-tables.ts';
import { tenantDatabases } from '../src/testing.ts';

// A column can hold text unless its type is one of these: a type nobody thought of (`inet`, `citext`,
// an own domain) then asks for a reason instead of passing in silence.
const TABLES = `
  select c.relname::text as name,
         coalesce(array_agg(a.attname::text order by a.attnum) filter (
           where a.atttypid <> all (array['uuid', 'uuid[]', 'bool', 'int2', 'int4', 'int8', 'int4[]',
                                          'int8[]', 'numeric', 'float4', 'float8', 'date', 'time',
                                          'timestamp', 'timestamptz', 'interval']::regtype[])),
           '{}') as "textColumns"
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
   where n.nspname = 'tenant' and c.relkind in ('r', 'p') and not c.relispartition
   group by c.relname
   order by c.relname`;

describe('PERSON_TABLES matches the catalog', () => {
  for (const db of tenantDatabases()) {
    it(`every table of schema tenant in database ${db.id} has an entry, every entry a table`, async () => {
      const tables = await withConn('migrator', db.target, (c) =>
        c.query<PersonCatalogTable>(TABLES),
      );
      expect(tables.length, db.id).toBeGreaterThan(0);
      // The columns are read: a list that came back empty would ask for no reason.
      expect(tables.find((t) => t.name === 'comments')?.textColumns, db.id).toContain('body');
      const issues = personTableIssues(tables, PERSON_TABLES);
      expect(issues, `${db.id}:\n${issues.join('\n')}`).toEqual([]);
    });
  }
});

describe('the address of a member in a connected account', () => {
  // Both look like settings of the workspace, and both can be somebody's own address: the calendar
  // id of Google (server/src/schedule/calendars/provider.ts) and the account an import reads
  // (`account` of server/src/intake/sources/microsoft_contacts.ts).
  it.each([
    ['schedule_calendars', 'place:calendar'],
    ['intake_projects', 'place:imports'],
  ])('%s is emptied by %s', (table, rule) => {
    expect(PERSON_TABLES[table]?.member).toBe(rule);
  });
});

describe('PERSON_ELSEWHERE', () => {
  it('has a known rule everywhere, and a reason where one is asked', () => {
    const issues = Object.entries(PERSON_ELSEWHERE).flatMap(([name, entry]) =>
      // Outside the tenant tables every `ids` says what the text is.
      personEntryIssues(name, entry, { stays: true, textColumns: ['the place'] }),
    );
    expect(issues).toEqual([]);
  });

  it('names only tables that exist', async () => {
    const found = new Set<string>();
    for (const target of ['platform', ...tenantDatabases().map((db) => db.target)] as const) {
      const rows = await withConn('migrator', target, (c) =>
        c.query<{ name: string }>(
          `select n.nspname || '.' || c.relname as name
             from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where c.relkind in ('r', 'p')`,
        ),
      );
      for (const { name } of rows) found.add(name);
    }
    const named = Object.keys(PERSON_ELSEWHERE).filter((key) => key.includes('.'));
    expect(named.length).toBeGreaterThan(0);
    expect(named.filter((name) => !found.has(name))).toEqual([]);
  });

  // No check can tell a table with somebody in it from one without, but an address has its column.
  it('names every table of the platform and the sign-in with a column for an e-mail address', async () => {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query<{ name: string }>(
        `select distinct n.nspname || '.' || c.relname as name
           from pg_attribute a join pg_class c on c.oid = a.attrelid
                join pg_namespace n on n.oid = c.relnamespace
          where n.nspname in ('platform', 'auth') and c.relkind in ('r', 'p')
            and a.attname in ('email', 'email_hash') and not a.attisdropped
          order by 1`,
      ),
    );
    const names = rows.map(({ name }) => name);
    expect(names).toContain('platform.site_reports');
    expect(names.filter((name) => !Object.hasOwn(PERSON_ELSEWHERE, name))).toEqual([]);
  });

  it('names no tenant table: those stand in PERSON_TABLES', () => {
    const tenant = Object.keys(PERSON_ELSEWHERE).filter((key) => key.startsWith('tenant.'));
    expect(tenant).toEqual([]);
  });
});

describe('personTableIssues', () => {
  const entries: Record<string, PersonEntry<string>> = {
    a: { subject: 'none', member: 'none' },
    b: { subject: 'place:files', member: 'ids', why: 'uploaded_by is an id' },
  };
  const a = { name: 'a', textColumns: ['title'] };
  const b = { name: 'b', textColumns: ['name'] };

  it('reports nothing when catalog and list match', () => {
    expect(personTableIssues([a, b], entries)).toEqual([]);
  });

  it('reports a table without an entry with its name, the line to add, the file and the rules', () => {
    const issues = personTableIssues(
      [a, b, { name: 'new_table', textColumns: ['title', 'note'] }],
      entries,
    );
    expect(issues).toHaveLength(1);
    for (const part of [
      'tenant.new_table: no entry in PERSON_TABLES',
      'packages/db/src/person-tables.ts',
      "\n  new_table: { subject: 'none', member: 'none' },\n",
      'Columns that can hold text: title, note.',
      ...['none (', 'ids (', 'follows (', 'law (', 'expires:<days> (', 'place:<key> ('],
      'module:<key> (',
      'docs/HOWTO.md',
    ]) {
      expect(issues[0]).toContain(part);
    }
  });

  it('reports an entry without a table, by name', () => {
    const issues = personTableIssues([a], entries);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain('tenant.b: entry in PERSON_TABLES without a table');
  });

  it.each([
    'expires',
    'expires:0',
    'expires:1.5',
    'expires:-3',
    'expires:soon',
    'place:',
    'module:Sites',
    'stays',
    'keep',
    '',
  ])('refuses the rule "%s" on a tenant table', (rule) => {
    for (const entry of [
      { subject: rule, member: 'none', why: 'x' },
      { subject: 'none', member: rule, why: 'x' },
    ]) {
      const issues = personTableIssues([a], { a: entry });
      expect(issues).toHaveLength(1);
      expect(issues[0]).toContain(`unknown rule "${rule}"`);
    }
  });

  it.each(['law', 'expires:14', 'ids'])('asks %s for a reason, of either side', (rule) => {
    for (const entry of [
      { subject: rule, member: 'none' },
      { subject: 'none', member: rule },
      { subject: 'none', member: rule, why: '  ' },
    ]) {
      const issues = personTableIssues([a], { a: entry });
      expect(issues).toHaveLength(1);
      expect(issues[0]).toContain('tenant.a: add a `why`');
      if (rule === 'ids') expect(issues[0]).toContain('title');
    }
  });

  it('asks ids for no reason on a table without text', () => {
    const entry = { subject: 'ids', member: 'ids' };
    expect(personTableIssues([{ name: 'a', textColumns: [] }], { a: entry })).toEqual([]);
  });
});

describe('the keys that must be served', () => {
  it('are these for a subject and these for a member', () => {
    expect(personPlaceKeys('subject')).toEqual([
      'module:sites',
      'place:assistant',
      'place:calendar',
      'place:comments',
      'place:files',
      'place:imports',
      'place:inbox',
      'place:mail',
      'place:notices',
      'place:payments',
      'place:portal',
      'place:prints',
      'place:workflows',
    ]);
    expect(personPlaceKeys('member')).toEqual([
      'module:members',
      'module:personal',
      'place:assistant',
      'place:calendar',
      'place:devices',
      'place:experiments',
      'place:imports',
      'place:mail',
      'place:notices',
      'place:signin',
    ]);
  });

  it('without a side are both, each once', () => {
    const both = [...personPlaceKeys('subject'), ...personPlaceKeys('member')];
    expect(personPlaceKeys()).toEqual([...new Set(both)].sort());
  });

  it('after a restore are those with a table a restore brings back', () => {
    expect(restoredPlaceKeys()).toEqual([
      'module:members',
      'module:personal',
      'place:calendar',
      'place:comments',
      'place:files',
      'place:imports',
      'place:inbox',
      'place:notices',
      'place:prints',
      'place:workflows',
    ]);
    // `place:mail` has tables of kind `keep` alone, which no restore rewinds.
    expect(TENANT_TABLES.email_messages?.restore).toBe('keep');
  });
});
