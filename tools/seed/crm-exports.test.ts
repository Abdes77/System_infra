// The fixture exports are sound: checked against themselves and the template only, so that they
// can be the measure of the profiles and of `@erp/intake`. The rules are those of design part 40
// (M15): counts, links, expected values, safe texts. Later exports go through the same rules.
import { readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type {
  Cell,
  IntakeValue,
  RowIssue,
  TargetField,
  TargetType,
} from '../../packages/intake/src/index.ts';
import { EXPORTS, makeExports } from '../../templates/crm/intake/fixtures/index.ts';
import { writtenFiles } from '../../templates/crm/intake/fixtures/make/frame.ts';
import type {
  ExpectedRow,
  ExportTable,
  VendorExport,
} from '../../templates/crm/intake/fixtures/types.ts';
import { NEW_FIELDS, NEW_REFERENCES } from './crm-new-fields.ts';
import { targetsOf } from './template-intake.ts';

const crm = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'templates', 'crm');
const fixtures = join(crm, 'intake', 'fixtures');
const targets = targetsOf(crm);

// ---------- the rules ----------

type FieldType = TargetField['type'];
interface Field {
  type: FieldType;
  required: boolean;
  /** Of the template; a new field has none yet. */
  options: { id: string; labels: string[] }[];
  referenceTo?: string;
}

const MIN_ROWS = 40;
const MIN_ROWS_WITHOUT_RECORDS = 10;
const LONG_NOTE = 2000;

const textOf = (cell: Cell | undefined) => cell?.trim() ?? '';
const isLongText = (key: string, field: Field | undefined) =>
  // An address is put together from its parts: nobody writes 2,000 characters there.
  field?.type === 'longText' && !key.endsWith('address');

/** The fields a row of this type may fill: the template's, the new ones and the owner. */
function fieldsOf(type: string, types: TargetType[]): Map<string, Field> | null {
  const target = types.find(({ key }) => key === type);
  if (!target) return null;
  const fields = new Map<string, Field>([
    ['ownerId', { type: 'user', required: false, options: [] }],
  ]);
  for (const [key, fieldType] of Object.entries(NEW_FIELDS[type] ?? {}))
    fields.set(key, {
      type: fieldType,
      required: false,
      options: [],
      ...(fieldType === 'reference' && { referenceTo: NEW_REFERENCES[type]?.[key] }),
    });
  for (const { key, writable, options = [], ...field } of target.fields)
    if (writable) fields.set(key, { ...field, options });
  return fields;
}

/** What each field type may answer for a cell it cannot read. */
const ISSUES: Partial<Record<FieldType, RowIssue['code'][]>> = {
  text: ['too_long'],
  longText: ['too_long'],
  email: ['invalid_email'],
  phone: ['invalid_phone'],
  url: ['invalid_url'],
  number: ['invalid_number', 'out_of_range'],
  money: ['invalid_money', 'unknown_currency'],
  date: ['invalid_date'],
  dateTime: ['invalid_date'],
  boolean: ['invalid_boolean'],
  choice: ['too_long', 'unknown_option'],
  multiChoice: ['too_long'],
  user: ['invalid_email'],
};

