// Bodies of learned profiles for tests: a good one, a good one of an exact size, and wrong ones of
// many kinds. Every wrong text and every unknown member name holds `MARK`, so that a test can see
// that no refusal repeats one.
import { bodyBytes, type LearnedBody } from '../../../src/intake/learned/format.ts';

export const MARK = 'zzq';

export function goodBody(): LearnedBody {
  return {
    version: 1,
    template: 'crm',
    tables: [
      {
        id: 't1',
        signature: 'a'.repeat(64),
        columnCount: 8,
        typeKey: 'company',
        sourceId: 'company id',
        match: { by: 'field', fieldKey: 'name', also: ['org_no'] },
        fields: [
          {
            fieldKey: 'name',
            from: ['company', 'company name'],
            join: ' ',
            transform: { kind: 'text' },
            onError: 'skip_row',
          },
          {
            fieldKey: 'revenue',
            from: ['revenue'],
            transform: {
              kind: 'money',
              decimal: ',',
              thousands: ' ',
              currencyFrom: 'currency',
            },
            onError: 'skip_value',
          },
          {
            fieldKey: 'employees',
            from: ['employees'],
            transform: { kind: 'number', decimal: '.', thousands: ',' },
            onError: 'skip_value',
          },
          {
            fieldKey: 'founded',
            from: ['founded'],
            transform: { kind: 'date', format: 'yyyy-MM-dd' },
            onError: 'skip_value',
          },
        ],
      },
      {
        id: 't2',
        signature: '0123456789abcdef'.repeat(4),
        columnCount: 6,
        typeKey: 'contact',
        match: { by: 'link' },
        fields: [
          {
            fieldKey: 'first_name',
            from: ['name'],
            transform: { kind: 'name_part', part: 'first' },
            onError: 'skip_value',
          },
          {
            fieldKey: 'company',
            from: ['company'],
            transform: { kind: 'reference', table: 't1', by: { column: 'company name' } },
            onError: 'skip_value',
          },
          {
            fieldKey: 'owner',
            from: ['seller'],
            transform: { kind: 'user', by: 'email' },
            onError: 'skip_value',
          },
          {
            fieldKey: 'newsletter',
            from: ['newsletter'],
            transform: { kind: 'boolean', words: 'yes_no_en' },
            onError: 'skip_value',
          },
          {
            fieldKey: 'tags',
            from: ['tags'],
            transform: { kind: 'multiChoice', separator: ';' },
            onError: 'skip_value',
          },
          {
            fieldKey: 'last_seen',
            from: ['last seen'],
            transform: { kind: 'dateTime', format: "yyyy-MM-dd'T'HH:mm" },
            onError: 'skip_value',
          },
        ],
      },
    ],
  };
}

/** A header of 40 ideographs: 120 bytes, so that few headers fill a large body. */
const WIDE = '中'.repeat(40);

/** A good body whose `bodyBytes` is exactly `bytes`; `bytes` is at least 3,000. */
export function edgeBody(bytes: number): LearnedBody {
  const body = goodBody();
  const fields = body.tables[0]?.fields as LearnedBody['tables'][number]['fields'];
  const padding: string[][] = [];
  const add = () => {
    const from = [WIDE, WIDE, WIDE, WIDE, WIDE];
    padding.push(from);
    fields.push({
      fieldKey: `pad_${padding.length}`,
      from,
      transform: { kind: 'text' },
      onError: 'skip_value',
    });
  };
  add();
  const one = bodyBytes(body) - bodyBytes(goodBody());
  while (bodyBytes(body) + one <= bytes) add();
  // What is left is under one field: a letter more of a header is a byte more.
  let left = bytes - bodyBytes(body);
  for (const from of padding) {
    for (let h = 0; h < from.length && left > 0; h++) {
      const more = Math.min(left, 20);
      from[h] = WIDE + 'a'.repeat(more);
      left -= more;
    }
  }
  if (left !== 0 || bodyBytes(body) !== bytes) throw new Error(`no body of ${bytes} bytes`);
  return body;
}

