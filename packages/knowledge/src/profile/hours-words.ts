// The words the text reader of opening hours knows, in Swedish and English. Day names, the words
// that stand for several days, headings, and the words that show a line is about something else
// (a phone, a kitchen, a holiday, a season, an event).

/** Day names by the index of the day, Monday first. */
const NAMES: readonly (readonly string[])[] = [
  ['mån', 'måndag', 'måndagar', 'måndagen', 'mon', 'monday', 'mondays'],
  ['tis', 'tisdag', 'tisdagar', 'tisdagen', 'tue', 'tues', 'tuesday', 'tuesdays'],
  ['ons', 'onsdag', 'onsdagar', 'onsdagen', 'wed', 'weds', 'wednesday', 'wednesdays'],
  [
    'tor',
    'tors',
    'torsdag',
    'torsdagar',
    'torsdagen',
    'thu',
    'thur',
    'thurs',
    'thursday',
    'thursdays',
  ],
  ['fre', 'fredag', 'fredagar', 'fredagen', 'fri', 'friday', 'fridays'],
  ['lör', 'lördag', 'lördagar', 'lördagen', 'sat', 'saturday', 'saturdays'],
  ['sön', 'söndag', 'söndagar', 'söndagen', 'sun', 'sunday', 'sundays'],
];

export const DAY_WORDS: ReadonlyMap<string, number> = new Map(
  NAMES.flatMap((names, day) => names.map((name) => [name, day] as const)),
);

/** Day words that are also everyday words: alone in a sentence they prove nothing. */
export const WEAK_DAY_WORDS: ReadonlySet<string> = new Set([
  'ons',
  'wed',
  'tor',
  'fri',
  'sat',
  'sun',
]);

/** Words for several days that say something about hours wherever they stand near them. */
export const GROUP_WORDS: ReadonlySet<string> = new Set([
  'vardagar',
  'vardagarna',
  'weekdays',
  'helger',
  'helgen',
  'weekends',
  'weekend',
]);

const WEEKDAYS = [0, 1, 2, 3, 4];
const WEEKEND = [5, 6];
const EVERY = [0, 1, 2, 3, 4, 5, 6];

/** Words for several days, longest first where one begins another. An empty list: holidays. */
export const DAY_GROUPS: readonly (readonly [string, readonly number[]])[] = [
  ['alla dagar i veckan', EVERY],
  ['alla veckans dagar', EVERY],
  ['alla dagar', EVERY],
  ['varje dag', EVERY],
  ['seven days a week', EVERY],
  ['7 days a week', EVERY],
  ['every day', EVERY],
  ['everyday', EVERY],
  ['daily', EVERY],
  ['dagligen', EVERY],
  ['vardagar', WEEKDAYS],
  ['vardagarna', WEEKDAYS],
  ['weekdays', WEEKDAYS],
  ['helger', WEEKEND],
  ['helgen', WEEKEND],
  ['weekends', WEEKEND],
  ['weekend', WEEKEND],
  ['helgdagar', []],
  ['helgdag', []],
  ['röda dagar', []],
  ['public holidays', []],
  ['bank holidays', []],
  ['holidays', []],
];

export const CLOSED_PHRASES = ['closed', 'stängt', 'stängd', 'stängda'];

export const APPOINTMENT_PHRASES = [
  'endast enligt överenskommelse',
  'enligt överenskommelse',
  'efter överenskommelse',
  'endast tidsbokning',
  'efter tidsbokning',
  'by appointment only',
  'by appointment',
  'by prior appointment',
  'appointment only',
];

/** "other times by appointment": says nothing against the named days being all there is. */
export const REST_BY_APPOINTMENT: readonly string[] = [
  'övriga tider',
  'övriga dagar',
  'övrig tid',
  'annan tid',
  'other times',
  'other days',
  'eller',
  'or',
].flatMap((lead) => APPOINTMENT_PHRASES.map((phrase) => `${lead} ${phrase}`));

export const ALL_DAY_PHRASES = ['dygnet runt', '24 hours', '24 timmar', '24 h', '24h'];

export const HEADINGS = [
  'våra ordinarie öppettider',
  'ordinarie öppettider',
  'våra öppettider',
  'butikens öppettider',
  'öppettider',
  'öppet tider',
  'vi har öppet',
  'öppet',
  'our opening hours',
  'opening hours',
  'opening times',
  'our business hours',
  'business hours',
  'hours of operation',
  'our hours',
  'store hours',
  'hours',
  'we are open',
];

