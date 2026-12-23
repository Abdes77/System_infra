// The invented people, organisations and sales every export is made of. Nobody and nothing here
// is real: domains and telephone numbers are only those set aside for examples. Other makers are
// built on these lists: add to the end of this file, never change what a list already gives.

/** Numbers from 0 up to 1, the same for the same seed: no clock and no `Math.random`. */
export function generator(seed: string): () => number {
  let state = 0x811c9dc5;
  for (const char of seed) state = Math.imul(state ^ (char.codePointAt(0) ?? 0), 0x01000193);
  // mulberry32
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One of a list, by a number of any size. */
export function nth<T>(list: readonly T[], n: number): T {
  const item = list[n % list.length];
  if (item === undefined) throw new Error('an empty list');
  return item;
}

const between = (next: () => number, low: number, high: number) =>
  low + Math.floor(next() * (high - low + 1));

const two = (n: number) => String(n).padStart(2, '0');

/** `YYYY-MM-DD`, so many days after 1 January 2024. */
export const dayAfter = (days: number): string =>
  new Date(Date.UTC(2024, 0, 1 + days)).toISOString().slice(0, 10);

/** What a clock on a wall in `zone` shows at an instant: `YYYY-MM-DD HH:mm`. */
export function wallTime(instant: string, zone: string): string {
  const parts = new Map(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date(instant))
      .map(({ type, value }) => [type, value]),
  );
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.get(type) ?? '';
  return `${part('year')}-${part('month')}-${part('day')} ${part('hour')}:${part('minute')}`;
}

// ---------- telephone numbers ----------

const AREA_CODES = ['212', '303', '312', '404', '415', '512', '617', '206'];

/** 555-0100 to 555-0199 of an ordinary area code; `n` from 0 to 799 gives 800 numbers. */
const american = (n: number) => `+1${nth(AREA_CODES, Math.floor(n / 100))}55501${two(n % 100)}`;
/** 070-174 06 05 to 99; `n` from 0 to 94. */
const swedishMobile = (n: number) => `+467017406${two(5 + n)}`;
/** 08-465 004 00 to 99 and 031-390 06 00 to 99; `n` from 0 to 99. */
const swedishOffice = (n: number) => (n % 2 ? `+463139006${two(n)}` : `+468465004${two(n)}`);

export type PhoneStyle = 'dashes' | 'brackets' | 'international';

/** A number as a person writes it. The first two styles are national, without a country. */
export function phoneText(e164: string, style: PhoneStyle): string {
  const us = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164);
  if (us) {
    const [, area, office, line] = us;
    if (style === 'dashes') return `${area}-${office}-${line}`;
    if (style === 'brackets') return `(${area}) ${office}-${line}`;
    return `+1 ${area} ${office} ${line}`;
  }
  const se = /^\+46(70|8|31)(\d{3})(\d{2,3})(\d{2})$/.exec(e164);
  if (!se) throw new Error(`no way to write ${e164}`);
  const [, area, ...groups] = se;
  return style === 'international'
    ? `+46 ${area} ${groups.join(' ')}`
    : `0${area}-${groups.join(' ')}`;
}

// ---------- organisations ----------

export interface Organisation {
  name: string;
  industry: string;
  domain: string;
  staff: number;
  street: string;
  /** A second line of the address, if any. */
  suite: string | null;
  city: string;
  state: string | null;
  postalCode: string;
  country: string;
  /** E.164. */
  phone: string;
}

type Place = [city: string, state: string | null, postalCode: string, country: string];
const PLACES: Place[] = [
  ['Austin', 'TX', '78701', 'United States'],
  ['Denver', 'CO', '80202', 'United States'],
  ['Göteborg', null, '411 03', 'Sweden'],
  ['Seattle', 'WA', '98101', 'United States'],
  ['Atlanta', 'GA', '30303', 'United States'],
  ['Boston', 'MA', '02108', 'United States'],
  ['Stockholm', null, '111 20', 'Sweden'],
  ['Chicago', 'IL', '60601', 'United States'],
];
const AMERICAN_STREETS = ['Larkspur Lane', 'Old Mill Road', 'Copperfield Avenue', 'Juniper Street'];
const SWEDISH_STREETS = ['Björkstigen', 'Ångbåtsgatan', 'Övre Kvarnvägen'];

