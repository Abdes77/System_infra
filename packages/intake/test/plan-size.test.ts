// Who pays when a plan is too large (TIMPAS08C1, Q40.64; it adds to O10 of propose.test.ts): the table
// that takes the most, never an ordinary one beside it, and whatever is cut is in `open`. Every plan
// here is held against `planSchema`, `planIssues` and the limit of bytes.
import { describe, expect, it } from 'vitest';
import {
  type ColumnProfile,
  detectColumns,
  type IntakePlan,
  loadDictionary,
  type OpenItem,
  type ProposeHints,
  planIssues,
  planSchema,
  proposePlan,
  type SourceTable,
  type TargetField,
  type TargetType,
} from '../src/index.ts';

const dictionary = loadDictionary(['en', 'sv']);
const HINTS: ProposeHints = { defaultCountry: 'SE', defaultCurrency: 'SEK' };
/** The most bytes of a plan as JSON. */
const LIMIT = 524_288;
const MAX_NAME = 10_000;

type Cells = (string | null)[];

function field(
  key: string,
  type: TargetField['type'],
  extra: Partial<TargetField> = {},
): TargetField {
  return { key, labels: [], type, required: false, writable: true, indexed: false, ...extra };
}
const target = (key: string, fields: TargetField[]): TargetType => ({ key, labels: [], fields });
const many = <T>(count: number, make: (n: number) => T) =>
  Array.from({ length: count }, (_, n) => make(n));

/** A table from its columns, all of one length. */
function table(name: string, columns: Record<string, Cells>): SourceTable {
  const cells = Object.values(columns);
  return {
    name,
    columns: Object.keys(columns),
    rows: (cells[0] ?? []).map((_, r) => cells.map((column) => column[r] ?? null)),
  };
}

/** A header with blanks after it, this many signs long. */
const padded = (header: string, length: number) => header.padEnd(length);

const bytesOf = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

/** The answer of the rules, held against everything a plan must pass. */
function propose(
  tables: SourceTable[],
  targets: TargetType[],
  {
    types,
    hints = HINTS,
    kind,
  }: { types?: Record<string, string>; hints?: ProposeHints; kind?: ColumnProfile['kind'] } = {},
): { plan: IntakePlan; open: OpenItem[] } {
  const answer = proposePlan({
    tables: tables.map((one) => ({
      table: one,
      profiles: detectColumns(one).map((profile) => (kind ? { ...profile, kind } : profile)),
    })),
    targets,
    dictionary,
    hints,
    ...(types && { types }),
  });
  const read = planSchema.safeParse(answer.plan);
  expect(read.success).toBe(true);
  const issues = planIssues(answer.plan, { tables, targets });
  expect(issues.filter(({ level }) => level === 'error')).toEqual([]);
  expect(bytesOf(answer.plan)).toBeLessThanOrEqual(LIMIT);
  expectNothingSilent(tables, answer);
  return answer;
}

/** Every table and every column with data is used by the plan or is in `open`, never neither. */
function expectNothingSilent(
  tables: SourceTable[],
  { plan, open }: { plan: IntakePlan; open: OpenItem[] },
): void {
  const objects = new Map(plan.objects.map((object) => [object.source, object]));
  const silent = tables.flatMap(({ name, columns, rows }): string[] => {
    const items = open.filter((item) => item.table === name);
    const object = objects.get(name);
    if (object === undefined) {
      return items.length === 1 && items[0]?.kind === 'type_unknown' ? [] : [name.slice(0, 40)];
    }
    const used = new Set([object.sourceId]);
    for (const { from, transform } of object.fields) {
      if ('column' in from) used.add(from.column);
      if (transform.kind === 'money' && 'column' in transform.currency) {
        used.add(transform.currency.column);
      }
    }
    const asked = new Set(items.flatMap((item) => ('column' in item ? [item.column] : [])));
    return columns
      .filter((column, c) => rows.some((row) => row[c]) && !used.has(column) && !asked.has(column))
      .map((column) => `${name}: ${column.slice(0, 40)}`);
  });
  expect(silent).toEqual([]);
}

const objectOf = (plan: IntakePlan, source: string) =>
  plan.objects.find((object) => object.source === source);
/** The keys that the object of a table fills. */
const keysOf = (plan: IntakePlan, source: string) =>
  objectOf(plan, source)?.fields.map(({ to }) => ('fieldKey' in to ? to.fieldKey : 'other'));
/** The open columns of a table with their kind. */
const openOf = (open: OpenItem[], source: string) =>
  open.flatMap((item) =>
    item.table === source ? [[item.kind, 'column' in item ? item.column : null]] : [],
  );
