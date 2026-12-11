// A fake `PrintCtx` for the print block tests: record types, records, formulas, labels and
// catalog texts come from maps; values are formatted with `formatValue`. The report tests add
// totals, record types, people and a time zone of their own.
import type { ResolvedField, ResolvedRecordType } from '@erp/config';
import type { Scope } from '@erp/records/expr';
import type { RecordRow } from '@erp/records/model';
import { registerPrintBlocks } from '../../src/blocks/index.ts';
import { formatValue } from '../../src/format.ts';
import type { ImageData } from '../../src/model.ts';
import {
  createPrintRegistry,
  type PrintCtx,
  type PrintImageRef,
  type PrintListNeed,
  type PrintTotalsNeed,
  type PrintTotalsResult,
  type PrintWalk,
} from '../../src/walk.ts';

export const INVOICE = '10000000-0000-4000-8000-000000000001';
export const COMPANY = '10000000-0000-4000-8000-000000000002';
export const COUNTRY = '10000000-0000-4000-8000-000000000003';
/** The line type of `print.lines`: rows that point at an invoice. */
export const LINE = '10000000-0000-4000-8000-000000000004';

export const F = {
  number: '20000000-0000-4000-8000-000000000001',
  total: '20000000-0000-4000-8000-000000000002',
  customer: '20000000-0000-4000-8000-000000000003',
  secret: '20000000-0000-4000-8000-000000000004',
  issued: '20000000-0000-4000-8000-000000000005',
  companyName: '20000000-0000-4000-8000-000000000011',
  country: '20000000-0000-4000-8000-000000000012',
  countryName: '20000000-0000-4000-8000-000000000021',
  lineInvoice: '20000000-0000-4000-8000-000000000031',
  lineText: '20000000-0000-4000-8000-000000000032',
  lineQty: '20000000-0000-4000-8000-000000000033',
  linePrice: '20000000-0000-4000-8000-000000000034',
  /** A field of the line type the person cannot see: not in their resolved type. */
  lineCost: '20000000-0000-4000-8000-000000000035',
  logo: '20000000-0000-4000-8000-000000000041',
} as const;

export const INV1 = '30000000-0000-4000-8000-000000000001';
export const ACME = '30000000-0000-4000-8000-000000000002';
export const NL = '30000000-0000-4000-8000-000000000003';

const access = {
  read: { allow: true },
  create: { allow: true },
  update: { allow: true },
  delete: { allow: true },
} as unknown as ResolvedRecordType['access'];

function field(
  id: string,
  typeId: string,
  type: ResolvedField['type'],
  name: Record<string, string>,
  more: Partial<ResolvedField> = {},
): ResolvedField {
  return { id, key: `f_${id.slice(-2)}`, typeId, type, name, order: 0, readonly: false, ...more };
}

function recordType(id: string, name: string, fields: ResolvedField[]): ResolvedRecordType {
  return {
    id,
    key: name.toLowerCase(),
    name: { en: name },
    pluralName: { en: `${name}s` },
    storage: 'json',
    fields,
    access,
  };
}

export const RECORD_TYPES: ResolvedRecordType[] = [
  recordType(INVOICE, 'Invoice', [
    field(F.number, INVOICE, 'text', { en: 'Number', nl: 'Nummer' }),
    field(F.total, INVOICE, 'money', { en: 'Total' }),
    field(F.customer, INVOICE, 'reference', { en: 'Customer' }, { targetTypeId: COMPANY }),
    field(F.secret, INVOICE, 'text', { en: 'Margin' }),
    field(F.issued, INVOICE, 'date', { en: 'Issued' }),
  ]),
  recordType(COMPANY, 'Company', [
    field(F.companyName, COMPANY, 'text', { en: 'Company name' }),
    field(F.country, COMPANY, 'reference', { en: 'Country' }, { targetTypeId: COUNTRY }),
  ]),
  recordType(COUNTRY, 'Country', [field(F.countryName, COUNTRY, 'text', { en: 'Country name' })]),
  recordType(LINE, 'Line', [
    field(F.lineInvoice, LINE, 'reference', { en: 'Invoice' }, { targetTypeId: INVOICE }),
    field(F.lineText, LINE, 'text', { en: 'Description', nl: 'Omschrijving' }),
    field(F.lineQty, LINE, 'number', { en: 'Quantity' }),
    field(F.linePrice, LINE, 'money', { en: 'Price' }),
  ]),
];

export function row(typeId: string, id: string, values: RecordRow['values']): RecordRow {
  return {
    id,
    typeId,
    ownerId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    createdBy: null,
    updatedAt: '2026-01-01T00:00:00.000Z',
    updatedBy: null,
    version: 1,
    values,
  };
}

