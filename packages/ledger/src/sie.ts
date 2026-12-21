// SIE 4 (type 4E) writer, design D19 and 4.1. The file is a list of label lines, each ended by
// CR LF and encoded as code page 437 (`#FORMAT PC8`). The reader `parseSie` (T18PS09) reads
// these files and those of other programs back into data, with issues by line number.
import { cp437Decode, cp437Encode } from './cp437.ts';

/** A balance of one account in one fiscal year (`#IB`, `#UB`, `#RES`); `year` is 0 or -1 and so on. */
export type SieBalance = { year: number; account: string; amount: number };

/** One line of a voucher; amount in minor units, debit positive. */
export type SieTrans = {
  account: string;
  amount: number;
  costCenter: string | null;
  project: string | null;
  text: string | null;
};

/** One voucher (an entry); `date` is `YYYY-MM-DD`. */
export type SieVoucher = {
  series: string;
  number: string;
  date: string;
  text: string;
  lines: SieTrans[];
};

/** Everything `writeSie4` writes. Dates `YYYY-MM-DD`; amounts whole minor units, debit positive. */
export type SieExport = {
  program: { name: string; version: string };
  generatedOn: string;
  entity: { name: string; orgNumber: string | null };
  chartType: string | null;
  currency: string;
  digits: number;
  years: { index: number; start: string; end: string }[];
  accounts: { number: string; name: string; type: 'T' | 'S' | 'K' | 'I'; sru: string | null }[];
  dimensions: { dim: 1 | 6; name: string }[];
  objects: { dim: 1 | 6; code: string; name: string }[];
  opening: SieBalance[];
  closing: SieBalance[];
  results: SieBalance[];
  vouchers: SieVoucher[];
};

const BARE = /^[0-9A-Za-z_.-]+$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A text in double quotes: `\` and `"` escaped, every control character a space. */
function quote(text: string): string {
  let out = '"';
  for (const ch of text) {
    const c = ch.charCodeAt(0);
    if (c <= 0x1f || c === 0x7f) out += ' ';
    else if (ch === '\\' || ch === '"') out += `\\${ch}`;
    else out += ch;
  }
  return `${out}"`;
}

/** A field that is bare when it is plain (`^[0-9A-Za-z_.-]+$`), else quoted. */
function field(value: string): string {
  return BARE.test(value) ? value : quote(value);
}

/** Whether year `y`, month `mo` (1 to 12) and day `d` name a day of the calendar. */
function dayExists(y: number, mo: number, d: number): boolean {
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
  return days !== undefined && d >= 1 && d <= days;
}

/** `YYYY-MM-DD` as `YYYYMMDD`; a date that does not exist throws `RangeError`. */
function date(value: string): string {
  const m = DATE.exec(value);
  if (m && dayExists(Number(m[1]), Number(m[2]), Number(m[3]))) return `${m[1]}${m[2]}${m[3]}`;
  throw new RangeError(`not a date: ${JSON.stringify(value)}`);
}

function integer(value: number, what: string): string {
  if (!Number.isSafeInteger(value)) throw new RangeError(`${what} must be a safe integer`);
  return String(value);
}

/** Minor units as a decimal with exactly `digits` digits after the point (none for 0). */
function amount(minor: number, digits: number): string {
  if (!Number.isSafeInteger(minor)) throw new RangeError('amount must be a safe integer');
  const sign = minor < 0 ? '-' : '';
  const units = String(Math.abs(minor));
  if (digits === 0) return sign + units;
  const padded = units.padStart(digits + 1, '0');
  return `${sign}${padded.slice(0, -digits)}.${padded.slice(-digits)}`;
}

/** The objects of a line: `1 "code"` for the cost centre, then `6 "code"` for the project. */
function objects(line: SieTrans): string {
  const parts: string[] = [];
  if (line.costCenter !== null) parts.push(`1 ${quote(line.costCenter)}`);
  if (line.project !== null) parts.push(`6 ${quote(line.project)}`);
  return `{${parts.join(' ')}}`;
}