const ORGANISATION_NAMES: [name: string, industry: string][] = [
  ['Brindlefax Joinery', 'Construction'],
  ['Quillmoor Analytics', 'Technology'],
  ['Tavrik & Daughters, Bakers', 'Food & Beverages'],
  ['Ösmo Kakelverk', 'Manufacturing'],
  ['Pellworth Dental', 'Healthcare'],
  ['Hazelgrip Tools', 'Retail'],
  ['Nordvinge Måleri', 'Construction'],
  ['Cobblewick Schoolhouse', 'Education'],
  ['Larkenby Accounts', 'Finance'],
  ["Fennimore's Lock Shop", 'Retail'],
  ['Svaltinge Åkeri', 'Logistics & Supply Chain'],
  ['Mirrowfield Gardens', 'Landscaping'],
  ['Dunstrake Roofing', 'Construction'],
  ['Ottermoss Software', 'Technology'],
  ['Klövertorp Bageri', 'Food & Beverages'],
  ['Wexcombe Vets', 'Veterinary'],
  ['Tamblyn-Roe Interiors', 'Design'],
  ['Garnetholm Plumbing', 'Construction'],
  ['Issvale Fisheries', 'Food & Beverages'],
  ['Pimlott Print Works', 'Printing'],
  ['Ravensåker Snickeri', 'Manufacturing'],
  ['Yarrowgate Cycles', 'Retail'],
  ['Hollin "Holly" Events', 'Events Services'],
  ['Merrowcote Loans', 'Finance'],
  ['Skålvinge Elteknik', 'Construction'],
  ['Thistlemere Hotel', 'Hospitality'],
  ['Copsewick Timber', 'Manufacturing'],
  ['Bexhollow Media', 'Other'],
  ['Vintermosa Trädgård', 'Landscaping'],
  ['Drumlin Physio', 'Healthcare'],
  ['Elverstone Glass', 'Manufacturing'],
  ['Jackdaw Lane Books', 'Retail'],
  ['Käringmossen Bygg', 'Construction'],
  ['Marlpit Cleaning', 'Facilities Services'],
  ['Norrwick Freight', 'Logistics & Supply Chain'],
  ['Pepperstow Kitchens', 'Construction'],
  ['Silvertarn Security', 'Security'],
  ['Tuvholmen Konsult', 'Consulting'],
  ['Upperfell Farm', 'Farming'],
  ['Wrenbury Tutors', 'Education'],
  ['Ågrenlunda Loftet', 'Hospitality'],
  ['Zellerby Optics', 'Healthcare'],
  ['Crickmere Motors', 'Automotive'],
  ['Lindqvist-Hale Arkitekter', 'Design'],
];

/** Letters and digits of ASCII, for addresses on the net. */
const ascii = (text: string) =>
  text
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

export const ORGANISATIONS: Organisation[] = (() => {
  const next = generator('organisations');
  return ORGANISATION_NAMES.map(([name, industry], i) => {
    const [city, state, postalCode, country] = nth(PLACES, i);
    const swedish = country === 'Sweden';
    const number = between(next, 1, 180);
    return {
      name,
      industry,
      domain: i % 11 === 4 ? `${ascii(name)}.example.com` : `${ascii(name)}.example`,
      staff: between(next, 1, i % 6 === 0 ? 2400 : 90),
      street: swedish
        ? `${nth(SWEDISH_STREETS, i)} ${number}`
        : `${number} ${nth(AMERICAN_STREETS, i)}`,
      suite: i % 5 === 1 ? `Floor ${between(next, 2, 9)}` : null,
      city,
      state,
      postalCode,
      country,
      phone: swedish ? swedishOffice(i) : american(400 + i * 7),
    };
  });
})();

// ---------- people ----------

