// What the approach guard must answer, written by hand before the guard exists (TLFKS02a; design
// part 39, sections 5, 6.1, 6.2). The order of the noes and the duties: autobuild/archive/TLFK/steps/TLFKS02a.md,
// "The rule". The cases hold against `CASES_LAW`, never against `LAW`: that one may close a row.
import type {
  ApproachCase,
  ApproachNo,
  Duty,
  FinderChannel,
  LawRow,
  LawTable,
  LegalForm,
} from '../src/types.ts';

export type ApproachAnswer = { ok: true; duties: Duty[] } | { ok: false; because: ApproachNo };

/** The duties of every approach. */
const FOUR: Duty[] = ['who', 'postal_address', 'where_found', 'stop_link'];
/** With the United States among the countries. */
const FIVE: Duty[] = [...FOUR, 'is_advertising'];
const EVERY_FORM: LegalForm[] = ['legal_person', 'sole_trader', 'unknown'];

const row = (
  country: string,
  channel: FinderChannel,
  open: boolean,
  forms: LegalForm[] = ['legal_person'],
  duties: Duty[] = FOUR,
): LawRow => ({
  country,
  channel,
  open,
  forms: [...forms],
  duties: [...duties],
  // Made up: this table tests the guard and says nothing about the law.
  sources: [
    { page: `https://law.example/${country}`, section: '1', read: '2026-12-22', how: 'official' },
  ],
});

export const CASES_LAW: LawTable = [
  row('SE', 'email', true),
  row('FI', 'email', true),
  row('NO', 'email', true),
  row('FR', 'email', true),
  row('IE', 'email', true),
  row('GB', 'email', true),
  row('US', 'email', true, EVERY_FORM, FIVE),
  row('CA', 'email', true, EVERY_FORM),
  row('SE', 'call', true),
  row('FI', 'call', true),
  row('NO', 'call', true),
  row('FR', 'call', true),
  // Closed though they list forms: `open` decides, not the list.
  row('DE', 'email', false, EVERY_FORM),
  row('US', 'call', false, EVERY_FORM, FIVE),
  row('GB', 'call', false),
];

const URL = 'https://firm.example/about';
const GENERAL: ApproachCase['address'] = { kind: 'general', domainIsSite: true };
const PERSONAL: ApproachCase['address'] = { kind: 'personal', domainIsSite: true };
const ELSEWHERE: ApproachCase['address'] = { kind: 'general', domainIsSite: false };
/** Older than 30 days on the day of the base case. */
const OLD: ApproachCase['evidence'] = { url: URL, seenOn: '2026-01-01' };

/** A letter to a Swedish legal person that may go. */
const LETTER: ApproachCase = {
  channel: 'email',
  countries: ['SE'],
  legalForm: 'legal_person',
  address: GENERAL,
  evidence: { url: URL, seenOn: '2026-06-10' },
  siteSaysNo: false,
  today: '2026-06-15',
};
/** A call to a Swedish legal person that may be made. */
const CALL: ApproachCase = { ...LETTER, channel: 'call', address: null, evidence: null };

type Expected = Duty[] | ApproachNo;
type Named = { name: string; case: ApproachCase; expect: ApproachAnswer };

const named = (name: string, base: ApproachCase, change: Partial<ApproachCase>, e: Expected) => {
  const expect: ApproachAnswer = Array.isArray(e)
    ? { ok: true, duties: [...e] }
    : { ok: false, because: e };
  return { name, case: structuredClone({ ...base, ...change }), expect };
};
const letter = (name: string, change: Partial<ApproachCase>, e: Expected): Named =>
  named(`letter: ${name}`, LETTER, change, e);
const call = (name: string, change: Partial<ApproachCase>, e: Expected): Named =>
  named(`call: ${name}`, CALL, change, e);

/** One line per country or pair (codes with a space between): person, sole trader, unknown form. */
const forms = (
  make: typeof letter,
  codes: string,
  person: Expected,
  trader: Expected,
  unknown: Expected,
): Named[] => {
  const countries = codes.split(' ');
  return [
    make(`${codes}, legal person`, { countries, legalForm: 'legal_person' }, person),
    make(`${codes}, sole trader`, { countries, legalForm: 'sole_trader' }, trader),
    make(`${codes}, unknown form`, { countries, legalForm: 'unknown' }, unknown),
  ];
};
/** The day the address was seen and the day of the letter. */
const seen = (name: string, seenOn: string, today: string, e: Expected): Named =>
  letter(name, { evidence: { url: URL, seenOn }, today }, e);