const unmatched = (columns: string[]) => columns.map((column) => ['column_unmatched', column]);

const CONTACT = target('contact', [
  field('email', 'email', { labels: ['Email'] }),
  field('firstName', 'text', { labels: ['First name'] }),
  field('lastName', 'text', { labels: ['Last name'] }),
  field('phone', 'phone', { labels: ['Phone'] }),
]);
const CONTACT_KEYS = ['email', 'firstName', 'lastName', 'phone'];

/** A list of people; its first three headers are made this long. */
function people(name: string, length = 0): SourceTable {
  const [email, first, last] = ['Email', 'First name', 'Last name'].map((header) =>
    padded(header, length),
  ) as [string, string, string];
  return table(name, {
    [email]: ['a@example.com', 'b@example.com'],
    [first]: ['Anna', 'Bo'],
    [last]: ['Ek', 'Alm'],
    Phone: ['+46701234567', '+46701234568'],
  });
}

/** An ordinary table and its type: `count` text fields under short names. */
const PLAIN = target(
  'plain',
  many(5, (n) => field(`plain_${n}`, 'text')),
);
const PLAIN_KEYS = PLAIN.fields.map(({ key }) => key);
const plain = (name: string) =>
  table(name, Object.fromEntries(PLAIN_KEYS.map((key) => [key, ['x', 'y']])));

describe('plan size: a header that is too long', () => {
  it.each([100_000, 60_000])(
    'plan size: headers of %i signs in two tables cost a third one nothing',
    (length) => {
      const tables = [people('A', length), people('B', length), people('C')];
      const { plan, open } = propose(tables, [CONTACT]);
      expect(keysOf(plan, 'C')).toEqual(CONTACT_KEYS);
      expect(openOf(open, 'C')).toEqual([]);
      for (const source of ['A', 'B']) {
        const headers = tables[0]?.columns.slice(0, 3) ?? [];
        expect(keysOf(plan, source)).toEqual(['phone']);
        expect(openOf(open, source)).toEqual(unmatched(headers));
      }
      expect(open).toHaveLength(6);
      expect(bytesOf(plan)).toBeLessThan(2000);
    },
  );

  it('plan size: a header of 10,000 signs is a name, one of 10,001 is none', () => {
    const allowed = people('A', MAX_NAME);
    const { plan, open } = propose([allowed], [CONTACT]);
    expect(keysOf(plan, 'A')).toEqual(CONTACT_KEYS);
    expect(objectOf(plan, 'A')?.fields[0]?.from).toEqual({ column: allowed.columns[0] });
    expect(open).toEqual([]);

    const over = people('A', MAX_NAME + 1);
    const cut = propose([over], [CONTACT]);
    expect(keysOf(cut.plan, 'A')).toEqual(['phone']);
    expect(openOf(cut.open, 'A')).toEqual(unmatched(over.columns.slice(0, 3)));
  });

  it('plan size: long headers that differ only at their end are two', () => {
    const [here, other] = ['one', 'two'].map((end) => `${'long '.repeat(100)}${end}`) as [
      string,
      string,
    ];
    const type = target('thing', [field('first', 'text', { labels: [here] })]);
    const types = { A: 'thing', B: 'thing' };
    const source = (name: string) => table(name, { [other]: ['x', 'y'], [here]: ['x', 'y'] });
    const { plan, open } = propose([source('A'), source('B')], [type], { types });
    for (const name of ['A', 'B']) {
      expect(objectOf(plan, name)?.fields.map(({ from }) => from)).toEqual([{ column: here }]);
      expect(openOf(open, name)).toEqual(unmatched([other]));
    }
  });

  it('plan size: it makes no new field, and takes no field from another column', () => {
    const [over, allowed] = [padded('Shoe size', MAX_NAME + 1), padded('Hat size', MAX_NAME)];
    const long = padded('Email', MAX_NAME + 1);
    const cells = ['a@example.com', 'b@example.com'];
    const source = table('A', {
      [over]: ['big', 'small'],
      [allowed]: ['x', 'y'],
      [long]: cells,
      Email: cells,
    });
    const { plan, open } = propose([source], [CONTACT], {
      types: { A: 'contact' },
      hints: { ...HINTS, allowNewFields: true },
    });
    expect(objectOf(plan, 'A')?.fields.map(({ from }) => from)).toEqual([
      { column: allowed },
      { column: 'Email' },
    ]);
    expect(openOf(open, 'A')).toEqual(unmatched([over, long]));
  });

  it('plan size: it is no source id', () => {
    const ids = ['c-1', 'c-2'];
    const things = (header: string) => table('A', { [header]: ids, plain_0: ['x', 'y'] });
    const types = { A: 'plain' };
    const allowed = padded('Record ID', MAX_NAME);
    const named = propose([things(allowed)], [PLAIN], { types });
    expect(objectOf(named.plan, 'A')?.sourceId).toBe(allowed);

    const over = padded('Record ID', MAX_NAME + 1);
    const { plan, open } = propose([things(over)], [PLAIN], { types });
    expect(objectOf(plan, 'A')).not.toHaveProperty('sourceId');
    expect(openOf(open, 'A')).toEqual(unmatched([over]));
  });

  it('plan size: it is no currency column, and its amounts are not read as kronor', () => {
    const deals = target('deal', [field('price', 'money', { labels: ['Price'] })]);
    const priced = (header: string) =>
      table('A', { Price: ['100', '100', '250.50'], [header]: ['EUR', 'EUR', 'EUR'] });
    const types = { A: 'deal' };
    const allowed = padded('Currency', MAX_NAME);
    const named = propose([priced(allowed)], [deals], { types });
    expect(objectOf(named.plan, 'A')?.fields[0]?.transform).toMatchObject({
      currency: { column: allowed },
    });

    const over = padded('Currency', MAX_NAME + 1);
    const { plan, open } = propose([priced(over)], [deals], { types });
    expect(keysOf(plan, 'A')).toEqual([]);
    expect(openOf(open, 'A')).toEqual(unmatched(['Price', over]));

    // Beside an ordinary currency column it does no harm.
    const both = table('A', {
      ...{ Price: ['100', '250.50'], Currency: ['SEK', 'EUR'] },
      [over]: ['x', 'y'],
    });
    const beside = propose([both], [deals], { types });
    expect(objectOf(beside.plan, 'A')?.fields[0]?.transform).toMatchObject({
      currency: { column: 'Currency' },
    });
  });

  it('plan size: it is not what a reference finds a row by', () => {
    const type = target('order', [
      field('company', 'reference', { referenceTo: 'firm', labels: ['Company'] }),
    ]);
    const firm = target('firm', [field('note', 'text')]);
    const types = { orders: 'order', firms: 'firm' };
    const orders = table('orders', { Company: ['c-1', 'c-2'] });
    // As the id of the other table, and as an ordinary column of it.
    for (const header of ['Record ID', 'Reg']) {
      const firms = (length: number) =>
        table('firms', { [padded(header, length)]: ['c-1', 'c-2'], note: ['x', 'x'] });
      const named = propose([orders, firms(MAX_NAME)], [type, firm], { types });
      expect(keysOf(named.plan, 'orders')).toEqual(['company']);

      const { plan, open } = propose([orders, firms(MAX_NAME + 1)], [type, firm], { types });
      expect(keysOf(plan, 'orders')).toEqual([]);
      expect(openOf(open, 'orders')).toEqual([['reference_unresolved', 'Company']]);
      expect(keysOf(plan, 'firms')).toEqual(['note']);
      expect(openOf(open, 'firms')).toEqual(unmatched([padded(header, MAX_NAME + 1)]));
    }
  });
});