export interface Person {
  first: string;
  last: string;
  title: string;
  /** A number in `ORGANISATIONS`; `null`: a private person. */
  organisation: number | null;
  email: string;
  /** E.164. */
  phone: string;
  mobile: string;
  /** The instant of the last talk, in UTC. */
  lastTalk: string;
}

const PERSON_NAMES: [first: string, last: string][] = [
  ['Åsa', 'Nordahl'],
  ['Colm', "O'Dell"],
  ['Anna-Karin', 'Björk-Hale'],
  ['Marguerite', 'Tansley'],
  ['Örjan', 'Sävblad'],
  ['Priya', 'Vellanoor'],
  ['Jonah', 'Whitcroft'],
  ['Håkan', 'Lindströmer'],
  ['Delphine', 'Arquette-Moss'],
  ['Tobias', 'Fennelly'],
  ['Märta', 'Ekenstig'],
  ['Luis', 'Carrabeza'],
  ['Hannah', 'Pettigrove'],
  ['Göran', 'Askelid'],
  ['Niamh', "D'Arbley"],
  ['Samuel', 'Okonwe'],
  ['Britt-Marie', 'Tallåsen'],
  ['Wendell', 'Harkaway'],
  ['Zofia', 'Mirkowska'],
  ['Elof', 'Rönnerdal'],
  ['Grace', 'Umberley'],
  ['Mattias', 'Hedåker'],
  ['Rosalind', 'Quint'],
  ['Ibrahim', 'Saleem'],
  ['Pär', 'Ångqvist'],
  ['Celeste', 'Dunmarrow'],
  ['Viktor', 'Stråle-Berg'],
  ['Imogen', 'Lathbury'],
  ['Ove', 'Källström'],
  ['Theodora', 'Pappasidis'],
  ['Kwame', 'Adusei'],
  ['Linnéa', 'Hjortås'],
  ['Barnaby', 'Croftwell'],
  ['Yuki', 'Tanemori'],
  ['Sölve', 'Brännare'],
  ['Agnes', 'Whitlowe'],
  ['Mikael', 'Östergårdh'],
  ['Joanna', "O'Farran"],
  ['Rutger', 'Vandersloot'],
  ['Ylva', 'Gränsjö'],
  ['Desmond', 'Applethwaite'],
  ['Freja', 'Månsbo'],
  ['Carter', 'Ellingsworth'],
  ['Kerstin', 'Åhlund'],
  ['Oliver', 'Stanmoor'],
  ['Beatrix', 'Nyqvarn'],
];
const TITLES = [
  'Owner',
  'Office Manager',
  'Head of Purchasing',
  'Project Lead, Buildings',
  'Platschef',
  'Bookkeeper',
  'Operations Director',
];

export const PEOPLE: Person[] = (() => {
  const next = generator('people');
  return PERSON_NAMES.map(([first, last], i) => {
    const organisation = i % 23 === 20 ? null : i % ORGANISATIONS.length;
    const employer = organisation === null ? null : nth(ORGANISATIONS, organisation);
    const swedish = employer?.country === 'Sweden';
    const talk = `${dayAfter(between(next, 200, 420))}T${two(between(next, 6, 16))}:${two(between(next, 0, 59))}`;
    return {
      first,
      last,
      title: nth(TITLES, between(next, 0, TITLES.length - 1)),
      organisation,
      email: `${ascii(first)}.${ascii(last)}@${employer?.domain ?? 'example.org'}`,
      phone: swedish ? swedishOffice(50 + i) : american(i * 5),
      mobile: swedish ? swedishMobile(i) : american(i * 5 + 1),
      lastTalk: `${talk}:00.000Z`,
    };
  });
})();

/** The people who work with the records: the users of the old system. */
export const STAFF: { name: string; email: string }[] = [
  { name: 'Ingrid Vale', email: 'ingrid.vale@northfold.example' },
  { name: 'Marcus Tell', email: 'marcus.tell@northfold.example' },
  { name: 'Sanna Öhrn', email: 'sanna.ohrn@northfold.example' },
];

// ---------- texts ----------

