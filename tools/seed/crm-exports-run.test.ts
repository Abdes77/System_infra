// KIMP1a (design part 40, M15): every fixture export goes the whole way of a customer's file and
// is held to the targets as soon as its profile exists. `EXPORTS` and the folder of the profiles
// decide which titles there are; the `wiring:` tests prove the run itself with a small profile.
import { describe, expect, it } from 'vitest';
import {
  type Cell,
  detectColumns,
  type PlanField,
  type Profile,
  type ProfileTable,
  planIssues,
  planSchema,
  type Transform,
} from '../../packages/intake/src/index.ts';
import { readSource } from '../../packages/intake-files/src/index.ts';
import { EXPORTS } from '../../templates/crm/intake/fixtures/index.ts';
import type { ExportTable, VendorExport } from '../../templates/crm/intake/fixtures/types.ts';
import {
  crmProfiles,
  crmTargets,
  mappedOf,
  type PlannedExport,
  planExport,
  type RunOptions,
  readExport,
  runExport,
} from './crm-exports-run.ts';
import { type SystemScore, score, TARGETS } from './crm-exports-score.ts';

// ---------- what a plan must hold ----------

/** Header by header what the plan reads: a table is found by a column of its own too. */
function usedColumns({ objects }: PlannedExport): Set<string> {
  const used = new Set<string>();
  for (const object of objects) {
    for (const header of Object.keys(mappedOf(object))) used.add(`${object.source}/${header}`);
    for (const { transform } of object.fields)
      if (transform.kind === 'reference' && transform.by !== 'sourceId')
        used.add(`${transform.object}/${transform.by.column}`);
  }
  return used;
}

/** A plan that cannot be applied, and every column with data that nobody would hear of. */
function planFaults(planned: PlannedExport): string[] {
  const { tables, objects, open } = planned;
  const plan = { version: 1 as const, objects };
  const { error } = planSchema.safeParse(plan);
  const faults = (error?.issues ?? []).map(
    ({ path, message }) => `schema: ${path.join('.')}: ${message}`,
  );
  for (const { level, code, path } of planIssues(plan, { tables, targets: crmTargets() }))
    if (level === 'error') faults.push(`issue: ${path}: ${code}`);
  const used = usedColumns(planned);
  for (const table of tables) {
    const items = open.filter((item) => item.table === table.name);
    if (!objects.some(({ source }) => source === table.name)) {
      if (!items.some(({ kind }) => kind === 'type_unknown')) faults.push(`lost: ${table.name}`);
      continue;
    }
    for (const { name, kind } of detectColumns(table)) {
      const listed = items.some((item) => 'column' in item && item.column === name);
      if (kind !== 'empty' && !listed && !used.has(`${table.name}/${name}`))
        faults.push(`lost: ${table.name}: ${name}`);
    }
  }
  return faults;
}

/** The tables the profile leaves out that became records, or that the plan does not name. */
function leftOutFaults(made: VendorExport, { objects, open }: PlannedExport): string[] {
  return made.tables
    .filter(({ type, profileTable }) => type === null && profileTable !== null)
    .flatMap(({ name }) => [
      ...(objects.some(({ source }) => source === name) ? [`became records: ${name}`] : []),
      ...(open.some(({ table, kind }) => table === name && kind === 'type_unknown')
        ? []
        : [`not in open: ${name}`]),
    ]);
}

async function scoreOf(made: VendorExport, options?: RunOptions): Promise<SystemScore> {
  const [system] = score([made], [await runExport(made, options)]);
  if (!system) throw new Error('no score');
  return system;
}
const missLines = ({ misses }: SystemScore) =>
  misses
    .map(
      ({ table, column, key, row, expected, got }) =>
        `${table}: ${column}: ${key}, row ${row}: expected ${expected}, got ${got}`,
    )
    .join('\n');

// ---------- the exports ----------

// Read before the tests are named: an export with a file no reader knows has no `1a read:`, and
// one that cannot be read has it, with the error.
const READ = await Promise.allSettled(EXPORTS.map((made) => readExport(made)));
const PROFILE_IDS = new Set(crmProfiles().map(({ id }) => id));

