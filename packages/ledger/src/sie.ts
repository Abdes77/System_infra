// SIE 4 (type 4E) writer, design D19 and 4.1. The file is a list of label lines, each ended by
// CR LF and encoded as code page 437 (`#FORMAT PC8`). The reader is `parseSie` (T18PS09).
import { cp437Encode } from './cp437.ts';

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

/** `YYYY-MM-DD` as `YYYYMMDD`; a date that does not exist throws `RangeError`. */
function date(value: string): string {
  const m = DATE.exec(value);
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
    if (days !== undefined && d >= 1 && d <= days) return `${m[1]}${m[2]}${m[3]}`;
  }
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