/** The fiscal years of `input` as an SIE 4 file (type 4E), code page 437, lines ended by CR LF. */
export function writeSie4(input: SieExport): Uint8Array {
  const { digits } = input;
  if (!Number.isInteger(digits) || digits < 0 || digits > 4) {
    throw new RangeError('digits must be an integer from 0 to 4');
  }
  const lines: string[] = [
    '#FLAGGA 0',
    `#PROGRAM ${quote(input.program.name)} ${quote(input.program.version)}`,
    '#FORMAT PC8',
    `#GEN ${date(input.generatedOn)}`,
    '#SIETYP 4',
    `#FNAMN ${quote(input.entity.name)}`,
  ];
  if (input.entity.orgNumber !== null) lines.push(`#ORGNR ${field(input.entity.orgNumber)}`);
  for (const y of input.years) {
    lines.push(`#RAR ${integer(y.index, 'year index')} ${date(y.start)} ${date(y.end)}`);
  }
  if (input.chartType !== null) lines.push(`#KPTYP ${field(input.chartType)}`);
  lines.push(`#VALUTA ${field(input.currency)}`);
  for (const a of input.accounts) lines.push(`#KONTO ${field(a.number)} ${quote(a.name)}`);
  for (const a of input.accounts) lines.push(`#KTYP ${field(a.number)} ${field(a.type)}`);
  for (const a of input.accounts) {
    if (a.sru !== null) lines.push(`#SRU ${field(a.number)} ${field(a.sru)}`);
  }
  for (const d of input.dimensions) lines.push(`#DIM ${d.dim} ${quote(d.name)}`);
  for (const o of input.objects) lines.push(`#OBJEKT ${o.dim} ${quote(o.code)} ${quote(o.name)}`);
  const balances: [string, SieBalance[]][] = [
    ['#IB', input.opening],
    ['#UB', input.closing],
    ['#RES', input.results],
  ];
  for (const [label, rows] of balances) {
    for (const b of rows) {
      lines.push(
        `${label} ${integer(b.year, 'year')} ${field(b.account)} ${amount(b.amount, digits)}`,
      );
    }
  }
  for (const v of input.vouchers) {
    lines.push(`#VER ${field(v.series)} ${field(v.number)} ${date(v.date)} ${quote(v.text)}`, '{');
    for (const t of v.lines) {
      const text = t.text === null ? '' : ` "" ${quote(t.text)}`;
      lines.push(`#TRANS ${field(t.account)} ${objects(t)} ${amount(t.amount, digits)}${text}`);
    }
    lines.push('}');
  }
  return cp437Encode(lines.map((l) => `${l}\r\n`).join(''));
}

// ---------------------------------------------------------------------------------------------
// Reader

/** A problem found in an SIE file, at its line (numbered from 1). */
export type SieIssue = { line: number; code: string };

/**
 * What `parseSie` reads: every member of `SieExport` but `digits`, each `null` (or empty) when
 * the file does not give it, plus the file's `#FLAGGA`, `#FORMAT` and `#SIETYP` and its warnings.
 */
export type SieFile = {
  program: { name: string; version: string } | null;
  generatedOn: string | null;
  entity: { name: string | null; orgNumber: string | null };
  chartType: string | null;
  currency: string | null;
  years: { index: number; start: string; end: string }[];
  accounts: {
    number: string;
    name: string;
    type: 'T' | 'S' | 'K' | 'I' | null;
    sru: string | null;
  }[];
  dimensions: { dim: number; name: string }[];
  objects: { dim: number; code: string; name: string }[];
  opening: SieBalance[];
  closing: SieBalance[];
  results: SieBalance[];
  vouchers: SieVoucher[];
  flag: number;
  format: string | null;
  sieType: number | null;
  warnings: SieIssue[];
};

/** A field of a line: a text (bare or quoted) or an object list (`{1 "100" 6 "P 1"}`). */
type Token = { list: false; value: string } | { list: true; items: string[] };

/** The labels `parseSie` reads; any other label is skipped with the warning `unknown_label`. */
const LABELS = new Set([
  '#FLAGGA',
  '#PROGRAM',
  '#FORMAT',
  '#GEN',
  '#SIETYP',
  '#FNAMN',
  '#ORGNR',
  '#RAR',
  '#KPTYP',
  '#VALUTA',
  '#KONTO',
  '#KTYP',
  '#SRU',
  '#DIM',
  '#OBJEKT',
  '#IB',
  '#UB',
  '#RES',
  '#VER',
  '#TRANS',
]);