/** The invoice lacks `secret`: the person cannot see it. */
export const RECORDS: RecordRow[] = [
  row(INVOICE, INV1, {
    [F.number]: 'INV-0042',
    [F.total]: { amount: 12345, currency: 'EUR' },
    [F.customer]: ACME,
    [F.issued]: '2026-03-04',
  }),
  row(COMPANY, ACME, { [F.companyName]: 'Acme B.V.', [F.country]: NL }),
  row(COUNTRY, NL, { [F.countryName]: 'Netherlands' }),
];

/** The scope of a template printing `INV1`: `page.id` and the reserved `page.$typeId`. */
export const SCOPE: Scope = {
  user: { id: 'u1' },
  now: '2026-03-05T10:00:00.000Z',
  page: { id: INV1, $typeId: INVOICE },
};

export interface FakeOptions {
  lang?: string;
  scope?: Scope;
  records?: RecordRow[];
  /** Formula text to its result; a formula not in the map gives `null`. */
  formulas?: Record<string, { text: string; value: unknown }>;
  /**
   * Per-row formula results, by `<row id>:<formula>`; checked before `formulas`, so a list's
   * formula can give each row its own result.
   */
  rowFormulas?: Record<string, { text: string; value: unknown }>;
  /** The rows a list need gives, by its type id; a type not in the map gives `null`. */
  lists?: Record<string, RecordRow[]>;
  /** The data of an image, by `logo` or `<fieldId>:<index>`; missing is a refused image. */
  images?: Record<string, ImageData>;
  labels?: Record<string, string>;
  catalog?: Record<string, string>;
  /** The paper text for an empty value; '' by default. */
  empty?: string;
  /** The answer to a totals need; without it every totals need gives `null`. */
  totals?: (need: PrintTotalsNeed) => PrintTotalsResult | null;
  /** The person's record types; `RECORD_TYPES` by default. */
  recordTypes?: ResolvedRecordType[];
  /** People's names by user id. */
  people?: Record<string, string>;
  /** The person's time zone; `Europe/Amsterdam` by default. */
  timeZone?: string;
}

/** What the fake answered, for the tests that check the calls. */
export interface FakeCalls {
  formulas: { typeId: string; id: string; formula: string }[];
  lists: PrintListNeed[];
  images: PrintImageRef[];
  totals: PrintTotalsNeed[];
}

export function fakeCtx(opts: FakeOptions = {}): PrintCtx & { calls: FakeCalls } {
  const lang = opts.lang ?? 'en';
  const records = opts.records ?? RECORDS;
  const labels = opts.labels ?? { [`${COMPANY}:${ACME}`]: 'Acme B.V.' };
  const catalog = opts.catalog ?? { 'print:pageNumber': 'Page {page} of {pages}' };
  const calls: FakeCalls = { formulas: [], lists: [], images: [], totals: [] };
  const label = (typeId: string, id: string) => labels[`${typeId}:${id}`];
  const person = (userId: string) => opts.people?.[userId];
  const timeZone = opts.timeZone ?? 'Europe/Amsterdam';
  return {
    calls,
    lang,
    timeZone,
    dir: 'ltr',
    scope: opts.scope ?? SCOPE,
    recordTypes: opts.recordTypes ?? RECORD_TYPES,
    record: (typeId, id) => records.find((r) => r.typeId === typeId && r.id === id) ?? null,
    list: (need) => {
      calls.lists.push(need);
      return opts.lists?.[need.typeId] ?? null;
    },
    totals: (need) => {
      calls.totals.push(need);
      return opts.totals ? opts.totals(need) : null;
    },
    label,
    person,
    formula: (typeId, id, formula) => {
      calls.formulas.push({ typeId, id, formula });
      return opts.rowFormulas?.[`${id}:${formula}`] ?? opts.formulas?.[formula] ?? null;
    },
    image: (ref) => {
      calls.images.push(ref);
      const key = ref.kind === 'logo' ? 'logo' : `${ref.fieldId}:${ref.index}`;
      return opts.images?.[key] ?? null;
    },
    t: (key, vars) => {
      let text = catalog[key] ?? key;
      for (const [k, v] of Object.entries(vars ?? {})) text = text.replaceAll(`{${k}}`, String(v));
      return text;
    },
    format: (f, value) =>
      formatValue(f, value, {
        lang,
        timeZone,
        empty: opts.empty ?? '',
        yes: 'Yes',
        no: 'No',
        label,
        person,
      }),
  };
}

/**
 * A walk with every print block of `@erp/print/blocks` and the feature `print.templates` on
 * (with `print.emails` too when `features` says so).
 */
export function printWalk(
  scope: Scope = SCOPE,
  features: readonly string[] = ['print.templates'],
): PrintWalk {
  const registry = createPrintRegistry();
  registerPrintBlocks(registry);
  return { registry, features, scope };
}