// biome-ignore lint/suspicious/noExplicitAny: a wrong body is wrong on purpose
type Loose = any;
type Random = (below: number) => number;

/** mulberry32: the same seed gives the same bodies. */
function randomOf(seed: number): Random {
  let state = seed >>> 0;
  return (below) => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t = (t + Math.imul(t ^ (t >>> 7), t | 61)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % below;
  };
}

const pick = <T>(random: Random, items: readonly T[]) => items[random(items.length)] as T;
const word = (random: Random) =>
  MARK + Array.from({ length: 4 + random(6) }, () => pick(random, [...'abcdefgh'])).join('');
const long = (random: Random) => `${word(random)} `.repeat(20);

const table = (body: Loose, t = 0) => body.tables[t];
/** A field of the good body by its transform's kind. */
const fieldOf = (body: Loose, kind: string): Loose =>
  body.tables.flatMap((one: Loose) => one.fields).find((f: Loose) => f.transform.kind === kind);
const transformOf = (body: Loose, kind: string) => fieldOf(body, kind).transform;

/** The five places of a header. */
const PLACES: ((body: Loose, header: string) => void)[] = [
  (body, header) => {
    table(body).sourceId = header;
  },
  (body, header) => {
    table(body).fields[0].from[0] = header;
  },
  (body, header) => {
    transformOf(body, 'money').currencyFrom = header;
  },
  (body, header) => {
    transformOf(body, 'reference').by.column = header;
  },
  (body, header) => {
    table(body, 1).fields[0].from.push(header);
  },
];

const RAW_HEADERS = [`Zzq`, `zzq_name`, `zzq  name`, ` zzq`, `zzq.`, 'zzq\nname', ''];
const DATA_HEADERS = [
  'zzq 070 123 45 67',
  'zzq 12345',
  'zzq 1 2 3 4 5',
  `zzq ${'a'.repeat(58)}`,
  'zzq@example.org',
  'www.zzq.se',
  '2024 01 31',
];