/** Words that may stand between days and times. */
export const FILLERS: ReadonlySet<string> = new Set([
  'kl',
  'klockan',
  'mellan',
  'from',
  'från',
  'open',
  'öppet',
]);

/** A word beginning with one of these names another service or another kind of time. */
const SERVICE_PREFIXES = [
  'telefon',
  'phone',
  'support',
  'kundtjänst',
  'kundservice',
  'växel',
  'chat',
  'jour',
  'akut',
  'emergency',
  'kök',
  'kitchen',
  'leverans',
  'deliver',
  'takeaway',
  'avhämtning',
  'lunch',
  'brunch',
  'frukost',
  'breakfast',
  'dinner',
  'middag',
  'incheck',
  'utcheck',
  'event',
  'evenemang',
  'konsert',
  'visning',
  'parkering',
  'parking',
  'sommar',
  'summer',
  'vinter',
  'winter',
  'semester',
  'helpline',
  'helpdesk',
  'hotline',
  'catering',
  'pickup',
  'upphämtning',
  'utlämning',
];
const SERVICE_WORDS = new Set(['tel', 'bar', 'baren', 'happy', 'check']);
const SERVICE_PHRASES = [
  ' customer service ',
  ' customer care ',
  ' call cent',
  ' pick up ',
  ' drive thru ',
  ' drive through ',
  // An event, though it begins as a heading does.
  ' öppet hus ',
  ' open house ',
  ' open day ',
];
/** "Ring oss", "Call us": the hours after it may be those of the phone. */
const CALL_WORDS = new Set(['ring', 'call']);

const HOLIDAY_PREFIXES = [
  'julafton',
  'juldag',
  'julen',
  'julhelg',
  'julvecka',
  'julöpp',
  'annandag',
  'nyår',
  'påsk',
  'långfredag',
  'midsommar',
  'trettondag',
  'pingst',
  'valborg',
  'helgdag',
  'storhelg',
  'avvikande',
  'ändrade',
  'tillfällig',
  'christmas',
  'xmas',
  'easter',
  'thanksgiving',
  'holiday',
  'skärtorsdag',
  'nationaldag',
  'allhelgona',
  'halloween',
  'ramadan',
  'hanukkah',
  'passover',
  'diwali',
  'höst',
  'sportlov',
  'vårlov',
  'autumn',
  'säsong',
  'lågsäsong',
  'högsäsong',
  'season',
  'specialöpp',
  'särskild',
  'undantag',
  'förkortad',
  'begränsad',
  'tempor',
];
/** Whole words only: a date or a month marks an exception or a season, as does "today". */
const HOLIDAY_WORDS = new Set(
  [
    'jul eid advent våren vårens idag today tomorrow imorgon',
    'januari februari mars april maj juni juli augusti september oktober november december',
    'january february march may june july august october',
    'jan feb apr jun aug sep sept okt oct nov dec',
  ]
    .join(' ')
    .split(' '),
);
const HOLIDAY_PHRASES = [
  ' new year',
  ' boxing day',
  ' good friday',
  ' memorial day',
  ' labour day',
  ' labor day',
  ' independence day',
  ' kristi himmel',
  ' alla helgon',
  ' röda dagar',
  ' i dag ',
  ' special hours',
  ' special opening',
  ' spring hours',
  ' fall hours',
];

export function namesService(words: readonly string[]): boolean {
  const joined = ` ${words.join(' ')} `;
  return (
    SERVICE_PHRASES.some((phrase) => joined.includes(phrase)) ||
    words.some(
      (word) => SERVICE_WORDS.has(word) || SERVICE_PREFIXES.some((p) => word.startsWith(p)),
    )
  );
}

export const asksToCall = (words: readonly string[]): boolean =>
  words.length <= 4 && words.some((word) => CALL_WORDS.has(word));

export function namesHoliday(words: readonly string[]): boolean {
  const joined = ` ${words.join(' ')} `;
  return (
    HOLIDAY_PHRASES.some((phrase) => joined.includes(phrase)) ||
    words.some(
      (word) => HOLIDAY_WORDS.has(word) || HOLIDAY_PREFIXES.some((p) => word.startsWith(p)),
    )
  );
}