describe('the fixture exports', () => {
  EXPORTS.forEach((made, e) => {
    const { id } = made;
    const read = READ[e];
    if (read?.status !== 'fulfilled' || read.value.unread.length === 0) {
      it(`1a read: ${id}`, () => {
        if (read?.status !== 'fulfilled') throw read?.reason;
        expect(read.value.tables).toEqual(
          made.tables.map(({ name, columns, rows }) => ({
            name,
            columns: columns.map(({ header }) => header),
            rows,
          })),
        );
      });
    }
    if (!PROFILE_IDS.has(made.profile)) return;

    it(`1a recognised: ${id}`, async () => {
      const { recognised, wrong } = await scoreOf(made);
      expect({ recognised, wrong }).toEqual({
        recognised: TARGETS.recognised,
        wrong: TARGETS.wrong,
      });
    });
    it(`1a rows: ${id}`, async () => {
      expect((await scoreOf(made)).rows).toBe(TARGETS.rows);
    });
    it(`1a columns: ${id}`, async () => {
      const system = await scoreOf(made);
      expect(system.columns, missLines(system)).toBeGreaterThanOrEqual(TARGETS.columns);
    });
    it(`1a plan: ${id}`, async () => {
      const planned = await planExport(made);
      expect(planned.match?.profileId).toBe(made.profile);
      expect(planFaults(planned)).toEqual([]);
    });
    it(`left out: ${id}`, async () => {
      expect(leftOutFaults(made, await planExport(made))).toEqual([]);
    });
  });
});

// ---------- a small profile ----------

const field = (
  to: string | PlanField['to'],
  column: string,
  transform: Transform = { kind: 'text' },
): PlanField => ({
  to: typeof to === 'string' ? { fieldKey: to } : to,
  from: { column },
  transform,
  onError: 'skip_value',
});
const isNew = (
  key: string,
  type: 'choice' | 'number' | 'dateTime',
  label: string,
): PlanField['to'] => ({
  newField: { key, type, label },
});
const linkTo = (object: string): Transform => ({ kind: 'reference', object, by: 'sourceId' });
const byEmail: Transform = { kind: 'user', by: 'email' };
const groups = (...ids: string[]) => ids.map((id) => [id]);

/** Some columns of three tables that are linked by id, and a fourth table left out. */
const SMALL: ProfileTable[] = [
  {
    id: 'contacts',
    recognise: {
      required: [['record id'], ['surname', 'last name']],
      optional: groups(
        'first name',
        'email',
        'phone number',
        'lifecycle stage',
        'contact owner',
        'last contacted',
        'associated company ids',
      ),
    },
    object: {
      source: 'contacts',
      target: { typeKey: 'contact' },
      sourceId: 'record id',
      match: { by: 'link' },
      fields: [
        field('last_name', 'surname'),
        field('first_name', 'first name'),
        field('email', 'email', { kind: 'email' }),
        field('phone', 'phone number', { kind: 'phone' }),
        field(isNew('lifecycle_stage', 'choice', 'Lifecycle stage'), 'lifecycle stage', {
          kind: 'choice',
          map: {},
          other: 'new',
        }),
        field('owner', 'contact owner', byEmail),
        field({ system: 'ownerId' }, 'contact owner', byEmail),
        // Wall time without a zone: only the workspace's makes it right.
        field(isNew('last_contacted', 'dateTime', 'Last contacted'), 'last contacted', {
          kind: 'dateTime',
          format: 'yyyy-MM-dd HH:mm',
          zone: '',
        }),
        field('company', 'associated company ids', linkTo('companies')),
      ],
    },
  },
  {
    id: 'companies',
    recognise: { required: groups('record id', 'company name', 'industry', 'number of employees') },
    object: {
      source: 'companies',
      target: { typeKey: 'company' },
      sourceId: 'record id',
      match: { by: 'link' },
      fields: [
        field('name', 'company name'),
        field('industry', 'industry', {
          kind: 'choice',
          map: Object.fromEntries(
            [
              'Technology',
              'Finance',
              'Healthcare',
              'Retail',
              'Manufacturing',
              'Education',
              'Other',
            ].map((word) => [word, { optionId: word.toLowerCase() }]),
          ),
          other: 'new',
        }),
        field(isNew('employees', 'number', 'Employees'), 'number of employees', {
          kind: 'number',
          decimal: '.',
        }),
      ],
    },
  },
  {
    id: 'deals',
    recognise: {
      required: groups('record id', 'deal name', 'deal stage'),
      optional: groups('deal probability', 'amount', 'currency'),
    },
    object: {
      source: 'deals',
      target: { typeKey: 'deal' },
      sourceId: 'record id',
      match: { by: 'link' },
      fields: [
        field('name', 'deal name'),
        field('stage', 'deal stage', {
          kind: 'choice',
          map: {
            Qualified: { optionId: 'qualified' },
            Proposal: { optionId: 'proposal' },
            Negotiation: { optionId: 'negotiation' },
          },
          other: 'new',
        }),
        field('amount', 'amount', {
          kind: 'money',
          decimal: '.',
          currency: { column: 'currency' },
        }),
      ],
    },
    // A probability of 1 is a deal that is won and 0 one that is lost.
    override: [{ to: 'stage', by: 'deal probability', map: { 1: 'won', 0: 'lost' } }],
  },
  {
    id: 'tickets',
    recognise: { required: groups('record id', 'ticket name') },
    leaveOut: true,
    reason: 'No records.',
  },
];
const small = (id = 'hubspot'): Profile => ({
  id,
  version: 1,
  system: { name: id, kind: 'crm' },
  tables: structuredClone(SMALL),
});