export const SHORT_NOTES = [
  'Wants the work done before the summer holidays.',
  'Asked for two prices: one with, one without the old doors.',
  'Prefers to be called after 3 pm.',
  'Said "yes, but not this month"; try again later.',
  'Key is with the neighbour, second door on the left.',
  'Needs a separate invoice for the garage; same address.',
  'Compare with the quote from last year.',
];

const PARAGRAPHS = [
  'We walked through the whole building together, from the cellar to the attic. The cellar is dry, but the north wall has a crack that runs from the window to the floor; it was filled once, "by a cousin", and has opened again. Someone who knows brickwork should look at it before anything heavy is moved in.',
  'The kitchen comes first. They want the sink under the window, the cooker on the inner wall, and room for a table where six people can sit. The drawings show 4.20 m between the walls, but I measured 4.12 m at the floor and 4.15 m at the ceiling, so the units have to be ordered to the smaller size.',
  'About money: the bank has said yes to the first half; the second half depends on the valuation, which comes in the spring. They asked whether the price could be split in three parts: at the order, when the units arrive, and when all is done. I said that this is possible, but that it must stand in the contract.',
  'Things they were unhappy with the last time: the painter came two days late, nobody called, and the hall was left full of boxes over a weekend. "We do not mind waiting," she said, "we mind not knowing." So: one person to call, one message every Friday, and no boxes in the hall.',
  'Access is not easy. The street is one-way, the lift takes four people or one door, not both, and the neighbours on the second floor work at night; no drilling before ten. The caretaker, whose office is in the yard, has the key to the gate, the electricity room and the roof.',
  'Next steps, in this order: send the measurements to the workshop; ask for the price of the oak and of the painted version; book the electrician for half a day; come back with a plan that has dates in it. They would like to see all of this at the kitchen table, on paper, and not as a link.',
  'Small things: the dog is friendly but loud; the bell does not work, so knock; coffee is always on. There is a photograph of the old kitchen on the wall by the stairs, taken when the house was new, and they would love it if the new cupboards looked "a little like that".',
];

/** A long note as people paste them: over 2,000 characters, with line breaks, quotes, commas, `;`. */
export const longNote = (first: number): string =>
  PARAGRAPHS.map((_, i) => nth(PARAGRAPHS, first + i)).join('\n\n');

// ---------- sales ----------

export interface Sale {
  name: string;
  /** A number in `ORGANISATIONS`, and one in `PEOPLE`: the person who asked. */
  organisation: number;
  person: number;
  state: 'open' | 'won' | 'lost';
  /** How far an open sale has come, 0 to 4; the words are the system's. */
  step: number;
  /** In whole minor units of the currency. */
  amount: number;
  currency: 'USD' | 'EUR' | 'SEK' | 'JPY';
  /** `YYYY-MM-DD`. */
  close: string;
  lostBecause: string | null;
  text: string;
}

const WORKS = [
  'New kitchen',
  'Yearly service',
  'Roof repair, north side',
  'Office fit-out',
  'Twelve oak doors',
  'Fönsterbyte',
  'Website & booking page',
];
const LOST_BECAUSE = ['Price too high', 'Chose somebody else', 'No answer; three calls'];

export const SALES: Sale[] = (() => {
  const next = generator('sales');
  return Array.from({ length: 42 }, (_, i): Sale => {
    const organisation = nth(PEOPLE, i).organisation ?? 0;
    const state = i % 7 === 3 ? 'lost' : i % 5 === 2 ? 'won' : 'open';
    const currency = i % 14 === 9 ? 'JPY' : i % 9 === 4 ? 'EUR' : i % 8 === 6 ? 'SEK' : 'USD';
    const whole = between(next, 4, 960) * 50;
    return {
      name: `${nth(WORKS, i)}, ${nth(ORGANISATIONS, organisation).name}`,
      organisation,
      person: i,
      state,
      step: between(next, 0, 4),
      amount: currency === 'JPY' ? whole * 100 : whole * 100 + (i % 4 === 1 ? 75 : 0),
      currency,
      close: dayAfter(between(next, 300, 640)),
      lostBecause: state === 'lost' ? nth(LOST_BECAUSE, i) : null,
      text: i % 13 === 6 ? longNote(i) : nth(SHORT_NOTES, i),
    };
  });
})();

