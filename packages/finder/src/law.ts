// The law table (design part 39, 6.1 and 6.2): per country and channel what is open, for whom, with
// which duties, and where that was read. Reading, not legal advice: a lawyer approves each country
// before the first letter. A country without a row is closed.
import raw from './data/law.json' with { type: 'json' };
import type { Duty, FinderChannel, LawRow, LawSource, LawTable, LegalForm } from './types.ts';

const CHANNELS = ['email', 'call'] satisfies FinderChannel[];
const FORMS = ['legal_person', 'sole_trader', 'unknown'] satisfies LegalForm[];
const DUTIES = [
  'who',
  'postal_address',
  'where_found',
  'stop_link',
  'is_advertising',
] satisfies Duty[];
const HOW = ['official', 'copy', 'search'] satisfies LawSource['how'][];

/** Reads one value of the JSON, or throws with the place where the table is wrong. */
type Reader<T> = (value: unknown, at: string) => T;

const wrong = (at: string, want: string): never => {
  throw new Error(`law.json: ${at} is not ${want}`);
};

const text: Reader<string> = (value, at) =>
  typeof value === 'string' && value.trim() !== '' ? value : wrong(at, 'a text');

const oneOf =
  <T extends string>(all: readonly T[]): Reader<T> =>
  (value, at) =>
    all.find((one) => one === value) ?? wrong(at, all.join(' or '));

const listOf =
  <T>(read: Reader<T>): Reader<T[]> =>
  (value, at) =>
    Array.isArray(value)
      ? value.map((item, index) => read(item, `${at}[${index}]`))
      : wrong(at, 'a list');

const fields: Reader<Record<string, unknown>> = (value, at) =>
  typeof value === 'object' && value !== null ? { ...value } : wrong(at, 'an object');

const country: Reader<string> = (value, at) => {
  const code = text(value, at);
  return /^[A-Z]{2}$/.test(code) ? code : wrong(at, 'a country of two capital letters');
};

/** A day of the calendar: 30 February is none. */
const day: Reader<string> = (value, at) => {
  const written = text(value, at);
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(written) ? Date.parse(`${written}T00:00:00Z`) : Number.NaN;
  const real = !Number.isNaN(ms) && new Date(ms).toISOString().startsWith(written);
  return real ? written : wrong(at, 'a day');
};

const source: Reader<LawSource> = (value, at) => {
  const given = fields(value, at);
  return {
    page: text(given.page, `${at}.page`),
    section: text(given.section, `${at}.section`),
    read: day(given.read, `${at}.read`),
    how: oneOf(HOW)(given.how, `${at}.how`),
  };
};

const row: Reader<LawRow> = (value, at) => {
  const given = fields(value, at);
  return {
    country: country(given.country, `${at}.country`),
    channel: oneOf(CHANNELS)(given.channel, `${at}.channel`),
    open: typeof given.open === 'boolean' ? given.open : wrong(`${at}.open`, 'true or false'),
    forms: listOf(oneOf(FORMS))(given.forms, `${at}.forms`),
    duties: listOf(oneOf(DUTIES))(given.duties, `${at}.duties`),
    sources: listOf(source)(given.sources, `${at}.sources`),
  };
};

export const LAW: LawTable = listOf(row)(raw, 'rows');

/** The row of a country and channel; null: none, which means closed. Of several a closed one wins. */
export function lawRowOf(
  country: string,
  channel: FinderChannel,
  law: LawTable = LAW,
): LawRow | null {
  const rows = law.filter((row) => row.country === country && row.channel === channel);
  return rows.find((row) => !row.open) ?? rows[0] ?? null;
}

/** The countries open for at least one of the channels, sorted, each once. */
export function openCountries(channels: readonly FinderChannel[], law: LawTable = LAW): string[] {
  const countries = [...new Set(law.map((row) => row.country))];
  return countries
    .filter((country) => channels.some((channel) => lawRowOf(country, channel, law)?.open))
    .sort();
}