/** What the small profile fills from each column, by its table. */
const FILLED: Record<string, Record<string, string[]>> = {
  contacts: {
    'Record ID': ['sourceId'],
    'Last name': ['last_name'],
    'First name': ['first_name'],
    Email: ['email'],
    'Phone number': ['phone'],
    'Lifecycle stage': ['lifecycle_stage'],
    'Contact owner': ['owner', 'ownerId'],
    'Last contacted': ['last_contacted'],
    'Associated Company IDs': ['company'],
  },
  companies: {
    'Record ID': ['sourceId'],
    'Company name': ['name'],
    Industry: ['industry'],
    'Number of employees': ['employees'],
  },
  deals: {
    'Record ID': ['sourceId'],
    'Deal name': ['name'],
    'Deal stage': ['stage'],
    'Deal probability': ['stage'],
    Amount: ['amount'],
    Currency: ['currency'],
  },
};

function whole(): VendorExport {
  const made = EXPORTS.find(({ id }) => id === 'hubspot-en');
  if (!made) throw new Error('no export hubspot-en');
  return made;
}
/** The export with the tables the small profile knows, and only their files. */
function known(): VendorExport {
  const made = whole();
  const ids = SMALL.map(({ id }) => id);
  const tables = made.tables.filter(({ profileTable }) => ids.includes(profileTable ?? ''));
  const files = made.files.filter(({ name }) => tables.some(({ file }) => file === name));
  return { ...made, files, tables };
}
function tableOf(made: VendorExport, profileTable: string): ExportTable {
  const table = made.tables.find((one) => one.profileTable === profileTable);
  if (!table) throw new Error(`no table ${profileTable}`);
  return table;
}
const profiles = [small()];