const ACCOUNT_TYPES = new Set(['T', 'S', 'K', 'I']);
const SIE_DATE = /^(\d{4})(\d{2})(\d{2})$/;
const SIE_AMOUNT = /^([+-]?)(\d+)(?:\.(\d+))?$/;
const SIE_INTEGER = /^[+-]?\d+$/;
const DIGITS_ONLY = /^\d+$/;
const MAX_SAFE = String(Number.MAX_SAFE_INTEGER);
/** The end-of-file byte (Ctrl-Z) some programs append. */
const EOF_BYTE = 0x1a;

const isBlank = (c: string | undefined): boolean => c === ' ' || c === '\t';

/**
 * The fields of a trimmed line, or `null` for a syntax error: an unterminated quote or object
 * list, or an object list with an odd number of fields or a dimension that is not a number.
 */
function tokenize(line: string): Token[] | null {
  const out: Token[] = [];
  const n = line.length;
  let i = 0;
  /** The quoted field starting at `line[i]` (a `"`), or `null` when it is not terminated. */
  const quoted = (): string | null => {
    let value = '';
    i++;
    while (i < n) {
      const c = line[i] as string;
      if (c === '\\') {
        if (i + 1 >= n) return null;
        value += line[i + 1];
        i += 2;
      } else if (c === '"') {
        i++;
        return value;
      } else {
        value += c;
        i++;
      }
    }
    return null;
  };
  while (true) {
    while (i < n && isBlank(line[i])) i++;
    if (i >= n) return out;
    const c = line[i];
    if (c === '"') {
      const value = quoted();
      if (value === null) return null;
      out.push({ list: false, value });
    } else if (c === '{') {
      i++;
      const items: string[] = [];
      let closed = false;
      while (i < n) {
        while (i < n && isBlank(line[i])) i++;
        if (i >= n) break;
        if (line[i] === '}') {
          i++;
          closed = true;
          break;
        }
        if (line[i] === '"') {
          const value = quoted();
          if (value === null) return null;
          items.push(value);
        } else {
          const start = i;
          while (i < n && !isBlank(line[i]) && line[i] !== '}') i++;
          items.push(line.slice(start, i));
        }
      }
      if (!closed || items.length % 2 !== 0) return null;
      for (let k = 0; k < items.length; k += 2) {
        if (!DIGITS_ONLY.test(items[k] as string)) return null;
      }
      out.push({ list: true, items });
    } else {
      const start = i;
      while (i < n && !isBlank(line[i])) i++;
      out.push({ list: false, value: line.slice(start, i) });
    }
  }
}

/** The issue of one line, thrown by the field readers and caught per line. */
class LineIssue extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

/** Minor units of an SIE amount by string arithmetic, or `null` when it is not one. */
function minorUnits(text: string, digits: number): number | null {
  const m = SIE_AMOUNT.exec(text);
  if (!m) return null;
  const fraction = m[3] ?? '';
  if (fraction.length > digits) return null;
  const units = `${m[2]}${fraction.padEnd(digits, '0')}`.replace(/^0+/, '');
  if (units === '') return 0;
  if (units.length > MAX_SAFE.length || (units.length === MAX_SAFE.length && units > MAX_SAFE)) {
    return null;
  }
  const value = Number(units);
  return m[1] === '-' ? -value : value;
}

/** Reads the fields of one line in order; the first problem throws its `LineIssue`. */
class Fields {
  readonly tokens: Token[];
  readonly digits: number;
  constructor(tokens: Token[], digits: number) {
    this.tokens = tokens;
    this.digits = digits;
  }
  /** Whether field `i` is there. */
  has(i: number): boolean {
    return i < this.tokens.length;
  }
  /** Field `i` as a text: `missing_field` when absent, `bad_value` when an object list. */
  text(i: number): string {
    const t = this.tokens[i];
    if (t === undefined) throw new LineIssue('missing_field');
    if (t.list) throw new LineIssue('bad_value');
    return t.value;
  }
  /** Field `i` as a text, or `null` when absent. */
  optional(i: number): string | null {
    return this.has(i) ? this.text(i) : null;
  }
  /** Field `i` as a safe integer (`bad_value` otherwise). */
  integer(i: number): number {
    const v = this.text(i);
    if (!SIE_INTEGER.test(v)) throw new LineIssue('bad_value');
    const n = Number(v) + 0;
    if (!Number.isSafeInteger(n)) throw new LineIssue('bad_value');
    return n;
  }
  /** Field `i`, `YYYYMMDD`, as `YYYY-MM-DD` (`bad_date` when it is not an existing day). */
  date(i: number): string {
    const v = this.text(i);
    const m = SIE_DATE.exec(v);
    if (!m || !dayExists(Number(m[1]), Number(m[2]), Number(m[3]))) {
      throw new LineIssue('bad_date');
    }
    return `${m[1]}-${m[2]}-${m[3]}`;
  }
  /** Field `i` as minor units (`bad_amount` when it is not an amount of `digits` digits). */
  amount(i: number): number {
    const value = minorUnits(this.text(i), this.digits);
    if (value === null) throw new LineIssue('bad_amount');
    return value;
  }
  /** Field `i` as an object list (`missing_field` when absent or not a list). */
  objects(i: number): string[] {
    const t = this.tokens[i];
    if (t === undefined || !t.list) throw new LineIssue('missing_field');
    return t.items;
  }
}