describe('plan size: the largest table pays', () => {
  const WIDE = target(
    'wide',
    many(200, (n) => field(`wide_${n}`, 'text')),
  );
  /** A table with 200 headers of this many signs, each the key of a field. */
  const wide = (name: string, length: number, count = 200) =>
    table(name, Object.fromEntries(many(count, (n) => [padded(`wide_${n}`, length), ['x']])));

  it.each([0, 1, 2])(
    'plan size: a table of long names pays alone, in place %i of the file',
    (place) => {
      const tables = [plain('first'), plain('second')];
      const long = wide('long', MAX_NAME);
      tables.splice(place, 0, long);
      const { plan, open } = propose(tables, [PLAIN, WIDE]);
      for (const source of ['first', 'second']) {
        expect(keysOf(plan, source)).toEqual(PLAIN_KEYS);
        expect(openOf(open, source)).toEqual([]);
      }
      // Its last fields went, and no more of them than needed.
      const kept = keysOf(plan, 'long') ?? [];
      expect(kept).toEqual(WIDE.fields.slice(0, kept.length).map(({ key }) => key));
      expect(openOf(open, 'long')).toEqual(unmatched(long.columns.slice(kept.length)));
      expect(bytesOf(plan) + MAX_NAME).toBeGreaterThan(LIMIT);
    },
  );

  const CHOICES = target('choices', [
    field('small', 'choice'),
    field('large', 'choice'),
    field('larger', 'choice'),
  ]);
  const options = (length: number, count = 2000) =>
    many(count, (n) => `${n} ${'x'.repeat(length)}`);
  const PICK = target('pick', [field('one', 'choice'), field('two', 'choice')]);
  const pick = (name: string) => table(name, { one: options(10, 500), two: options(10, 500) });

  it.each([0, 1, 2])(
    'plan size: a table of large maps pays alone, its largest map first, in place %i of the file',
    (place) => {
      const tables = [pick('first'), pick('second')];
      const large = table('large', { small: options(5), large: options(40), larger: options(60) });
      tables.splice(place, 0, large);
      const { plan, open } = propose(tables, [PICK, CHOICES], { kind: 'choice' });
      for (const source of ['first', 'second']) {
        expect(keysOf(plan, source)).toEqual(['one', 'two']);
        expect(openOf(open, source)).toEqual([]);
      }
      expect(keysOf(plan, 'large')).toEqual(['small', 'large']);
      expect(openOf(open, 'large')).toEqual(unmatched(['larger']));
    },
  );

  it('plan size: a map of an ordinary table stays while a table of names is larger', () => {
    // The largest field of the plan is a map, but its table is not the largest.
    const { plan, open } = propose([wide('long', 5000), pick('maps')], [PICK, WIDE], {
      types: { maps: 'pick', long: 'wide' },
      kind: 'choice',
    });
    expect(keysOf(plan, 'maps')).toEqual(['one', 'two']);
    expect(openOf(open, 'maps')).toEqual([]);
    expect(openOf(open, 'long').length).toBeGreaterThan(50);
    expect(keysOf(plan, 'long')?.length).toBeGreaterThan(50);
  });

  it('plan size: a sign that JSON writes as two counts as two', () => {
    const headers = many(60, (n) => `${'"'.repeat(9900)}${n}`);
    const type = target(
      'quoted',
      headers.map((header, n) => field(`quoted_${n}`, 'text', { labels: [`Quoted ${n}`, header] })),
    );
    const source = table('A', Object.fromEntries(headers.map((header) => [header, ['x']])));
    const { plan, open } = propose([source], [type], {
      types: { A: 'quoted' },
      hints: { ...HINTS, allowNewFields: true },
    });
    const kept = keysOf(plan, 'A')?.length ?? 0;
    expect(kept).toBeGreaterThan(0);
    expect(openOf(open, 'A')).toEqual(unmatched(headers.slice(kept)));
    expect(bytesOf(plan) + 2 * 9900).toBeGreaterThan(LIMIT);
  });

  it('plan size: of tables of one size the later one pays, and they end about equal', () => {
    // 97 of these names fit.
    const equal = ['t-1', 't-2', 't-3'].map((name) => wide(name, 5300, 60));
    const { plan, open } = propose(equal, [WIDE]);
    expect(plan.objects.map(({ fields }) => fields.length)).toEqual([33, 32, 32]);
    expect(open).toHaveLength(3 * 60 - 97);
  });
});