// ---------- what several makers write ----------

/** The time zone of the workspace, and of the clock of every old system. */
export const ZONE = 'Europe/Stockholm';

/** When a record was made, on the clock of the account: `YYYY-MM-DD HH:mm`. */
export function createdAt(seed: string): () => string {
  const next = generator(seed);
  return () =>
    wallTime(
      new Date(Date.UTC(2023, 1, 1) + Math.floor(next() * 500 * 1440) * 60_000).toISOString(),
      ZONE,
    );
}

/** Plain digits with a point; the decimals only where there are any. */
export function amountText({ amount, currency }: Pick<Sale, 'amount' | 'currency'>): string {
  if (currency === 'JPY') return String(amount);
  return amount % 100 ? (amount / 100).toFixed(2) : String(amount / 100);
}

export const fullName = ({ first, last }: Pick<Person, 'first' | 'last'>) => `${first} ${last}`;

// ---------- for systems that link by name and hold the whole name in one column ----------

/** A second organisation of a name that is there already (number 33), in another town. */
export const SECOND_OF_A_NAME: Organisation = {
  name: 'Marlpit Cleaning',
  industry: 'Facilities Services',
  domain: 'marlpitcleaning-west.example',
  staff: 12,
  street: '7 Juniper Street',
  suite: null,
  city: 'Denver',
  state: 'CO',
  postalCode: '80202',
  country: 'United States',
  phone: american(750),
};

/** Names of more than two words; the last person works at `SECOND_OF_A_NAME`. */
export const LONGER_NAMES: Person[] = (
  [
    ['Elsa', 'von Tannhult', 'example.net'],
    ['Pieter', 'van der Quistmeer', 'example.net'],
    ['Mary Ellen', 'Prowse', 'example.org'],
    ['Nils Olof', 'Tegelström', SECOND_OF_A_NAME.domain],
  ] as const
).map(([first, last, domain], i) => ({
  first,
  last,
  title: nth(TITLES, i),
  organisation: domain === SECOND_OF_A_NAME.domain ? ORGANISATIONS.length : null,
  email: `${ascii(first)}.${ascii(last)}@${domain}`,
  phone: american(760 + i * 2),
  mobile: american(761 + i * 2),
  lastTalk: `${dayAfter(260 + i * 19)}T09:15:00.000Z`,
}));

// ---------- for systems with a lead list and a list of their own users ----------

/** People not yet customers: names put together anew from those above, at a company each. */
export const PROSPECTS: Person[] = PERSON_NAMES.map(([first], i) => {
  const [, last] = nth(PERSON_NAMES, i * 7 + 3);
  const employer = nth(ORGANISATIONS, i * 5 + 2);
  const swedish = employer.country === 'Sweden';
  return {
    first,
    last,
    title: nth(TITLES, i + 2),
    organisation: (i * 5 + 2) % ORGANISATIONS.length,
    email: `${ascii(first)}.${ascii(last)}@${ascii(employer.name)}-new.example`,
    phone: swedish ? swedishOffice(i) : american(200 + i * 3),
    mobile: swedish ? swedishMobile(46 + i) : american(200 + i * 3 + 1),
    lastTalk: `${dayAfter(220 + i * 4)}T10:40:00.000Z`,
  };
});

/** The people of the old system who have left, beside `STAFF`. */
export const FORMER_STAFF: { first: string; last: string; email: string; phone: string }[] = (
  [
    ['Algot', 'Brisling'],
    ['Perpetua', 'Lowndes'],
    ['Ragnhild', 'Söder'],
    ['Cormac', 'Vesey'],
    ['Liv', 'Ahlqvist-Orr'],
    ['Benedikt', 'Sallow'],
    ['Tindra', 'Ljunggren'],
    ['Rufus', "O'Keel"],
    ['Signe', 'Mörk'],
  ] as const
).map(([first, last], i) => ({
  first,
  last,
  email: `${ascii(first)}.${ascii(last)}@northfold.example`,
  phone: american(780 + i),
}));