/** Each changes a fresh good body, or gives another value in its place. */
const WRONG: Record<string, (body: Loose, random: Random) => unknown> = {
  extra_member_body: (b, r) => Object.assign(b, { [word(r)]: word(r) }),
  extra_member_source: (b, r) => Object.assign(table(b), { source: word(r) }),
  extra_member_match: (b, r) => {
    Object.assign(table(b).match, { [word(r)]: word(r) });
  },
  extra_member_field: (b, r) => {
    Object.assign(table(b).fields[0], { constant: word(r) });
  },
  extra_member_transform: (b, r) => {
    const kind = pick(r, ['text', 'money', 'number', 'date', 'boolean', 'reference', 'user']);
    Object.assign(transformOf(b, kind), { [word(r)]: word(r) });
  },
  extra_member_by: (b, r) => {
    Object.assign(transformOf(b, 'reference').by, { [word(r)]: word(r) });
  },
  long_template: (b, r) => {
    b.template = long(r);
  },
  long_type_key: (b, r) => {
    table(b).typeKey = long(r);
  },
  long_field_key: (b, r) => {
    table(b).fields[0].fieldKey = long(r);
  },
  long_match_key: (b, r) => {
    table(b).match.fieldKey = long(r);
  },
  long_also: (b, r) => {
    table(b).match.also = [long(r)];
  },
  long_match_by: (b, r) => {
    table(b).match.by = long(r);
  },
  long_join: (b, r) => {
    table(b).fields[0].join = long(r);
  },
  long_on_error: (b, r) => {
    table(b).fields[0].onError = long(r);
  },
  long_kind: (b, r) => {
    table(b).fields[0].transform.kind = long(r);
  },
  long_part: (b, r) => {
    transformOf(b, 'name_part').part = long(r);
  },
  long_decimal: (b, r) => {
    transformOf(b, pick(r, ['money', 'number'])).decimal = long(r);
  },
  long_thousands: (b, r) => {
    transformOf(b, pick(r, ['money', 'number'])).thousands = long(r);
  },
  long_date_format: (b, r) => {
    transformOf(b, 'date').format = `yyyy-MM-dd '${word(r)}'`;
  },
  long_date_time_format: (b, r) => {
    transformOf(b, 'dateTime').format = `yyyy-MM-dd HH:mm '${long(r)}'`;
  },
  long_separator: (b, r) => {
    transformOf(b, 'multiChoice').separator = long(r);
  },
  long_words: (b, r) => {
    transformOf(b, 'boolean').words = long(r);
  },
  long_reference_table: (b, r) => {
    transformOf(b, 'reference').table = long(r);
  },
  long_reference_by: (b, r) => {
    transformOf(b, 'reference').by = long(r);
  },
  long_user_by: (b, r) => {
    transformOf(b, 'user').by = long(r);
  },
  too_many_tables: (b) => {
    b.tables = Array.from({ length: 21 }, (_, i) => ({ ...table(b), id: `t${i + 1}` }));
  },
  no_tables: (b) => {
    b.tables = [];
  },
  too_many_fields: (b) => {
    table(b).fields = Array.from({ length: 201 }, () => table(b).fields[0]);
  },
  too_many_from: (b) => {
    table(b).fields[0].from = Array.from({ length: 6 }, () => 'company');
  },
  too_many_also: (b) => {
    table(b).match.also = Array.from({ length: 6 }, () => 'org_no');
  },
  missing_reference_table: (b, r) => {
    transformOf(b, 'reference').table = `t${3 + r(18)}`;
  },
  raw_header: (b, r) => {
    pick(r, PLACES)(b, pick(r, RAW_HEADERS));
  },
  data_header: (b, r) => {
    pick(r, PLACES)(b, pick(r, DATA_HEADERS));
  },
  bad_key: (b, r) => {
    const bad = pick(r, ['Zzq', '1zzq', 'zzq-a', 'zzq a', `z${'q'.repeat(40)}`]);
    pick(r, [
      () => {
        b.template = bad;
      },
      () => {
        table(b).typeKey = bad;
      },
      () => {
        table(b).fields[0].fieldKey = bad;
      },
    ])();
  },
  bad_signature: (b, r) => {
    table(b).signature = pick(r, ['a'.repeat(63), 'a'.repeat(65), 'A'.repeat(64), `${MARK}`]);
  },
  bad_table_id: (b, r) => {
    table(b, 1).id = pick(r, ['t0', 't21', 't01', 'T2', word(r)]);
  },
  duplicate_table_id: (b) => {
    table(b, 1).id = 't1';
  },
  bad_column_count: (b, r) => {
    table(b).columnCount = pick(r, [0, 2, 501, 3.5, '8', word(r)]);
  },
  wrong_version: (b, r) => {
    b.version = pick(r, [0, 2, '1', word(r), undefined]);
  },
  proto_member: (b, r) => {
    const at = pick(r, [() => b, () => table(b), () => transformOf(b, 'money')])();
    Object.defineProperty(at, '__proto__', {
      value: word(r),
      enumerable: true,
      configurable: true,
      writable: true,
    });
  },
  too_many_bytes: (_, r) => edgeBody(65_537 + r(3)),
  not_an_object: (_, r) => pick(r, [null, undefined, 7, true, word(r), [goodBody()], []]),
};

export const WRONG_KINDS = Object.keys(WRONG);

/** `n` wrong bodies, the kinds in turn, each changed by the seed. */
export function wrongBodies(seed: number, n: number): { kind: string; body: unknown }[] {
  const random = randomOf(seed);
  return Array.from({ length: n }, (_, i) => {
    const kind = WRONG_KINDS[i % WRONG_KINDS.length] as string;
    const change = WRONG[kind] as (body: Loose, random: Random) => unknown;
    const body = goodBody();
    const other = change(body, random);
    // A change in place gives nothing, or the body itself; the last two kinds give another value.
    const replaces = kind === 'too_many_bytes' || kind === 'not_an_object';
    return { kind, body: replaces ? other : body };
  });
}