describe('plan size: a table whose name is too long', () => {
  const ORDER = target('order', [
    field('company', 'reference', { referenceTo: 'firm', labels: ['Company'] }),
    ...PLAIN.fields,
  ]);
  const FIRM = target('firm', [field('note', 'text')]);
  const orders = (name: string) => {
    const { columns, rows } = plain(name);
    return {
      name,
      columns: ['Company', ...columns],
      rows: rows.map((row, r) => [`c-${r}`, ...row]),
    };
  };
  const firms = (name: string) => table(name, { 'Record ID': ['c-0', 'c-1'], note: ['x', 'x'] });

  // At 300,000 signs the table fits by itself, and not with the reference that repeats its name.
  it.each([600_000, 300_000])(
    'plan size: with %i signs it goes whole, and of a table that refers to it the reference only',
    (length) => {
      const long = firms('n'.repeat(length));
      const types = { [long.name]: 'firm', orders: 'order', plain: 'plain' };
      const lists = [
        [long, orders('orders'), plain('plain')],
        [plain('plain'), orders('orders'), long],
      ];
      for (const tables of lists) {
        const { plan, open } = propose(tables, [ORDER, FIRM, PLAIN], { types });
        expect(plan.objects.map(({ source }) => source)).toEqual(
          tables.filter((one) => one !== long).map(({ name }) => name),
        );
        expect(keysOf(plan, 'plain')).toEqual(PLAIN_KEYS);
        expect(keysOf(plan, 'orders')).toEqual(PLAIN_KEYS);
        expect(openOf(open, 'orders')).toEqual([['reference_unresolved', 'Company']]);
        expect(open).toContainEqual({ kind: 'type_unknown', table: long.name });
        expect(open).toHaveLength(2);
      }
    },
  );

  it('plan size: references that repeat a long name are paid by its table', () => {
    // 30 tables name one of 30,000 signs: each of them alone is an ordinary one.
    const long = firms('n'.repeat(30_000));
    const lists = many(30, (n) => orders(`orders ${n}`));
    const types = Object.fromEntries(lists.map(({ name }) => [name, 'order']));
    const { plan, open } = propose([long, ...lists], [ORDER, FIRM, PLAIN], {
      types: { ...types, [long.name]: 'firm' },
    });
    expect(plan.objects).toHaveLength(30);
    for (const { name } of lists) {
      expect(keysOf(plan, name)).toEqual(PLAIN_KEYS);
      expect(openOf(open, name)).toEqual([['reference_unresolved', 'Company']]);
    }
    expect(open).toHaveLength(31);
  });

  it('plan size: a reference to a table that stays is kept, by its id and by a column', () => {
    const long = table('n'.repeat(600_000), { note: ['x', 'y'] });
    const other = firms('firms');
    const { plan, open } = propose([long, orders('orders'), other], [ORDER, FIRM, PLAIN], {
      types: { [long.name]: 'plain', orders: 'order', firms: 'firm' },
    });
    expect(keysOf(plan, 'orders')).toEqual(['company', ...PLAIN_KEYS]);
    expect(open).toEqual([{ kind: 'type_unknown', table: long.name }]);
  });
});