const isDay = (text: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(text) &&
  !Number.isNaN(Date.parse(text)) &&
  new Date(text).toISOString().startsWith(text);
const isInstant = (text: string) =>
  !Number.isNaN(Date.parse(text)) && new Date(text).toISOString() === text;
const isEmail = (text: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text);
const hasExactly = (value: object, ...keys: string[]) =>
  Object.keys(value).sort().join() === keys.sort().join();

/** What is wrong with one option, or null. */
function optionFault(option: unknown, field: Field): string | null {
  if (typeof option !== 'object' || option === null) return 'is not an option';
  if ('optionId' in option && hasExactly(option, 'optionId'))
    return field.options.some(({ id }) => id === option.optionId)
      ? null
      : `the option ${option.optionId} does not exist`;
  if (!('newOption' in option) || !hasExactly(option, 'newOption')) return 'is not an option';
  const word = option.newOption;
  if (typeof word !== 'string' || word === '' || word !== word.trim() || word.length > 200)
    return 'a new option without a fitting word';
  return field.options.some(({ labels }) => labels.includes(word))
    ? `${word} is an option of the template, not a new one`
    : null;
}

/** What is wrong with the form of a value for this field, or null. */
function formFault(value: IntakeValue, field: Field): string | null {
  const wrong = `is no value of a field of type ${field.type}`;
  const when = (fits: boolean) => (fits ? null : wrong);
  const record = typeof value === 'object' && !Array.isArray(value) ? value : null;
  switch (field.type) {
    case 'text':
    case 'longText':
      return when(typeof value === 'string' && value !== '' && value === value.trim());
    case 'email':
      return when(typeof value === 'string' && isEmail(value) && value === value.toLowerCase());
    case 'url':
      return when(
        typeof value === 'string' && /^[a-z][a-z\d+.-]*:\/\/[^\s/]+\.[^\s/]+\S*$/i.test(value),
      );
    case 'phone':
      if (typeof value !== 'string' || !/^\+[1-9]\d{6,14}$/.test(value)) return wrong;
      return isForFiction(value) ? null : `${value} is no number set aside for fiction`;
    case 'number':
      return when(typeof value === 'number' && Number.isFinite(value));
    case 'boolean':
      return when(typeof value === 'boolean');
    case 'date':
      return when(typeof value === 'string' && isDay(value));
    case 'dateTime':
      return when(typeof value === 'string' && isInstant(value));
    case 'money':
      return when(
        record !== null &&
          'amount' in record &&
          hasExactly(record, 'amount', 'currency') &&
          Number.isSafeInteger(record.amount) &&
          /^[A-Z]{3}$/.test(record.currency),
      );
    case 'choice':
      if (!record || !('option' in record) || !hasExactly(record, 'option')) return wrong;
      return optionFault(record.option, field);
    case 'multiChoice': {
      if (!record || !('options' in record) || !hasExactly(record, 'options')) return wrong;
      if (!Array.isArray(record.options) || record.options.length === 0) return wrong;
      const words = record.options.map((option) => JSON.stringify(option));
      if (new Set(words).size !== words.length) return 'names an option twice';
      return record.options.map((option) => optionFault(option, field)).find(Boolean) ?? null;
    }
    case 'reference':
      return when(
        record !== null &&
          'reference' in record &&
          hasExactly(record.reference, 'object', 'key') &&
          record.reference.key !== '' &&
          record.reference.key === record.reference.key.trim(),
      );
    case 'user':
      if (!record || !('user' in record) || !hasExactly(record.user, 'by', 'key')) return wrong;
      if (record.user.by === 'sourceId') return when(textOf(record.user.key) !== '');
      return when(
        record.user.by === 'email' &&
          isEmail(record.user.key) &&
          record.user.key === record.user.key.toLowerCase(),
      );
    default:
      return wrong;
  }
}

/** How a date is written (`y-n-n n:n`), or null for a text that is no date. */
function dateForm(text: string): string | null {
  const day =
    /^(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\p{L}{3,9}\.? \d{1,2}, \d{4}|\d{1,2} \p{L}{3,9}\.? \d{4})/u;
  const time =
    /^(?:[T ]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?: ?[AP]M)?(?:Z| ?[+-]\d{2}:?\d{2})?)?$/i;
  const found = day.exec(text)?.[0];
  if (found === undefined || !time.test(text.slice(found.length))) return null;
  return text
    .replace(/\d+/g, (digits) => (digits.length > 2 ? 'y' : 'n'))
    .replace(/\p{L}{3,}/gu, 'month');
}

/** 555-0100 to 555-0199 with an ordinary area code, and the numbers PTS sets aside in Sweden. */
function isForFiction(number: string): boolean {
  const digits = number.replace(/\D/g, '').replace(/^00/, '');
  const us = /^1?(?:([2-9]\d\d))?55501\d\d$/.exec(digits);
  if (us) return !/^(?:.11|555|8(?:00|33|44|55|66|77|88)|900)$/.test(us[1] ?? '');
  const national = digits.replace(/^(?:460?|0)/, '');
  return /^(?:70174060[5-9]|7017406[1-9]\d|8465004\d\d|3139006\d\d)$/.test(national);
}

const PHONE_HEADER = /phone|mobil|telefon|fax|pager|telex|callback|personsök/i;
/** In running text only what can hardly be anything else is taken for a telephone number. */
const PHONE_IN_TEXT =
  /\+\d[\d\s().-]{7,}\d|\(?\b\d{3}\)?[ .-]\d{3}[ .-]\d{4}\b|\b0\d{1,3}-\d{2,3} \d{2,3} \d{2}\b/g;

