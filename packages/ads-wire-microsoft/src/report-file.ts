// The packed report as figures. The watchdog stops spending on them, so a row is never dropped: what
// does not fit makes the whole file an error.
import { fromVendor } from './money.ts';
import { idFrom, isDay } from './request.ts';
import { fileError, MAX_UNPACKED_BYTES, readTable, unzipSingle } from './unpack.ts';
import type { FiguresInput, WireAnswer, WireContext, WireFigure } from './wire.ts';

export type ReportInput = Omit<FiguresInput, 'cursor'>;

/** Microsoft's word for each level, in the names of its report and of its id. */
export const LEVEL_NAMES: Readonly<Record<WireFigure['level'], string>> = {
  account: 'Account',
  campaign: 'Campaign',
  ad_group: 'AdGroup',
  ad: 'Ad',
  keyword: 'Keyword',
};

const idColumn = (level: WireFigure['level']) => `${LEVEL_NAMES[level]}Id`;

/** What is asked for and must come back. Never `Conversions`: it has been 0 since 2022. */
export const reportColumns = (level: WireFigure['level']): string[] => [
  ...new Set(['TimePeriod', 'AccountId', idColumn(level)]),
  'Spend',
  'Impressions',
  'Clicks',
  'ConversionsQualified',
  'Revenue',
];

// ---------- numbers ----------

const NUMBER = /^(?:[0-9]{1,20}|[0-9]{1,3}(?:,[0-9]{3}){1,6})(?:\.[0-9]{1,20})?$/;

/** `1,234.50` as `1234.50`; null for anything but digits, with or without commas for thousands. */
const plainNumber = (text: string): string | null =>
  NUMBER.test(text) ? text.replaceAll(',', '') : null;

/** Nothing there. Good for every figure but `Spend`: money that was not read must not look like none. */
const orZero = (text: string) => (text === '' || text === '--' ? '0' : text);

function wholeNumber(text: string): number | null {
  const plain = plainNumber(text);
  return plain !== null && /^[0-9]+(\.0+)?$/.test(plain) ? Number(plain) : null;
}

/** Leads can be fractions; they are added up as whole parts of 10^20, so no digit is lost. */
const LEAD_DIGITS = 20;
const LEAD = 10n ** BigInt(LEAD_DIGITS);

function leadParts(text: string): bigint | null {
  const [whole, fraction = ''] = plainNumber(text)?.split('.') ?? [];
  return whole === undefined ? null : BigInt(whole + fraction.padEnd(LEAD_DIGITS, '0'));
}

const roundedLeads = (parts: bigint): number => Number((parts + LEAD / 2n) / LEAD);

// ---------- the file ----------

const refused = (field: string | null): WireAnswer<never> => ({
  ok: false,
  error: fileError('report_unreadable', "Microsoft's report could not be read.", field),
});

export function readReportFile(
  bytes: Uint8Array,
  ctx: WireContext,
  input: ReportInput,
): WireAnswer<WireFigure[]> {
  const csv = unzipSingle(bytes, MAX_UNPACKED_BYTES);
  if (csv === 'unreadable') return refused(null);
  if (csv === 'too_large') {
    const message = "Microsoft's report is larger than 64 MiB: ask for fewer days.";
    return { ok: false, error: fileError('report_too_large', message, null) };
  }

  const { level, from, to } = input;
  const sums = new Map<string, { figure: WireFigure; parts: bigint }>();
  const read = readTable(csv, reportColumns(level), (value) => {
    const day = value('TimePeriod');
    if (!isDay(day) || !(day >= from && day <= to)) return 'TimePeriod';
    const account = idFrom(value('AccountId'));
    // A context without an account must not match a row without one.
    if (account === null || account !== ctx.accountId) return 'AccountId';
    const id = idFrom(value(idColumn(level)));
    if (id === null) return idColumn(level);

    const amount = (text: string) => fromVendor(plainNumber(text), ctx.currencyDigits);
    const spendMinor = amount(value('Spend'));
    const impressions = wholeNumber(orZero(value('Impressions')));
    const clicks = wholeNumber(orZero(value('Clicks')));
    const parts = leadParts(orZero(value('ConversionsQualified')));
    const valueMinor = amount(orZero(value('Revenue')));
    if (spendMinor === null) return 'Spend';
    if (impressions === null) return 'Impressions';
    if (clicks === null) return 'Clicks';
    if (parts === null) return 'ConversionsQualified';
    if (valueMinor === null) return 'Revenue';

    const key = `${day} ${id}`;
    const none = { spendMinor: 0, impressions: 0, clicks: 0, leads: 0, valueMinor: 0 };
    const sum = sums.get(key) ?? { figure: { day, level, id, ...none }, parts: 0n };
    sums.set(key, sum);
    const { figure } = sum;
    figure.spendMinor += spendMinor;
    figure.impressions += impressions;
    figure.clicks += clicks;
    figure.valueMinor += valueMinor;
    sum.parts += parts;
    figure.leads = roundedLeads(sum.parts);
    // Beyond this a number is no longer exact.
    if (!Number.isSafeInteger(figure.spendMinor)) return 'Spend';
    if (!Number.isSafeInteger(figure.impressions)) return 'Impressions';
    if (!Number.isSafeInteger(figure.clicks)) return 'Clicks';
    if (!Number.isSafeInteger(figure.leads)) return 'ConversionsQualified';
    return Number.isSafeInteger(figure.valueMinor) ? null : 'Revenue';
  });
  return read.ok
    ? { ok: true, value: [...sums.values()].map(({ figure }) => figure) }
    : refused(read.field);
}