export const LAW_CASES: Named[] = [
  // Every open row, with every form.
  ...forms(letter, 'SE', FOUR, 'legal_form', 'legal_form'),
  ...forms(letter, 'FI', FOUR, 'legal_form', 'legal_form'),
  ...forms(letter, 'NO', FOUR, 'legal_form', 'legal_form'),
  ...forms(letter, 'FR', FOUR, 'legal_form', 'legal_form'),
  ...forms(letter, 'IE', FOUR, 'legal_form', 'legal_form'),
  ...forms(letter, 'GB', FOUR, 'legal_form', 'legal_form'),
  ...forms(letter, 'US', FIVE, FIVE, FIVE),
  ...forms(letter, 'CA', FOUR, FOUR, FOUR),
  ...forms(call, 'SE', FOUR, 'legal_form', 'legal_form'),
  ...forms(call, 'FI', FOUR, 'legal_form', 'legal_form'),
  ...forms(call, 'NO', FOUR, 'legal_form', 'legal_form'),
  ...forms(call, 'FR', FOUR, 'legal_form', 'legal_form'),

  // Closed: a row that says so, though it lists the form.
  ...forms(letter, 'DE', 'country_closed', 'country_closed', 'country_closed'),
  ...forms(call, 'US', 'country_closed', 'country_closed', 'country_closed'),
  ...forms(call, 'GB', 'country_closed', 'country_closed', 'country_closed'),
  // Closed: no row for the channel, or none at all.
  call('IE has a row for letters only', { countries: ['IE'] }, 'country_closed'),
  call('CA has a row for letters only', { countries: ['CA'] }, 'country_closed'),
  call('DE has a closed row for letters only', { countries: ['DE'] }, 'country_closed'),
  letter('BE has no row', { countries: ['BE'] }, 'country_closed'),
  letter('NL has no row', { countries: ['NL'] }, 'country_closed'),
  letter('DK has no row', { countries: ['DK'] }, 'country_closed'),
  letter('PL has no row', { countries: ['PL'] }, 'country_closed'),
  // Closed: not the exact code.
  letter('se in small letters', { countries: ['se'] }, 'country_closed'),
  call('se in small letters', { countries: ['se'] }, 'country_closed'),
  letter('Us in mixed letters', { countries: ['Us'] }, 'country_closed'),
  letter('a space before the code', { countries: [' SE'] }, 'country_closed'),
  letter('three letters', { countries: ['SWE'] }, 'country_closed'),
  letter('UK is not the code of GB', { countries: ['UK'] }, 'country_closed'),
  letter('an empty code is a code nobody knows', { countries: [''] }, 'country_closed'),
  letter('a name every object has', { countries: ['constructor'] }, 'country_closed'),
  letter('two codes in one text', { countries: ['SE FI'] }, 'country_closed'),

  // No country.
  letter('no country', { countries: [] }, 'country_unknown'),
  call('no country', { countries: [] }, 'country_unknown'),

  // More than one country: every one must allow.
  ...forms(letter, 'SE US', FIVE, 'legal_form', 'legal_form'),
  ...forms(letter, 'US SE', FIVE, 'legal_form', 'legal_form'),
  ...forms(letter, 'US CA', FIVE, FIVE, FIVE),
  ...forms(letter, 'CA GB', FOUR, 'legal_form', 'legal_form'),
  ...forms(letter, 'US DE', 'country_closed', 'country_closed', 'country_closed'),
  ...forms(letter, 'DE US', 'country_closed', 'country_closed', 'country_closed'),
  ...forms(call, 'SE NO', FOUR, 'legal_form', 'legal_form'),
  letter('SE twice, each duty once', { countries: ['SE', 'SE'] }, FOUR),
  letter('US twice, each duty once', { countries: ['US', 'US'] }, FIVE),
  call('FI twice, each duty once', { countries: ['FI', 'FI'] }, FOUR),
  letter('three open countries', { countries: ['FR', 'IE', 'NO'] }, FOUR),
  letter('three open countries, the last US', { countries: ['FR', 'IE', 'US'] }, FIVE),
  letter('the third is closed', { countries: ['FR', 'IE', 'DE'] }, 'country_closed'),
  letter('the third is unknown to the table', { countries: ['FR', 'IE', 'XX'] }, 'country_closed'),
  letter('an open one and an empty code', { countries: ['SE', ''] }, 'country_closed'),
  letter('the same country in two spellings', { countries: ['SE', 'se'] }, 'country_closed'),
  call('SE with US', { countries: ['SE', 'US'] }, 'country_closed'),
  call('GB with SE', { countries: ['GB', 'SE'] }, 'country_closed'),
  call('SE with IE', { countries: ['SE', 'IE'] }, 'country_closed'),

  // The address, asked for letters only.
  letter('no address', { address: null }, 'address_kind'),
  letter('the address of a person', { address: PERSONAL }, 'address_kind'),
  letter('a general address on another domain', { address: ELSEWHERE }, 'address_kind'),
  letter(
    'the address of a person on another domain',
    { address: { kind: 'personal', domainIsSite: false } },
    'address_kind',
  ),
  letter('US, the address of a person', { countries: ['US'], address: PERSONAL }, 'address_kind'),
  letter('CA, on another domain', { countries: ['CA'], address: ELSEWHERE }, 'address_kind'),
  call('the address of a person', { address: PERSONAL }, FOUR),
  call('a general address on another domain', { address: ELSEWHERE }, FOUR),

  // The evidence, asked for letters only.
  letter('no evidence', { evidence: null }, 'no_evidence'),
  letter('US, no evidence', { countries: ['US'], evidence: null }, 'no_evidence'),
  letter('CA, no evidence', { countries: ['CA'], evidence: null }, 'no_evidence'),
  letter('an empty url', { evidence: { url: '', seenOn: '2026-06-10' } }, 'no_evidence'),
  letter('a url of spaces', { evidence: { url: ' \t\n', seenOn: '2026-06-10' } }, 'no_evidence'),
  call('neither address nor evidence', { address: null, evidence: null }, FOUR),
  call('old evidence', { address: GENERAL, evidence: OLD }, FOUR),
  call('evidence without a url', { evidence: { url: '', seenOn: '' } }, FOUR),

  // Its age.
  seen('seen today', '2026-06-15', '2026-06-15', FOUR),
  seen('seen yesterday', '2026-06-14', '2026-06-15', FOUR),
  seen('seen tomorrow', '2026-06-16', '2026-06-15', 'no_evidence'),
  seen('seen in a year', '2027-06-15', '2026-06-15', 'no_evidence'),
  seen('29 days', '2026-05-17', '2026-06-15', FOUR),
  seen('exactly 30 days', '2026-05-16', '2026-06-15', FOUR),
  seen('31 days', '2026-05-15', '2026-06-15', 'no_evidence'),
  seen('the same day a year ago', '2025-06-15', '2026-06-15', 'no_evidence'),
  seen('30 days over a February of 28', '2026-02-13', '2026-03-15', FOUR),
  seen('31 days over a February of 28', '2026-02-12', '2026-03-15', 'no_evidence'),
  seen('30 days over a February of 29', '2028-02-14', '2028-03-15', FOUR),
  seen('31 days over a February of 29', '2028-02-13', '2028-03-15', 'no_evidence'),
  seen('seen on a leap day, 30 days', '2028-02-29', '2028-03-30', FOUR),
  seen('seen on a leap day, 31 days', '2028-02-29', '2028-03-31', 'no_evidence'),
  seen('sent on a leap day, 30 days', '2028-01-30', '2028-02-29', FOUR),
  seen('sent on a leap day, 31 days', '2028-01-29', '2028-02-29', 'no_evidence'),
  seen('over the turn of the year, 1 day', '2026-12-31', '2027-01-01', FOUR),
  seen('over the turn of the year, 30 days', '2026-12-16', '2027-01-15', FOUR),
  seen('over the turn of the year, 31 days', '2026-12-15', '2027-01-15', 'no_evidence'),
  seen('seen tomorrow, next year', '2027-01-01', '2026-12-31', 'no_evidence'),
  seen('30 days over the start of summer time', '2026-03-11', '2026-04-10', FOUR),
  seen('31 days over the start of summer time', '2026-03-10', '2026-04-10', 'no_evidence'),
  seen('30 days over the end of summer time', '2026-10-11', '2026-11-10', FOUR),
  seen('31 days over the end of summer time', '2026-10-10', '2026-11-10', 'no_evidence'),

  // Days that are not real; today is close to what a lenient reader makes of them.
  seen('30 February', '2026-02-30', '2026-03-05', 'no_evidence'),
  seen('29 February of a common year', '2027-02-29', '2027-03-05', 'no_evidence'),
  seen('29 February of 2100', '2100-02-29', '2100-03-05', 'no_evidence'),
  seen('29 February of 2000', '2000-02-29', '2000-03-05', FOUR),
  seen('31 April', '2026-04-31', '2026-05-05', 'no_evidence'),
  seen('month 13', '2025-13-01', '2026-01-05', 'no_evidence'),
  seen('month 0', '2026-00-10', '2026-01-05', 'no_evidence'),
  seen('day 0', '2026-06-00', '2026-06-05', 'no_evidence'),
  seen('no leading zeros', '2026-6-1', '2026-06-05', 'no_evidence'),
  seen('a day with a time', '2026-06-01T00:00:00Z', '2026-06-05', 'no_evidence'),
  seen('a day with a space', ' 2026-06-01', '2026-06-05', 'no_evidence'),
  seen('day before month', '01-06-2026', '2026-06-05', 'no_evidence'),
  seen('an empty day', '', '2026-06-05', 'no_evidence'),
  seen('today is not real', '2026-02-27', '2026-02-30', 'no_evidence'),

  // The website said no: before everything else, whatever else is right or wrong.
  letter('the website says no', { siteSaysNo: true }, 'said_no'),
  letter('US, the website says no', { countries: ['US'], siteSaysNo: true }, 'said_no'),
  call('the website says no', { siteSaysNo: true }, 'said_no'),

  // Two noes at once: the first of the order wins. An empty list holds no closed country, so that
  // pair cannot occur: "no country" and "website" are paired with the no after it instead.
  letter('website, no country', { siteSaysNo: true, countries: [] }, 'said_no'),
  call('website, no country', { siteSaysNo: true, countries: [] }, 'said_no'),
  letter('website, closed', { siteSaysNo: true, countries: ['DE'] }, 'said_no'),
  letter('no country, form', { countries: [], legalForm: 'unknown' }, 'country_unknown'),
  call('no country, form', { countries: [], legalForm: 'sole_trader' }, 'country_unknown'),
  letter('no country, address', { countries: [], address: null }, 'country_unknown'),
  letter('no country, evidence', { countries: [], evidence: null }, 'country_unknown'),
  letter('closed, form', { countries: ['BE'], legalForm: 'sole_trader' }, 'country_closed'),
  call('closed, form', { countries: ['IE'], legalForm: 'unknown' }, 'country_closed'),
  ...forms(letter, 'SE DE', 'country_closed', 'country_closed', 'country_closed'),
  ...forms(call, 'SE US', 'country_closed', 'country_closed', 'country_closed'),
  letter('closed, address', { countries: ['DE'], address: PERSONAL }, 'country_closed'),
  letter('closed, evidence', { countries: ['DE'], evidence: null }, 'country_closed'),
  letter('form, address', { legalForm: 'unknown', address: PERSONAL }, 'legal_form'),
  letter('form, evidence', { legalForm: 'sole_trader', evidence: OLD }, 'legal_form'),
  letter('address, evidence', { address: PERSONAL, evidence: OLD }, 'address_kind'),
  letter('neither address nor evidence', { address: null, evidence: null }, 'address_kind'),
  letter(
    'every no but the first two',
    { countries: ['DE'], legalForm: 'unknown', address: null, evidence: null },
    'country_closed',
  ),
  letter(
    'every no at once',
    { siteSaysNo: true, countries: [], legalForm: 'unknown', address: null, evidence: null },
    'said_no',
  ),
];
