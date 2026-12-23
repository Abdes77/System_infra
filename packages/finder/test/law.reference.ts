// The second table of the approach guard (TLFKS02a): it answers what `law.cases.ts` asks, written
// another way and sharing nothing with it or with `src` but types. The guard and this file must
// agree on every generated case.
import { rng } from '../../runtime/test/offline/model/prng.ts';
import type { ApproachCase, ApproachNo, FinderChannel, LegalForm } from '../src/types.ts';
import type { ApproachAnswer } from './law.cases.ts';

/** Who may be approached: country codes per channel and legal form. What is not here is closed. */
const MAY: Record<FinderChannel, Record<LegalForm, string[]>> = {
  email: {
    legal_person: ['CA', 'FI', 'FR', 'GB', 'IE', 'NO', 'SE', 'US'],
    sole_trader: ['CA', 'US'],
    unknown: ['CA', 'US'],
  },
  call: {
    legal_person: ['FI', 'FR', 'NO', 'SE'],
    sole_trader: [],
    unknown: [],
  },
};

const isLeap = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
const lengthOf = (year: number, month: number): number =>
  month === 2 ? (isLeap(year) ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31;

/** Year, month and day of a real `YYYY-MM-DD`, else null. No `Date`: that one repairs days. */
function partsOf(day: string): [number, number, number] | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return m >= 1 && m <= 12 && d >= 1 && d <= lengthOf(y, m) ? [y, m, d] : null;
}

/** Whether `seenOn` is one of the 31 days that end with `today`: walks back one day at a time. */
function isFresh(seenOn: string, today: string): boolean {
  const from = partsOf(today);
  const seen = partsOf(seenOn);
  if (!from || !seen) return false;
  let [y, m, d] = from;
  for (let back = 0; back <= 30; back += 1) {
    if (seen[0] === y && seen[1] === m && seen[2] === d) return true;
    d -= 1;
    if (d === 0) {
      m -= 1;
      if (m === 0) {
        m = 12;
        y -= 1;
      }
      d = lengthOf(y, m);
    }
  }
  return false;
}

/** Every question is answered; the first no in the order of the list is the answer. */
export function referenceAnswer(c: ApproachCase): ApproachAnswer {
  const may = MAY[c.channel];
  const isOpen = (country: string) => Object.values(may).some((codes) => codes.includes(country));
  const isLetter = c.channel === 'email';
  const noes: [ApproachNo, boolean][] = [
    ['said_no', c.siteSaysNo],
    ['country_unknown', c.countries.length === 0],
    ['country_closed', !c.countries.every(isOpen)],
    ['legal_form', !c.countries.every((country) => may[c.legalForm].includes(country))],
    ['address_kind', isLetter && !(c.address?.kind === 'general' && c.address.domainIsSite)],
    [
      'no_evidence',
      isLetter && !(c.evidence && /\S/.test(c.evidence.url) && isFresh(c.evidence.seenOn, c.today)),
    ],
  ];
  const first = noes.find(([, holds]) => holds);
  if (first) return { ok: false, because: first[0] };
  const answer: ApproachAnswer = {
    ok: true,
    duties: ['who', 'postal_address', 'where_found', 'stop_link'],
  };
  if (c.countries.includes('US')) answer.duties.push('is_advertising');
  return answer;
}

const KNOWN = ['SE', 'FI', 'NO', 'FR', 'IE', 'GB', 'US', 'CA'];
const OTHER = ['DE', 'BE', 'NL', 'DK', 'AT', 'ES', 'IT', 'PL', 'XX', 'se', 'us', 'UK', 'SWE', ''];
const NO_DAY = ['2026-02-30', '2027-02-29', '2100-02-29', '2026-13-01', '2026-6-1', 'today', ''];
/** Days around which months, years and leap days turn. */
const TURNS = ['2026-01-01', '2026-03-01', '2028-02-29', '2028-03-30', '2026-12-31', '2100-03-01'];

/** `days` after `day`, which is real. */
const shifted = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Cases of every kind: each part is right more often than wrong, so that enough are allowed. */
export function generateApproachCases(seed: number, count: number): ApproachCase[] {
  // `mulberry32` with helpers.
  const random = rng(seed);
  const country = () => (random.chance(0.93) ? random.pick(KNOWN) : random.pick(OTHER));
  return Array.from({ length: count }, (): ApproachCase => {
    const channel = random.chance(0.7) ? 'email' : 'call';
    const howMany = random.chance(0.04) ? 0 : random.pick([1, 1, 1, 2, 2, 3]);
    const today = shifted(
      random.chance(0.3) ? random.pick(TURNS) : '2026-01-01',
      random.int(random.chance(0.3) ? 40 : 1500),
    );
    const age = random.chance(0.8) ? random.int(31) : random.pick([-365, -2, -1, 30, 31, 32, 366]);
    const seenOn = random.chance(0.03) ? random.pick(NO_DAY) : shifted(today, -age);
    const url = random.chance(0.02) ? random.pick(['', ' ', '\n']) : 'https://firm.example/about';
    return {
      channel,
      countries: Array.from({ length: howMany }, country),
      legalForm: random.chance(0.75)
        ? 'legal_person'
        : random.pick(['sole_trader', 'unknown'] as const),
      address: random.chance(0.05)
        ? null
        : {
            kind: random.chance(0.93) ? 'general' : 'personal',
            domainIsSite: random.chance(0.95),
          },
      evidence: random.chance(0.05) ? null : { url, seenOn },
      siteSaysNo: random.chance(0.05),
      today,
    };
  });
}