describe('plan size: nothing goes in silence', () => {
  it('plan size: every column and table that was cut is in open, counted', () => {
    const keys = many(100, (n) => `text ${n}`);
    const types = [
      target(
        'thing',
        keys.map((key) => field(key, 'text')),
      ),
      CONTACT,
    ];
    const long = many(10, (n) =>
      table(`long ${n}`, Object.fromEntries(keys.map((key) => [padded(key, 9000), ['x']]))),
    );
    const name = 'n'.repeat(400_000);
    const tables = [...long, people('people'), { ...people(name) }, people('A', 20_000)];
    const { plan, open } = propose(tables, types);
    const fields = plan.objects.reduce((sum, object) => sum + object.fields.length, 0);
    const columns = open.filter(({ kind }) => kind === 'column_unmatched').length;
    expect(open.filter(({ kind }) => kind === 'type_unknown')).toEqual([
      { kind: 'type_unknown', table: name },
    ]);
    expect(open).toHaveLength(columns + 1);
    expect(fields + columns).toBe(10 * 100 + 4 + 4);
    expect(keysOf(plan, 'people')).toEqual(CONTACT_KEYS);
    expect(keysOf(plan, 'A')).toEqual(['phone']);
  });

  it('plan size: 50 tables of 500 columns with names of 10,000 signs are cut in under 2 s of CPU time', () => {
    const keys = many(500, (n) => `text ${n}`);
    const headers = keys.map((key) => padded(key, MAX_NAME));
    const type = target(
      'thing',
      keys.map((key) => field(key, 'text')),
    );
    const tables = many(50, (n) =>
      table(`t ${n}`, Object.fromEntries(headers.map((h) => [h, ['x']]))),
    );
    const input = {
      tables: tables.map((one) => ({ table: one, profiles: detectColumns(one) })),
      targets: [type],
      dictionary,
      types: Object.fromEntries(tables.map(({ name }) => [name, 'thing'])),
    };
    // CPU time of the process, the best of three rounds: one round of wall time on a shared
    // machine measures the machine.
    const rounds = [1, 2, 3].map(() => {
      const wallStart = performance.now();
      const cpuStart = process.cpuUsage();
      const { plan, open } = proposePlan(input);
      const { user, system } = process.cpuUsage(cpuStart);
      const wall = performance.now() - wallStart;
      expect(bytesOf(plan)).toBeLessThanOrEqual(LIMIT);
      // About 52 names fit, so each table keeps its first.
      const kept = plan.objects.map(({ fields }) => fields.length);
      expect(kept.every((count) => count >= 1)).toBe(true);
      expect(kept.reduce((sum, count) => sum + count, 0) + open.length).toBe(50 * 500);
      return { cpu: (user + system) / 1000, wall };
    });
    const best = Math.min(...rounds.map(({ cpu }) => cpu));
    const each = rounds.map(({ cpu, wall }) => `${Math.round(cpu)} (${Math.round(wall)})`);
    console.log(
      `plan size, 50 tables of 500 long names: CPU ${Math.round(best)} ms, best of ` +
        `${rounds.length}; CPU (wall) of each in ms: ${each.join(', ')}`,
    );
    expect(best).toBeLessThan(2000);
  }, 30_000);
});