type Account = SieFile['accounts'][number];

/** A `#VER` read so far: `voucher` is `null` when its own line had an issue. */
type OpenVoucher = { line: number; braced: boolean; voucher: SieVoucher | null };

/**
 * Reads an SIE file (code page 437) into data. Every problem is an issue with its line number
 * (at most one per line, sorted by line); with any issue the result is `ok: false`. Unknown
 * labels and dimensions other than 1 and 6 in an object list are warnings. `digits` (default 2)
 * is the number of decimals of the currency; amounts are read into minor units exactly.
 */
export function parseSie(
  bytes: Uint8Array,
  opts: { digits?: number } = {},
): { ok: true; file: SieFile } | { ok: false; issues: SieIssue[] } {
  const digits = opts.digits ?? 2;
  if (!Number.isInteger(digits) || digits < 0 || digits > 4) {
    throw new RangeError('digits must be an integer from 0 to 4');
  }
  const issues = new Map<number, string>();
  const add = (line: number, code: string): void => {
    if (!issues.has(line)) issues.set(line, code);
  };
  const warnings: SieIssue[] = [];
  const file: SieFile = {
    program: null,
    generatedOn: null,
    entity: { name: null, orgNumber: null },
    chartType: null,
    currency: null,
    years: [],
    accounts: [],
    dimensions: [],
    objects: [],
    opening: [],
    closing: [],
    results: [],
    vouchers: [],
    flag: 0,
    format: null,
    sieType: null,
    warnings,
  };
  const accounts = new Map<string, Account>();
  const account = (number: string): Account => {
    let found = accounts.get(number);
    if (found === undefined) {
      found = { number, name: '', type: null, sru: null };
      accounts.set(number, found);
    }
    return found;
  };
  let flagSeen = false;
  let open: OpenVoucher | null = null;

  /** Reads one known label line into `file`; throws `LineIssue` at its first problem. */
  const read = (label: string, f: Fields, line: number): void => {
    switch (label) {
      case '#FLAGGA':
        file.flag = f.integer(1);
        return;
      case '#PROGRAM': {
        const name = f.text(1);
        file.program = { name, version: f.optional(2) ?? '' };
        return;
      }
      case '#FORMAT': {
        const format = f.text(1);
        if (format !== 'PC8') throw new LineIssue('format');
        file.format = format;
        return;
      }
      case '#GEN':
        file.generatedOn = f.date(1);
        return;
      case '#SIETYP': {
        const type = f.text(1);
        if (!/^[1-4]$/.test(type)) throw new LineIssue('sie_type');
        file.sieType = Number(type);
        return;
      }
      case '#FNAMN':
        file.entity.name = f.text(1);
        return;
      case '#ORGNR':
        file.entity.orgNumber = f.text(1);
        return;
      case '#RAR': {
        const index = f.integer(1);
        const start = f.date(2);
        file.years.push({ index, start, end: f.date(3) });
        return;
      }
      case '#KPTYP':
        file.chartType = f.text(1);
        return;
      case '#VALUTA':
        file.currency = f.text(1);
        return;
      case '#KONTO': {
        const number = f.text(1);
        const name = f.text(2);
        account(number).name = name;
        return;
      }
      case '#KTYP': {
        const number = f.text(1);
        const type = f.text(2);
        if (!ACCOUNT_TYPES.has(type)) throw new LineIssue('bad_value');
        account(number).type = type as Account['type'];
        return;
      }
      case '#SRU': {
        const number = f.text(1);
        const sru = f.text(2);
        account(number).sru = sru;
        return;
      }
      case '#DIM': {
        const dim = f.integer(1);
        file.dimensions.push({ dim, name: f.text(2) });
        return;
      }
      case '#OBJEKT': {
        const dim = f.integer(1);
        const code = f.text(2);
        file.objects.push({ dim, code, name: f.text(3) });
        return;
      }
      case '#IB':
      case '#UB':
      case '#RES': {
        const year = f.integer(1);
        const acc = f.text(2);
        const balance = { year, account: acc, amount: f.amount(3) };
        const list = label === '#IB' ? file.opening : label === '#UB' ? file.closing : file.results;
        list.push(balance);
        return;
      }
      case '#VER': {
        open = { line, braced: false, voucher: null };
        const series = f.text(1);
        const number = f.text(2);
        const day = f.date(3);
        open.voucher = { series, number, date: day, text: f.optional(4) ?? '', lines: [] };
        return;
      }
      case '#TRANS': {
        const acc = f.text(1);
        const items = f.objects(2);
        const amount = f.amount(3);
        const day = f.optional(4);
        if (day !== null && day !== '') f.date(4);
        const text = f.optional(5);
        let costCenter: string | null = null;
        let project: string | null = null;
        let unknown = false;
        for (let k = 0; k < items.length; k += 2) {
          const dim = Number(items[k]);
          const code = items[k + 1] as string;
          if (dim === 1) costCenter = code;
          else if (dim === 6) project = code;
          else unknown = true;
        }
        if (unknown) warnings.push({ line, code: 'unknown_dimension' });
        open?.voucher?.lines.push({ account: acc, amount, costCenter, project, text });
        return;
      }
    }
  };

  // Some programs end a file with the old end-of-file byte 0x1A (Ctrl-Z): a run of it at the very
  // end is dropped; a 0x1A anywhere else is read as any other byte.
  let end = bytes.length;
  while (end > 0 && bytes[end - 1] === EOF_BYTE) end--;
  const lines = cp437Decode(bytes.subarray(0, end)).split(/\r?\n/);
  for (let k = 0; k < lines.length; k++) {
    const line = k + 1;
    const s = (lines[k] as string).trim();
    if (s === '') continue;
    if (s === '{') {
      if (open !== null && !open.braced) open.braced = true;
      else add(line, 'brace');
      continue;
    }
    if (s === '}') {
      if (open?.braced) {
        if (open.voucher !== null) file.vouchers.push(open.voucher);
      } else add(line, 'brace');
      open = null;
      continue;
    }
    const label = (s.split(/[ \t]/, 1)[0] as string).toUpperCase();
    const known = LABELS.has(label);
    const tokens = tokenize(s);
    if (!label.startsWith('#') || tokens === null) {
      // A known label other than a `#TRANS` inside the braces still ends an open voucher.
      if (open !== null && known && !(label === '#TRANS' && open.braced)) {
        add(open.line, 'brace');
        open = null;
      }
      issues.set(line, 'syntax');
      if (label === '#VER') open = { line, braced: false, voucher: null };
      continue;
    }
    if (!known) {
      warnings.push({ line, code: 'unknown_label' });
      continue;
    }
    const inVoucher = open?.braced === true;
    if (open !== null && !(label === '#TRANS' && inVoucher)) {
      add(open.line, 'brace');
      open = null;
    }
    if (label === '#TRANS' && !inVoucher) {
      add(line, 'brace');
      continue;
    }
    if (label === '#FLAGGA') flagSeen = true;
    try {
      read(label, new Fields(tokens, digits), line);
    } catch (e) {
      if (!(e instanceof LineIssue)) throw e;
      add(line, e.code);
    }
  }
  if (open !== null) add((open as OpenVoucher).line, 'brace');
  if (!flagSeen) add(1, 'flag_missing');
  if (issues.size > 0) {
    const list = [...issues].map(([line, code]) => ({ line, code }));
    return { ok: false, issues: list.sort((a, b) => a.line - b.line) };
  }
  file.accounts = [...accounts.values()];
  return { ok: true, file };
}