describe('the run', () => {
  it('wiring: the columns a profile names are mapped by their real headers', async () => {
    const made = known();
    const { id, unread, tables } = await runExport(made, { profiles });
    expect({ id, unread }).toEqual({ id: 'hubspot-en', unread: [] });
    for (const [profileTable, filled] of Object.entries(FILLED)) {
      const run = tables.find(({ table }) => table === tableOf(made, profileTable).name);
      expect(run?.got).toEqual({ profile: 'hubspot', profileTable });
      expect(run?.mapped).toMatchObject(filled);
    }
  });

  it('wiring: the values of those columns are right by the scorer', async () => {
    const made = known();
    const system = await scoreOf(made, { profiles });
    expect(system).toMatchObject({ recognised: 1, wrong: 0, rows: 1 });
    const named = system.misses.filter(({ table, column }) =>
      Object.entries(FILLED).some(
        ([id, filled]) => tableOf(made, id).name === table && Object.hasOwn(filled, column),
      ),
    );
    expect(named).toEqual([]);
  });

  it('wiring: a table left out is recognised and gives no rows', async () => {
    const made = known();
    const { name } = tableOf(made, 'tickets');
    const { tables } = await runExport(made, { profiles });
    expect(tables.find(({ table }) => table === name)).toEqual({
      table: name,
      got: { profile: 'hubspot', profileTable: 'tickets' },
      mapped: {},
      rows: [],
    });
  });

  it('wiring: the plan is sound and names what it leaves', async () => {
    // Of the whole export the rules plan the tables that the small profile does not know.
    expect(planFaults(await planExport(whole(), { profiles }))).toEqual([]);
    const made = known();
    const planned = await planExport(made, { profiles });
    expect(planFaults(planned)).toEqual([]);
    expect(leftOutFaults(made, planned)).toEqual([]);

    // The two checks find what is wrong.
    const { name } = tableOf(made, 'tickets');
    const silent = { ...planned, open: [] };
    const told = planned.open.flatMap((item) =>
      item.kind === 'type_unknown'
        ? [`lost: ${item.table}`]
        : item.kind === 'date_order' // a column in use
          ? []
          : [`lost: ${item.table}: ${item.column}`],
    );
    expect(told.length).toBeGreaterThan(1);
    expect(planFaults(silent)).toEqual(told);
    expect(leftOutFaults(made, silent)).toEqual([`not in open: ${name}`]);
    const [object] = planned.objects;
    if (!object) throw new Error('no object');
    const objects = [...planned.objects, { ...object, source: name }];
    expect(leftOutFaults(made, { ...planned, objects })).toEqual([`became records: ${name}`]);
    expect(planFaults({ ...planned, objects: [object, object] }).join()).toContain(
      'duplicate_source',
    );
  });

  it.each(['all.zip', 'All.VCF'])(
    'wiring: a file no reader knows goes in by the tables of the generator: %s',
    async (file) => {
      const made = known();
      const bundled: VendorExport = {
        ...made,
        files: [{ name: file, content: new Uint8Array([1]) }],
        tables: made.tables.map((table) => ({ ...table, file })),
      };
      const read: RunOptions['read'] = async () => ({ ok: false, code: 'unknown_format' });
      const run = await runExport(bundled, { profiles, read });
      expect(run.unread).toEqual([file]);
      expect(run.tables).toEqual((await runExport(made, { profiles })).tables);
    },
  );

  it('wiring: any other file that cannot be read is an exception with the code', async () => {
    const made = { ...known(), files: [{ name: 'none.csv', content: new Uint8Array() }] };
    await expect(runExport(made, { profiles })).rejects.toThrow('hubspot-en: none.csv: empty');
    const refusing =
      (code: 'unknown_format' | 'corrupt'): RunOptions['read'] =>
      async () => ({ ok: false, code, detail: 'why' });
    await expect(runExport(made, { profiles, read: refusing('unknown_format') })).rejects.toThrow(
      'none.csv: unknown_format (why)',
    );
    const zip = { ...made, files: [{ name: 'all.zip', content: new Uint8Array() }] };
    await expect(runExport(zip, { profiles, read: refusing('corrupt') })).rejects.toThrow(
      'all.zip: corrupt (why)',
    );
  });

  it('wiring: an exception in one row is that row lost and no other', async () => {
    const made = known();
    const { name, columns } = tableOf(made, 'contacts');
    // A reader that hands on a number where only text may be.
    const read: RunOptions['read'] = async (input) => {
      const result = await readSource(input);
      const row = result.ok && result.bundle.tables.find((table) => table.name === name)?.rows[4];
      if (row) row[columns.findIndex(({ header }) => header === 'First name')] = 7 as never as Cell;
      return result;
    };
    const run = await runExport(made, { profiles, read });
    const rows = run.tables.find(({ table }) => table === name)?.rows ?? [];
    expect(rows.flatMap((row, r) => ('exception' in row ? [r] : []))).toEqual([4]);
    const { counts } = await scoreOf(made, { profiles, read });
    const { counts: before } = await scoreOf(made, { profiles });
    expect(counts.rows).toEqual({ right: before.rows.of - 1, of: before.rows.of });
  });

  it('wiring: a profile that names another system shows in wrong', async () => {
    const system = await scoreOf(known(), { profiles: [small('other')] });
    expect(system).toMatchObject({ system: 'hubspot', recognised: 0, wrong: SMALL.length });
  });

  it('wiring: without a profile nothing is recognised and no row comes', async () => {
    const { tables } = await runExport(known(), { profiles: [] });
    expect(tables).toHaveLength(SMALL.length);
    for (const { got, mapped, rows } of tables)
      expect({ got, mapped, rows }).toEqual({ got: null, mapped: {}, rows: [] });
  });
});