const unsafePhones = (text: string, phoneColumn: boolean): string[] =>
  (text.match(phoneColumn ? /[+(]?\d[\d\s().-]*\d/g : PHONE_IN_TEXT) ?? []).filter(
    (found) => found.replace(/\D/g, '').length >= 7 && !isForFiction(found),
  );

const HOSTS = [
  /@([\p{L}\d-]+(?:\.[\p{L}\d-]+)+)/gu,
  /:\/\/([\p{L}\d-]+(?:\.[\p{L}\d-]+)+)/gu,
  /\b(www(?:\.[\p{L}\d-]+)+)/giu,
  /([\p{L}\d-]+(?:\.[\p{L}\d-]+)*\.(?:com|org|net|se|nu|io|co|eu|info|biz|uk|us|de|dk|no|fi|app|dev))(?![\p{L}\d-])/giu,
  /^([\p{L}\d-]+(?:\.[\p{L}\d-]+)*\.\p{L}{2,})$/gu,
];
const unsafeHosts = (text: string): string[] => {
  const found = HOSTS.flatMap((host) => [...text.matchAll(host)].map((match) => match[1] ?? ''));
  return [...new Set(found)].filter(
    (host) => !/(?:^|\.)example(?:\.(?:com|org|net))?$/i.test(host),
  );
};

/** `Record ID`, `Associated Company IDs`, `OwnerId`, `Owner.id`: a column of ids. */
const isIdHeader = (header: string) =>
  /(?:^|[^\p{L}])ids?$/iu.test(header) || /\p{Ll}Ids?$/u.test(header);
const SWITCH_WORDS = new Set(['0', '1', 'true', 'false', 'yes', 'no', 'ja', 'nej', 'on', 'off']);

/**
 * What is wrong with an export; empty when it is sound. Each fault begins with its rule: `rows`,
 * `links`, `expected` or `safe`. A rule is applied only where the export has what it is about.
 */
function exportFaults(made: VendorExport, types: TargetType[]): string[] {
  const faults: string[] = [];
  const records = made.tables.filter(({ type }) => type !== null);
  const names = made.tables.map(({ name }) => name);
  if (new Set(names).size !== names.length) faults.push('rows: two tables of one name');
  if (records.length === 0) faults.push('rows: no table gives records');

  for (const table of made.tables) {
    faults.push(...sizeFaults(made, table), ...safeFaults(table, types));
    if (table.type === null) {
      if (table.columns.some(({ to }) => to !== null))
        faults.push(`expected: ${table.name}: a column fills a field of a table without records`);
      if (table.expected.length > 0)
        faults.push(`expected: ${table.name}: rows are expected of a table without records`);
      continue;
    }
    const fields = fieldsOf(table.type, types);
    if (!fields) {
      faults.push(`expected: ${table.name}: the template has no type ${table.type}`);
      continue;
    }
    faults.push(...columnFaults(table, fields), ...linkFaults(made, table, fields));
    for (let r = 0; r < Math.min(table.rows.length, table.expected.length); r++)
      faults.push(
        ...rowFaults(made, table, fields, r).map(
          (fault) => `expected: ${table.name} row ${r + 1} ${fault}`,
        ),
      );
  }
  if (records.length > 0) faults.push(...varietyFaults(records, types));
  return faults;
}

function sizeFaults(made: VendorExport, table: ExportTable): string[] {
  const { name, file, type, columns, rows, expected } = table;
  const faults: string[] = [];
  const least = type === null ? MIN_ROWS_WITHOUT_RECORDS : MIN_ROWS;
  if (!made.files.some((given) => given.name === file)) faults.push(`its file ${file} is missing`);
  if (file.endsWith('.csv') && basename(file, '.csv') !== name)
    faults.push(`its name is not that of its file ${file}`);
  if (rows.length < least) faults.push(`${rows.length} rows, at least ${least} are wanted`);
  if (type !== null && expected.length !== rows.length)
    faults.push(`${rows.length} rows and ${expected.length} expected rows`);
  if (new Set(columns.map(({ header }) => header)).size !== columns.length)
    faults.push('two columns of one header');
  if (columns.some(({ header }) => header.trim() === '')) faults.push('a column without a header');
  rows.forEach((row, r) => {
    if (row.length !== columns.length)
      faults.push(`row ${r + 1} has ${row.length} cells for ${columns.length} columns`);
  });
  return faults.map((fault) => `rows: ${name}: ${fault}`);
}

/** The columns of a table that gives records. */
function columnFaults(table: ExportTable, fields: Map<string, Field>): string[] {
  const faults: string[] = [];
  const { name, columns, rows } = table;
  if (!columns.some(({ to }) => to === null))
    faults.push(`rows: ${name}: no column that the profile does not list`);
  if (columns.filter(({ to }) => to === 'sourceId').length > 1)
    faults.push(`rows: ${name}: two columns of the row's own id`);
  columns.forEach(({ header, to, own }, c) => {
    if (own && to !== null)
      faults.push(`expected: ${name} ${header}: a column of the customer's own fills a field`);
    const cells = rows.map((row) => textOf(row[c]));
    const filled = cells.filter((cell) => cell !== '');
    const keys = Array.isArray(to) ? to : [];
    const isSwitch =
      keys.some((key) => fields.get(key)?.type === 'boolean') ||
      (filled.length > 0 && filled.every((cell) => SWITCH_WORDS.has(cell.toLowerCase())));
    if (filled.length === cells.length && to !== 'sourceId' && !isIdHeader(header) && !isSwitch)
      faults.push(`rows: ${name} ${header}: no empty cell`);
    if (to !== null && filled.length === 0) faults.push(`rows: ${name} ${header}: no filled cell`);
    if (Array.isArray(to) && to.length === 0)
      faults.push(`expected: ${name} ${header}: names no key, not even null`);
    for (const key of keys)
      if (!fields.has(key)) faults.push(`expected: ${name} ${header}: ${key} is no field`);
    if (keys.some((key) => fields.get(key)?.type === 'user') && !keys.includes('ownerId'))
      faults.push(`expected: ${name} ${header}: an owner without ownerId`);
  });
  return faults;
}

function linkFaults(made: VendorExport, table: ExportTable, fields: Map<string, Field>): string[] {
  const faults: string[] = [];
  const { name, columns, rows, expected } = table;
  const idColumn = columns.findIndex(({ to }) => to === 'sourceId');
  const seen = new Set<string>();
  expected.forEach(({ sourceId, limit }, r) => {
    const cell = idColumn < 0 ? '' : textOf(rows[r]?.[idColumn]);
    if (sourceId !== (cell || null) && r < rows.length)
      faults.push(`row ${r + 1}: the id ${sourceId} is not that of its cell`);
    // One client on two rows has one id: those rows are marked.
    if (sourceId !== null && seen.has(sourceId) && limit !== 'client-rows')
      faults.push(`row ${r + 1}: the id ${sourceId} is there twice`);
    if (sourceId !== null) seen.add(sourceId);
  });

  const referred = (row: ExpectedRow, key: string) => {
    const value = row.values[key];
    return typeof value === 'object' && 'reference' in value ? value.reference : null;
  };
  /** Whether the row referred to is there; null when it may not even be of this table. */
  const points = (row: ExpectedRow, key: string): boolean => {
    const reference = referred(row, key);
    const at = made.tables.find((other) => other.name === reference?.object);
    return at !== undefined && reference !== null && keysOf(at).has(reference.key);
  };
  expected.forEach((row, r) => {
    for (const key of Object.keys(row.values)) {
      const reference = referred(row, key);
      if (!reference) continue;
      const type = made.tables.find((other) => other.name === reference.object)?.type;
      if (!type || type !== fields.get(key)?.referenceTo)
        faults.push(`row ${r + 1} ${key}: ${reference.object} is no table of its records`);
    }
    if (row.limit === 'ids-joined') {
      // Marked with reason: one cell names several rows, each of them there.
      const joined = Object.keys(row.values).some((key) => {
        const reference = referred(row, key);
        const at = made.tables.find((other) => other.name === reference?.object);
        const parts = reference?.key.split(';') ?? [];
        return parts.length > 1 && at && parts.every((part) => keysOf(at).has(part.trim()));
      });
      if (!joined) faults.push(`row ${r + 1}: marked ids-joined, but no cell names several rows`);
      return;
    }
    if (row.limit) return;
    for (const { header, to } of columns) {
      // A cell that may point at several types fills a reference of each: one must be there.
      const keys = Array.isArray(to) ? to.filter((key) => referred(row, key)) : [];
      if (keys.length > 0 && !keys.some((key) => points(row, key)))
        faults.push(
          `row ${r + 1} ${keys.join(', ')}: ${header} points at ${referred(row, keys[0] ?? '')?.key}, which is not there`,
        );
    }
  });
  return faults.map((fault) => `links: ${name} ${fault}`);
}

const KEYS = new WeakMap<ExportTable, Set<string>>();
/** What a link to a row of this table may name: its id, or a cell of a column of names. */
function keysOf(table: ExportTable): Set<string> {
  const known = KEYS.get(table);
  if (known) return known;
  const keys = new Set<string>();
  table.columns.forEach(({ header, to }, c) => {
    if (to === 'sourceId' || (!isIdHeader(header) && /name|namn/i.test(header)))
      for (const row of table.rows) keys.add(textOf(row[c]));
  });
  keys.delete('');
  KEYS.set(table, keys);
  return keys;
}

/** The expected values of one row, beside its cells. */
function rowFaults(
  made: VendorExport,
  { columns, rows, expected }: ExportTable,
  fields: Map<string, Field>,
  r: number,
): string[] {
  const cells = rows[r] ?? [];
  const row = expected[r];
  if (!row) return [];
  const faults: string[] = [];
  const has = (key: string) => Object.hasOwn(row.values, key);
  const issues = row.issues.map(({ to }) => to);

  for (const [key, value] of Object.entries(row.values)) {
    const field = fields.get(key);
    const fault = field ? formFault(value, field) : 'is no field of the template or of NEW_FIELDS';
    if (fault) faults.push(`${key}: ${fault}`);
  }
  for (const { to, code } of row.issues) {
    const field = fields.get(to);
    if (!field) faults.push(`${to}: an issue of what is no field`);
    else if (!ISSUES[field.type]?.includes(code))
      faults.push(`${to}: ${code} is no issue of a field of type ${field.type}`);
    else if (code === 'unknown_option') {
      // Only of a choice of the template, and only of a word that is none of its options.
      const words = columns.flatMap((column, c) =>
        Array.isArray(column.to) && column.to.includes(to) ? [textOf(cells[c])] : [],
      );
      const known = field.options.flatMap(({ labels }) => labels).find((l) => words.includes(l));
      if (field.options.length === 0) faults.push(`${to}: ${code} of a field without options`);
      if (known !== undefined) faults.push(`${to}: ${code}, but ${known} is an option`);
    }
    if (has(to)) faults.push(`${to}: both a value and an issue`);
  }
  if (new Set(issues).size !== issues.length) faults.push('two issues of one key');

  // A key has a value or an issue exactly when a cell that fills it is filled.
  for (const key of fields.keys()) {
    const from = columns.flatMap(({ to }, c) =>
      Array.isArray(to) && to.includes(key) ? [textOf(cells[c])] : [],
    );
    const filled = from.some((cell) => cell !== '');
    const answered = has(key) || issues.includes(key);
    if (answered && !filled) faults.push(`${key}: expected, but no filled cell gives it`);
    // Of several columns that decide one choice one may be filled and decide nothing.
    const mayBeSilent = fields.get(key)?.type === 'choice' && from.length > 1;
    if (filled && !answered && !mayBeSilent)
      faults.push(`${key}: its cell is filled, but nothing is expected of it`);
  }

  const users = [...fields].filter(([key, { type }]) => type === 'user' && key !== 'ownerId');
  for (const [key] of users) {
    if (JSON.stringify(row.values[key]) !== JSON.stringify(row.values.ownerId))
      faults.push(`${key}: not the same person as ownerId`);
    if (issues.includes(key) !== issues.includes('ownerId'))
      faults.push(`${key}: an issue that ownerId has not, or the other way round`);
  }

  const currencyAt = columns.findIndex(({ to }) => to === 'currency');
  const currency =
    textOf(cells[currencyAt]).toUpperCase() || (made.language === 'sv' ? 'SEK' : 'USD');
  for (const [key, value] of Object.entries(row.values))
    if (typeof value === 'object' && 'currency' in value && value.currency !== currency)
      faults.push(`${key}: in ${value.currency}, but the row is in ${currency}`);

  const missing = [...fields].flatMap(([key, { required }]) =>
    required && !has(key) ? [key] : [],
  );
  if (missing.sort().join() !== [...row.missingRequired].sort().join())
    faults.push(`missingRequired: [${row.missingRequired}], but without a value are [${missing}]`);
  return faults;
}

function safeFaults(table: ExportTable, types: TargetType[]): string[] {
  const fields = table.type === null ? null : fieldsOf(table.type, types);
  const isPhone = table.columns.map(
    ({ header, to }) =>
      PHONE_HEADER.test(header) ||
      (Array.isArray(to) && to.some((key) => fields?.get(key)?.type === 'phone')),
  );
  return table.rows.flatMap((row, r) =>
    row.flatMap((cell, c) => {
      const text = cell ?? '';
      const at = `safe: ${table.name} row ${r + 1} ${table.columns[c]?.header}`;
      return [
        ...unsafeHosts(text).map((host) => `${at}: the domain ${host} may be real`),
        ...unsafePhones(text, isPhone[c] === true).map(
          (phone) => `${at}: the number ${phone} may be real`,
        ),
      ];
    }),
  );
}

/** What an export as a whole must have, so that it is worth measuring with. */
function varietyFaults(records: ExportTable[], types: TargetType[]): string[] {
  const faults: string[] = [];
  const columns = records.flatMap((table) => {
    const fields = fieldsOf(table.type ?? '', types);
    return table.columns.map(({ header, to }, c) => ({
      at: `${table.name} ${header}`,
      kinds: Array.isArray(to) ? to.map((key) => fields?.get(key)?.type) : [],
      cells: table.rows.map((row) => textOf(row[c])).filter((cell) => cell !== ''),
    }));
  });
  const expected = records.flatMap((table) => {
    const fields = fieldsOf(table.type ?? '', types);
    return table.expected.map((row) => ({ row, fields }));
  });

  // Dates: each column in one form, and two forms where there are two columns.
  const isDate = (kind: FieldType | undefined) => kind === 'date' || kind === 'dateTime';
  if (columns.some(({ kinds }) => kinds.some(isDate))) {
    const dated = columns.filter(({ kinds, cells }) => {
      const readable = cells.filter((cell) => dateForm(cell) !== null);
      return kinds.some(isDate) || (cells.length > 0 && readable.length >= cells.length * 0.8);
    });
    const forms = new Set<string>();
    for (const { at, cells } of dated) {
      const own = new Set(cells.map(dateForm).filter((form) => form !== null));
      if (own.size !== 1) faults.push(`${at}: dates in ${own.size} forms, wanted is one`);
      for (const form of own) forms.add(form);
    }
    if (dated.length > 1 && forms.size < 2) faults.push('all dates of the export in one form');
  }

  // One cell of each kind that cannot be read.
  const wanted: [name: string, code: RowIssue['code'], kinds: FieldType[]][] = [
    ['e-mail address', 'invalid_email', ['email']],
    ['telephone number', 'invalid_phone', ['phone']],
    ['date', 'invalid_date', ['date', 'dateTime']],
    ['amount', 'invalid_money', ['money']],
  ];
  for (const [name, code, kinds] of wanted) {
    const mapped = columns.some((column) =>
      column.kinds.some((kind) => kind && kinds.includes(kind)),
    );
    const broken = expected.some(({ row, fields }) =>
      row.issues.some((issue) => {
        const kind = fields?.get(issue.to)?.type;
        return issue.code === code && kind !== undefined && kinds.includes(kind);
      }),
    );
    if (mapped && !broken) faults.push(`no ${name} that cannot be read`);
  }

  const texts = (wants: (key: string, field: Field | undefined) => boolean) =>
    expected.flatMap(({ row, fields }) =>
      Object.entries(row.values).flatMap(([key, value]) =>
        typeof value === 'string' && wants(key, fields?.get(key)) ? [value] : [],
      ),
    );
  const notes = texts(isLongText);
  const isLong = (note: string) =>
    note.length > LONG_NOTE && ['\n', '"', ',', ';'].every((sign) => note.includes(sign));
  if (notes.length > 0 && !notes.some(isLong))
    faults.push(`no note over ${LONG_NOTE} characters with line breaks, quotes, commas and ;`);

  if (expected.filter(({ row }) => row.missingRequired.length > 0).length < 2)
    faults.push('fewer than two rows without a required field');

  const short = texts((_, field) => field?.type === 'text').join('\n');
  for (const [name, sign] of [
    ['å', /å/i],
    ['ä', /ä/i],
    ['ö', /ö/i],
    ['an apostrophe', /\p{L}['’]\p{L}/u],
    ['a hyphen', /\p{L}-\p{L}/u],
  ] as const)
    if (!sign.test(short)) faults.push(`no name with ${name}`);

  const links = expected.some(({ row }) =>
    Object.values(row.values).some((value) => typeof value === 'object' && 'reference' in value),
  );
  return [
    ...faults.map((fault) => `rows: ${fault}`),
    ...(records.length > 1 && !links ? ['links: no table points at another'] : []),
  ];
}

// ---------- the exports ----------

const ids = EXPORTS.map(({ id }) => id);

describe('the fixture exports', () => {
  it('have an id each', () => {
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
    expect(readdirSync(join(fixtures, 'files')).sort()).toEqual([...ids].sort());
    const written = ids.map((id) => `${id}.jsonl`);
    expect(readdirSync(join(fixtures, 'expected')).sort()).toEqual(written.sort());
  });

  describe.each(EXPORTS)('$id', (made) => {
    const faults = exportFaults(made, targets);
    it.each(['rows', 'links', 'expected', 'safe'])(`%s: ${made.id}`, (rule) => {
      expect(faults.filter((fault) => fault.startsWith(`${rule}:`))).toEqual([]);
    });

    it(`same bytes: ${made.id}`, () => {
      const again = makeExports().find(({ id }) => id === made.id);
      expect(again).toEqual(made);
      const files = writtenFiles(made);
      for (const { path, content } of files) {
        const committed = readFileSync(join(fixtures, path));
        // Compared as bytes; the answer names the file and not its two thousand lines.
        expect(committed.equals(content), path).toBe(true);
      }
      const names = readdirSync(join(fixtures, 'files', made.id), { recursive: true });
      expect(names.map((name) => `files/${made.id}/${name}`).sort()).toEqual(
        files.flatMap(({ path }) => (path.startsWith('files/') ? [path] : [])).sort(),
      );
    });
  });
});

// ---------- damaged copies ----------

/** The table of a type (or the one without records) in a copy of `hubspot-en`. */
type Damage = (table: (of: string | null) => ExportTable) => void;

const expectedAt = (table: ExportTable, r: number): ExpectedRow => {
  const row = table.expected[r];
  if (!row) throw new Error(`no expected row ${r}`);
  return row;
};
function setCell(table: ExportTable, r: number, header: string, cell: Cell): void {
  const c = table.columns.findIndex((column) => column.header === header);
  const row = table.rows[r];
  if (!row || c < 0) throw new Error(`no cell ${header} in row ${r}`);
  row[c] = cell;
}
const unmarked = (table: ExportTable): number =>
  table.expected.findIndex(({ limit }) => limit === 'ids-joined');

const DAMAGES: [fault: string, damage: Damage, named: RegExp][] = [
  [
    'a link to nowhere',
    (table) => {
      const row = expectedAt(table('contact'), 0);
      const { reference } = row.values.company as { reference: { object: string } };
      row.values.company = { reference: { ...reference, key: '123' } };
    },
    /^links: .*contacts.* row 1 company: Associated Company IDs points at 123, which is not there$/,
  ],
  [
    'a key that is no field',
    (table) => {
      expectedAt(table('contact'), 1).values.star_sign = 'Leo';
    },
    /^expected: .*contacts.* row 2 star_sign: is no field/,
  ],
  [
    'a value of the wrong form',
    (table) => {
      expectedAt(table('deal'), 2).values.amount = '1200.00';
    },
    /^expected: .*deals.* row 3 amount: is no value of a field of type money$/,
  ],
  [
    'a missing missingRequired',
    (table) => {
      const { expected } = table('contact');
      const at = expected.find(({ missingRequired }) => missingRequired.length > 0);
      if (at) at.missingRequired = [];
    },
    /^expected: .*contacts.* row 7 missingRequired: \[\], but without a value are \[last_name\]$/,
  ],
  [
    'a real-looking domain',
    (table) => setCell(table('company'), 0, 'Company domain name', 'brindlefax.com'),
    /^safe: .*companies.* row 1 Company domain name: the domain brindlefax\.com may be real$/,
  ],
  [
    'a phone outside the ranges',
    (table) => setCell(table('contact'), 1, 'Phone number', '212-555-7788'),
    /^safe: .*contacts.* row 2 Phone number: the number 212-555-7788 may be real$/,
  ],
  [
    'an expected row too few',
    (table) => {
      table('task').expected.pop();
    },
    /^rows: .*tasks.*: 41 rows and 40 expected rows$/,
  ],
  [
    'an option that does not exist',
    (table) => {
      expectedAt(table('deal'), 0).values.stage = { option: { optionId: 'closed' } };
    },
    /^expected: .*deals.* row 1 stage: the option closed does not exist$/,
  ],
  [
    'a new option in place of one of the template',
    (table) => {
      expectedAt(table('company'), 1).values.industry = { option: { newOption: 'Technology' } };
    },
    /^expected: .*companies.* row 2 industry: Technology is an option of the template/,
  ],
  [
    'an unknown option that the template has',
    (table) => {
      const companies = table('company');
      const at = companies.columns.findIndex(({ header }) => header === 'Industry');
      const r = companies.rows.findIndex((row) => row[at] === 'Technology');
      const row = expectedAt(companies, r);
      delete row.values.industry;
      row.issues.push({ to: 'industry', code: 'unknown_option' });
    },
    /^expected: .*companies.* industry: unknown_option, but Technology is an option$/,
  ],
  [
    'an unknown option of a field the import makes',
    (table) => {
      const row = expectedAt(table('contact'), 0);
      delete row.values.lifecycle_stage;
      row.issues.push({ to: 'lifecycle_stage', code: 'unknown_option' });
    },
    /^expected: .*contacts.* row 1 lifecycle_stage: unknown_option of a field without options$/,
  ],
  [
    'an owner without ownerId',
    (table) => {
      delete expectedAt(table('company'), 1).values.ownerId;
    },
    /^expected: .*companies.* row 2 (?:ownerId: its cell is filled|owner: not the same person)/,
  ],
  [
    'an amount in another currency than its row',
    (table) => {
      expectedAt(table('deal'), 0).values.amount = { amount: 100, currency: 'NOK' };
    },
    /^expected: .*deals.* row 1 amount: in NOK, but the row is in USD$/,
  ],
  [
    'a row marked without a reason',
    (table) => {
      expectedAt(table('contact'), 0).limit = 'ids-joined';
    },
    /^links: .*contacts.* row 1: marked ids-joined, but no cell names several rows$/,
  ],
  [
    'a row that lost its mark',
    (table) => {
      const contacts = table('contact');
      delete expectedAt(contacts, unmarked(contacts)).limit;
    },
    /^links: .*contacts.* company: Associated Company IDs points at \d+;\d+, which is not there$/,
  ],
  [
    'an id used twice',
    (table) => {
      const tasks = table('task');
      const id = expectedAt(tasks, 0).sourceId;
      setCell(tasks, 1, 'Record ID', id);
      expectedAt(tasks, 1).sourceId = id;
    },
    /^links: .*tasks.* row 2: the id \d+ is there twice$/,
  ],
  [
    'an id used twice in a row marked for another reason',
    (table) => {
      // The whole marked row once more, in place of a contact that nothing points at.
      const { rows, expected } = table('contact');
      const at = expected.findIndex(({ limit }) => limit === 'ids-joined');
      rows.splice(44, 1, ...rows.slice(at, at + 1));
      expected.splice(44, 1, ...expected.slice(at, at + 1));
    },
    /^links: .*contacts.* row 45: the id \d+ is there twice$/,
  ],
  [
    'two date forms in one column',
    (table) => setCell(table('task'), 0, 'Due date', '14/03/2025'),
    /^rows: .*tasks.* Due date: dates in 2 forms, wanted is one$/,
  ],
  [
    'a column that is never empty',
    (table) => {
      const tasks = table('task');
      tasks.rows.forEach((_, r) => {
        setCell(tasks, r, 'Create date', '2024-05-02 10:00');
      });
    },
    /^rows: .*tasks.* Create date: no empty cell$/,
  ],
  [
    'an unread cell that nothing is expected of',
    (table) => {
      expectedAt(table('contact'), 16).issues = [];
    },
    /^(?:expected: .*contacts.* row 17 email: its cell is filled|rows: no e-mail address that)/,
  ],
  [
    'a field filled from a table without records',
    (table) => {
      const [column] = table(null).columns;
      if (column) column.to = ['name'];
    },
    /^expected: .*tickets.*: a column fills a field of a table without records$/,
  ],
  [
    "a field filled from a column of the customer's own",
    (table) => {
      const column = table('contact').columns.find(({ own }) => own);
      if (column) column.to = ['first_name'];
    },
    /^expected: .*contacts.* Loyalty card no: a column of the customer's own fills a field$/,
  ],
];

describe('the test finds what is wrong', () => {
  const sound = EXPORTS.find(({ id }) => id === 'hubspot-en');

  it.each(DAMAGES)('broken: %s', (_, damage, named) => {
    const copy = structuredClone(sound);
    if (!copy) throw new Error('no export hubspot-en');
    damage((of) => {
      const table = copy.tables.find(({ type }) => type === of);
      if (!table) throw new Error(`no table of ${of}`);
      return table;
    });
    const faults = exportFaults(copy, targets);
    expect(faults.length).toBeGreaterThan(0);
    // The fault is named, and nothing else is.
    expect(faults.filter((fault) => !named.test(fault))).toEqual([]);
  });
});
