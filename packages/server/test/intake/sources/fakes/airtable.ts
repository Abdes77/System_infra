// A made-up Airtable for the kit (kit.ts): it answers as the section "Airtable facts" of
// autobuild/reports/TIMPVAS01.md says, read on Airtable's own pages on 25 December 2026, and was
// written before the connector and the source. What no page says is marked `not documented: <where
// it is from>`. Stricter than the vendor: it answers GET only, knows the query names a complete
// read needs and no other, and takes ids where the vendor also takes the names of tables, so that
// nothing the connector sends goes unseen. Everybody and everything in it is invented.
import type { Json, JsonObject } from '@erp/config';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import type { AnswerChange, FakeObject, FakeRow, FakeWorld, SourceFake } from '../kit.ts';

const HOST = 'api.airtable.com';
/** A personal access token: an id, a point, the secret. */
export const AIRTABLE_TOKEN = 'patPlantedToken01.planted-5c1e77a09b3d4f28';

// ---------- the ids: three letters and 14 characters (the number is not documented) ----------

const BOAT_YARD = 'appBoatYard000001';
const PRIVATE = 'appPrivate0000002';
const CLUBHOUSE = 'appClubhouse00003';
const BOATS = 'tblBoats000000001';
const VISITS = 'tblVisits00000002';
const ODDITIES = 'tblOddities000003';
const MEMBERS = 'tblMembers0000004';
const SALARIES = 'tblSalaries000005';

/** The ids of the bases and tables; `PRIVATE` is the base with `permissionLevel: 'none'`. */
export const AIRTABLE = {
  BOAT_YARD,
  PRIVATE,
  CLUBHOUSE,
  BOATS,
  VISITS,
  ODDITIES,
  MEMBERS,
  SALARIES,
} as const;

const numbered = (kind: string, name: string, n: number): string =>
  `${kind}${name}${String(n).padStart(14 - name.length, '0')}`;
/** The ids of records, such as `recBoat0000000001`. */
export const boat = (n: number): string => numbered('rec', 'Boat', n);
export const visit = (n: number): string => numbered('rec', 'Visit', n);
export const oddity = (n: number): string => numbered('rec', 'Odd', n);
export const member = (n: number): string => numbered('rec', 'Member', n);

const fld = (name: string): string => `fld${name.padEnd(14, '0')}`;
/** The ids of the fields. */
export const FIELD = {
  boatName: fld('BoatName'),
  length: fld('Length'),
  kind: fld('Kind'),
  tags: fld('Tags'),
  price: fld('Price'),
  fee: fld('Fee'),
  discount: fld('Discount'),
  launched: fld('Launched'),
  washed: fld('Washed'),
  insured: fld('Insured'),
  rating: fld('Rating'),
  crossing: fld('Crossing'),
  mail: fld('Mail'),
  website: fld('Website'),
  phone: fld('Phone'),
  log: fld('Log'),
  story: fld('Story'),
  visits: fld('Visits'),
  visitCount: fld('VisitCount'),
  number: fld('Number'),
  addedOn: fld('AddedOn'),
  changedOn: fld('ChangedOn'),
  madeBy: fld('MadeBy'),
  changedBy: fld('ChangedBy'),
  photos: fld('Photos'),

  title: fld('Title'),
  boat: fld('Boat'),
  follows: fld('Follows'),
  skipper: fld('Skipper'),
  crew: fld('Crew'),
  berth: fld('Berth'),
  summary: fld('Summary'),
  papers: fld('Papers'),
  boatNames: fld('BoatNames'),
  boatKinds: fld('BoatKinds'),
  boatVisits: fld('BoatVisits'),
  boatMakers: fld('BoatMakers'),
  boatPhotos: fld('BoatPhotos'),
  cost: fld('Cost'),
  paid: fld('Paid'),
  late: fld('Late'),
  route: fld('Route'),
  origin: fld('Origin'),
  open: fld('Open'),
  manualSort: fld('ManualSort'),
  mood: fld('Mood'),
  broken: fld('Broken'),

  oddName: fld('OddName'),
  oddNameAgain: fld('OddNameAgain'),
  proto: fld('Proto'),
  unnamed: fld('Unnamed'),
  ownId: fld('OwnId'),
  score: fld('Score'),
  ratio: fld('Ratio'),
  draft: fld('Draft'),
  found: fld('Found'),

  memberName: fld('MemberName'),
  memberMail: fld('MemberMail'),
  about: fld('About'),

  person: fld('Person'),
  amount: fld('Amount'),
} as const;

// ---------- the schema ----------

interface Table {
  id: string;
  name: string;
  /** In the order of the answers; the first one is the primary field. */
  fields: JsonObject[];
  /** In the order they were created. */
  records: JsonObject[];
}
interface Base {
  id: string;
  name: string;
  permissionLevel: string;
  tables: Table[];
}

const field = (id: string, name: string, type: string, options?: JsonObject): JsonObject => ({
  id,
  name,
  type,
  ...(options && { options }),
});
/** The options of a select, each with its id and, for all but the last, a colour. */
const choices = (...names: string[]): JsonObject => ({
  choices: names.map((name, i) => ({
    id: `sel${name.replace(/[^A-Za-z]/g, '').slice(0, 10)}${i}`.padEnd(17, '0'),
    name,
    ...(i < names.length - 1 && { color: 'blueLight2' }),
  })),
});
const DAY = { dateFormat: { name: 'iso', format: 'YYYY-MM-DD' } };
const MOMENT = { ...DAY, timeFormat: { name: '24hour', format: 'HH:mm' }, timeZone: 'utc' };
const TEXT = { type: 'singleLineText' };
const KINDS = choices('Sail', 'sail', 'Motor | electric');
const linksTo = (table: string, inverse?: string): JsonObject => ({
  linkedTableId: table,
  isReversed: false,
  prefersSingleRecordLink: table === BOATS,
  ...(inverse !== undefined && { inverseLinkFieldId: inverse }),
});
const formula = (text: string, result: JsonObject | null, isValid = true): JsonObject => ({
  isValid,
  formula: text,
  referencedFieldIds: isValid ? [FIELD.title] : null,
  result,
});
/** A lookup through the links `Boat`. */
const lookup = (fieldId: string, result: JsonObject): JsonObject => ({
  isValid: true,
  recordLinkFieldId: FIELD.boat,
  fieldIdInLinkedTable: fieldId,
  result,
});

const BOAT_FIELDS: JsonObject[] = [
  { ...field(FIELD.boatName, 'Name', 'singleLineText'), description: 'As painted on the hull' },
  field(FIELD.length, 'Length', 'number', { precision: 8 }),
  field(FIELD.kind, 'Kind', 'singleSelect', KINDS),
  field(FIELD.tags, 'Tags', 'multipleSelects', choices('Wood', 'wood', 'Blue|white', 'Old, dry')),
  field(FIELD.price, 'Price', 'currency', { precision: 2, symbol: '€' }),
  // A sign of many currencies.
  field(FIELD.fee, 'Fee', 'currency', { precision: 2, symbol: '$' }),
  field(FIELD.discount, 'Discount', 'percent', { precision: 1 }),
  field(FIELD.launched, 'Launched', 'date', DAY),
  field(FIELD.washed, 'Last washed', 'dateTime', MOMENT),
  field(FIELD.insured, 'Insured', 'checkbox', { icon: 'check', color: 'greenBright' }),
  field(FIELD.rating, 'Rating', 'rating', { icon: 'star', color: 'yellowBright', max: 5 }),
  field(FIELD.crossing, 'Crossing', 'duration', { durationFormat: 'h:mm' }),
  field(FIELD.mail, 'Mail', 'email'),
  field(FIELD.website, 'Website', 'url'),
  field(FIELD.phone, 'Phone', 'phoneNumber'),
  field(FIELD.log, 'Log', 'multilineText'),
  field(FIELD.story, 'Story', 'richText'),
  field(FIELD.visits, 'Visits', 'multipleRecordLinks', linksTo(VISITS, FIELD.boat)),
  field(FIELD.visitCount, 'Visit count', 'count', {
    isValid: true,
    recordLinkFieldId: FIELD.visits,
  }),
  field(FIELD.number, 'Number', 'autoNumber'),
  field(FIELD.addedOn, 'Added on', 'createdTime', {
    result: { type: 'dateTime', options: MOMENT },
  }),
  field(FIELD.changedOn, 'Changed on', 'lastModifiedTime', {
    isValid: true,
    referencedFieldIds: [],
    result: { type: 'date', options: DAY },
  }),
  field(FIELD.madeBy, 'Made by', 'createdBy'),
  field(FIELD.changedBy, 'Changed by', 'lastModifiedBy'),
  field(FIELD.photos, 'Photos', 'multipleAttachments', { isReversed: false }),
];

const VISIT_FIELDS: JsonObject[] = [
  field(FIELD.title, 'Title', 'singleLineText'),
  field(FIELD.boat, 'Boat', 'multipleRecordLinks', linksTo(BOATS, FIELD.visits)),
  // To its own table; such a link has no field on the other side.
  field(FIELD.follows, 'Follows', 'multipleRecordLinks', linksTo(VISITS)),
  field(FIELD.skipper, 'Skipper', 'singleCollaborator'),
  field(FIELD.crew, 'Crew', 'multipleCollaborators', {}),
  field(FIELD.berth, 'Berth', 'barcode'),
  field(FIELD.summary, 'Summary', 'aiText', {
    prompt: ['Sum up ', { field: { fieldId: FIELD.title } }],
    referencedFieldIds: [FIELD.title],
  }),
  field(FIELD.papers, 'Papers', 'multipleAttachments', { isReversed: true }),
  field(FIELD.boatNames, 'Boat names', 'multipleLookupValues', lookup(FIELD.boatName, TEXT)),
  field(
    FIELD.boatKinds,
    'Boat kinds',
    'multipleLookupValues',
    lookup(FIELD.kind, { type: 'singleSelect', options: KINDS }),
  ),
  field(
    FIELD.boatVisits,
    'Boat visits',
    'multipleLookupValues',
    lookup(FIELD.visits, { type: 'multipleRecordLinks', options: linksTo(VISITS, FIELD.boat) }),
  ),
  field(
    FIELD.boatMakers,
    'Boat makers',
    'multipleLookupValues',
    lookup(FIELD.madeBy, { type: 'createdBy' }),
  ),
  field(
    FIELD.boatPhotos,
    'Boat photos',
    'multipleLookupValues',
    lookup(FIELD.photos, { type: 'multipleAttachments', options: { isReversed: false } }),
  ),
  field(
    FIELD.cost,
    'Cost',
    'formula',
    formula('2 * 625.25', { type: 'currency', options: { precision: 2, symbol: 'SEK' } }),
  ),
  field(FIELD.paid, 'Paid', 'rollup', {
    isValid: true,
    recordLinkFieldId: FIELD.boat,
    fieldIdInLinkedTable: FIELD.fee,
    referencedFieldIds: [],
    result: { type: 'number', options: { precision: 1 } },
  }),
  field(
    FIELD.late,
    'Late',
    'formula',
    formula('1 = 1', { type: 'checkbox', options: { icon: 'check', color: 'redBright' } }),
  ),
  field(FIELD.route, 'Route', 'formula', formula(`{${FIELD.title}}`, TEXT)),
  field(FIELD.origin, 'Origin', 'externalSyncSource', choices('Harbour log', 'Office | old')),
  field(FIELD.open, 'Open', 'button'),
  // not documented: the type and its value are from pyairtable 3.5.1.
  field(FIELD.manualSort, 'Manual sort', 'manualSort'),
  // "We may add more field types in the future": invented.
  field(FIELD.mood, 'Mood', 'moodRing', { stones: 1 }),
  field(FIELD.broken, 'Broken', 'formula', formula('{gone} + 1', null, false)),
];

const NUMBER = { type: 'number', options: { precision: 2 } };
const ODD_FIELDS: JsonObject[] = [
  field(FIELD.oddName, 'Name', 'singleLineText'),
  field(FIELD.oddNameAgain, 'Name', 'singleLineText'),
  field(FIELD.proto, '__proto__', 'singleLineText'),
  field(FIELD.unnamed, '', 'formula', formula('"a"', TEXT)),
  field(FIELD.ownId, 'id', 'singleLineText'),
  field(FIELD.score, 'Score', 'formula', formula('6 * 7', NUMBER)),
  field(FIELD.ratio, 'Ratio', 'rollup', { isValid: true, result: NUMBER }),
  field(FIELD.draft, 'Draft', 'aiText', {}),
  field(FIELD.found, 'Found', 'multipleLookupValues', {
    isValid: true,
    recordLinkFieldId: null,
    fieldIdInLinkedTable: null,
    result: TEXT,
  }),
];

const MEMBER_FIELDS: JsonObject[] = [
  field(FIELD.memberName, 'Name', 'singleLineText'),
  field(FIELD.memberMail, 'Mail', 'email'),
  field(FIELD.about, 'About', 'multilineText'),
];

// ---------- the records ----------

const range = (from: number, to: number): number[] =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** Minutes after a fixed morning. */
const moment = (minute: number): string => new Date(Date.UTC(2026, 2, 2, 8, minute)).toISOString();
/** Boats 101 to 160 were brought in at one moment. */
const boatTime = (n: number): string => moment(n > 100 && n <= 160 ? 101 : n);
const visitTime = (n: number): string => moment(1_000 + n);
const ODD_TIME = '2026-03-20T09:30:00.000Z';
const MEMBER_TIME = '2026-03-21T10:00:00.000Z';

const record = (id: string, createdTime: string, fields: JsonObject): JsonObject => ({
  id,
  createdTime,
  fields,
});

const MAJA = { id: 'usrMajaLind000001', email: 'maja.lind@example.com', name: 'Maja Lind' };
/** Without an e-mail address. */
const NILS = { id: 'usrNilsAberg00002', name: 'Nils Åberg' };
/** Without a name: "may be omitted if the user hasn't created an account". */
const OLGA = { id: 'usrOlgaBerg000003', email: 'olga.berg@example.com' };
/** Of whom nothing but the id is told. */
const NOBODY = { id: 'usrNobody00000004' };

const attachment = (id: string, filename: string, type: string, size: number): JsonObject => ({
  id,
  url: `https://v5.airtableusercontent.com/made-up/${id}`,
  filename,
  size,
  type,
  ...(type.startsWith('image/') && {
    width: 640,
    height: 480,
    thumbnails: {
      small: { url: `https://v5.airtableusercontent.com/made-up/s/${id}`, width: 48, height: 36 },
    },
  }),
});
const FRONT = attachment('attBoatFront00001', 'front.jpg', 'image/jpeg', 48_213);
const PLAN = attachment('attBoatPlan000001', 'plan | v2.pdf', 'application/pdf', 9_216);

/** 20,000 characters. */
const LONG = `${'Long log. '.repeat(1_999)}The end...`;

/** The ordinary boats; those left out are written out by hand. */
const PLAIN_BOATS = range(4, 339).filter((n) => n !== 131);
const boats = (): JsonObject[] => [
  record(boat(1), boatTime(1), {
    [FIELD.boatName]: 'Alva "Queen" | second',
    [FIELD.length]: 12.5,
    [FIELD.kind]: 'sail',
    [FIELD.tags]: ['Wood', 'Blue|white', 'Old, dry'],
    [FIELD.price]: 98_500.75,
    [FIELD.fee]: 40,
    [FIELD.discount]: 0.125,
    [FIELD.launched]: '2019-05-04',
    [FIELD.washed]: '2026-03-01T07:30:00.000Z',
    [FIELD.insured]: true,
    [FIELD.rating]: 4,
    [FIELD.crossing]: 5_400,
    [FIELD.mail]: 'alva@example.com',
    [FIELD.website]: 'alva.example.com/boats?id=1',
    [FIELD.phone]: '+46 31 555 01 01',
    [FIELD.log]: LONG,
    [FIELD.story]: '**Bold** start\n\n- one\n- "two"\n[ ] three 🚤\n',
    [FIELD.visits]: [visit(1), visit(2)],
    [FIELD.visitCount]: 2,
    [FIELD.number]: 1,
    [FIELD.addedOn]: boatTime(1),
    [FIELD.changedOn]: '2026-03-05',
    [FIELD.madeBy]: MAJA,
    [FIELD.changedBy]: NILS,
    [FIELD.photos]: [FRONT, PLAN],
  }),
  record(boat(2), boatTime(2), {
    [FIELD.boatName]: 'قارب أزرق 🚤',
    [FIELD.length]: 0.00000012,
    // Chosen once, no longer in the schema.
    [FIELD.kind]: 'Rowing | old',
    [FIELD.tags]: ['wood'],
    [FIELD.price]: 0,
    [FIELD.log]: 'Line one\r\nline "two" | three\ttab \\ end',
    [FIELD.visits]: [visit(3)],
    [FIELD.visitCount]: 1,
    [FIELD.number]: 2,
    [FIELD.addedOn]: boatTime(2),
    [FIELD.madeBy]: NILS,
    [FIELD.changedBy]: MAJA,
  }),
  record(boat(3), boatTime(3), {
    [FIELD.boatName]: 'Boat 3',
    [FIELD.length]: -3,
    [FIELD.kind]: 'Sail',
    [FIELD.fee]: 12.25,
    [FIELD.discount]: 1,
    [FIELD.visits]: [visit(3)],
    [FIELD.visitCount]: 1,
    [FIELD.number]: 3,
    [FIELD.addedOn]: boatTime(3),
  }),
  // Nothing in it at all.
  record(boat(131), boatTime(131), {}),
  record(boat(340), boatTime(340), {
    [FIELD.boatName]: 'Boat 340',
    [FIELD.kind]: 'Motor | electric',
    [FIELD.number]: 340,
    [FIELD.addedOn]: boatTime(340),
    [FIELD.photos]: [attachment('attBoatLast000340', 'last.png', 'image/png', 512)],
  }),
  ...PLAIN_BOATS.map((n) =>
    record(boat(n), boatTime(n), {
      [FIELD.boatName]: `Boat ${n}`,
      [FIELD.number]: n,
      [FIELD.addedOn]: boatTime(n),
      ...(n <= 130 && { [FIELD.visits]: [visit(n)], [FIELD.visitCount]: 1 }),
    }),
  ),
];

const PLAIN_VISITS = range(4, 129);
const visits = (): JsonObject[] => [
  record(visit(1), visitTime(1), {
    [FIELD.title]: 'Spring check',
    [FIELD.boat]: [boat(1)],
    [FIELD.follows]: [visit(2), visit(3)],
    [FIELD.skipper]: MAJA,
    [FIELD.crew]: [MAJA, NILS, OLGA],
    [FIELD.berth]: { text: 'B-17|4', type: 'code39' },
    [FIELD.summary]: { state: 'generated', value: 'All "well" | dry.', isStale: false },
    [FIELD.papers]: [attachment('attVisitForm00001', 'form.pdf', 'application/pdf', 120_000)],
    [FIELD.boatNames]: ['Alva "Queen" | second'],
    [FIELD.boatKinds]: ['sail'],
    [FIELD.boatVisits]: [visit(1), visit(2)],
    [FIELD.boatMakers]: [MAJA],
    [FIELD.boatPhotos]: [FRONT, PLAN],
    [FIELD.cost]: 1_250.5,
    [FIELD.paid]: 900,
    [FIELD.late]: true,
    // "string | number | true | array<string | number>", also where the schema says one text.
    [FIELD.route]: ['Dock', 'Reef | outer'],
    [FIELD.origin]: 'Harbour log',
    [FIELD.open]: { label: 'Open', url: 'https://example.com/visits/1' },
    [FIELD.manualSort]: 'a0',
    [FIELD.mood]: { colour: 'teal', levels: [1, 2] },
    [FIELD.broken]: { error: '#ERROR!' },
  }),
  record(visit(2), visitTime(2), {
    [FIELD.title]: 'Second look',
    [FIELD.boat]: [boat(1)],
    [FIELD.follows]: [visit(1)],
    [FIELD.skipper]: NILS,
    [FIELD.crew]: [NOBODY],
    [FIELD.berth]: { text: '9' },
    [FIELD.boatNames]: ['Alva "Queen" | second'],
    [FIELD.cost]: 0,
    [FIELD.route]: 'Dock | straight',
    [FIELD.origin]: 'Office | old',
    [FIELD.open]: { label: 'Open', url: null },
  }),
  record(visit(3), visitTime(3), {
    [FIELD.title]: 'Two at once',
    // Two, although the field prefers one.
    [FIELD.boat]: [boat(2), boat(3)],
    [FIELD.boatNames]: ['قارب أزرق 🚤', 'Boat 3'],
    [FIELD.boatKinds]: ['Rowing | old', 'Sail'],
    [FIELD.boatMakers]: [NILS],
  }),
  record(visit(130), visitTime(130), {
    [FIELD.title]: 'Visit 130',
    [FIELD.boat]: [boat(130)],
    [FIELD.boatNames]: ['Boat 130'],
    [FIELD.papers]: [
      attachment('attVisitBill00130', 'فاتورة.pdf', 'application/pdf', 2_048),
      attachment('attVisitNote00130', 'note.txt', 'text/plain', 1),
    ],
  }),
  ...PLAIN_VISITS.map((n) =>
    record(visit(n), visitTime(n), {
      [FIELD.title]: `Visit ${n}`,
      [FIELD.boat]: [boat(n)],
      [FIELD.boatNames]: [`Boat ${n}`],
    }),
  ),
];

// not documented: that a computed cell in error is an object with `error` or with `specialValue`
// and nothing else is from the types of pyairtable 3.5.1, the words in them are from memory.
const FAILED = { error: '#ERROR!' };
const NOT_A_NUMBER = { specialValue: 'NaN' };
const INFINITE = { specialValue: 'Infinity' };

const PLAIN_ODDITIES = range(6, 12);
const oddities = (): JsonObject[] => [
  record(oddity(1), ODD_TIME, {
    [FIELD.oddName]: 'Odd 1',
    [FIELD.oddNameAgain]: 'the other name',
    [FIELD.proto]: 'only a name',
    [FIELD.unnamed]: 'of a field without a name',
    [FIELD.ownId]: 'A-1',
    [FIELD.score]: 42,
    [FIELD.ratio]: 0.5,
    [FIELD.draft]: { state: 'generated', value: 'Ready', isStale: true },
    [FIELD.found]: ['x|y', 7, true],
  }),
  record(oddity(2), ODD_TIME, {
    [FIELD.oddName]: 'Odd 2',
    [FIELD.score]: FAILED,
    [FIELD.ratio]: NOT_A_NUMBER,
    // The text of the last time is still there.
    [FIELD.draft]: { state: 'loading', value: 'half a te', isStale: true },
  }),
  record(oddity(3), ODD_TIME, {
    [FIELD.oddName]: 'Odd 3',
    [FIELD.score]: INFINITE,
    [FIELD.ratio]: FAILED,
    [FIELD.draft]: { state: 'error', errorType: 'emptyDependency', value: null, isStale: false },
  }),
  record(oddity(4), ODD_TIME, {
    [FIELD.oddName]: 'Odd 4',
    [FIELD.unnamed]: FAILED,
    [FIELD.score]: 0,
    [FIELD.draft]: { state: 'empty', value: null, isStale: false },
    [FIELD.found]: [FAILED],
  }),
  record(oddity(5), ODD_TIME, { [FIELD.oddNameAgain]: 'without the first' }),
  ...PLAIN_ODDITIES.map((n) => record(oddity(n), ODD_TIME, { [FIELD.oddName]: `Odd ${n}` })),
];

const members = (): JsonObject[] => [
  record(member(1), MEMBER_TIME, {
    [FIELD.memberName]: 'Alva Aspvik',
    [FIELD.memberMail]: 'alva.aspvik@example.com',
    [FIELD.about]: 'Likes\nquiet water',
  }),
  record(member(2), MEMBER_TIME, { [FIELD.memberName]: 'Bosse Brolund' }),
  record(member(3), MEMBER_TIME, {
    [FIELD.memberName]: 'Cilla Castberg',
    // "not guaranteed valid"
    [FIELD.memberMail]: 'cilla at example.com',
  }),
];

const basesOfAll = (): Base[] => [
  {
    id: BOAT_YARD,
    name: 'Boat yard',
    permissionLevel: 'create',
    tables: [
      { id: BOATS, name: 'Boats', fields: BOAT_FIELDS, records: boats() },
      { id: VISITS, name: 'Visits', fields: VISIT_FIELDS, records: visits() },
      { id: ODDITIES, name: 'Oddities', fields: ODD_FIELDS, records: oddities() },
    ],
  },
  {
    id: PRIVATE,
    name: 'Private',
    permissionLevel: 'none',
    tables: [
      {
        id: SALARIES,
        name: 'Salaries',
        fields: [
          field(FIELD.person, 'Person', 'singleLineText'),
          field(FIELD.amount, 'Amount', 'number', { precision: 0 }),
        ],
        records: [record(numbered('rec', 'Pay', 1), MEMBER_TIME, { [FIELD.person]: 'never seen' })],
      },
    ],
  },
  {
    id: CLUBHOUSE,
    name: 'Club "house" 🏠',
    permissionLevel: 'read',
    tables: [{ id: MEMBERS, name: 'Members', fields: MEMBER_FIELDS, records: members() }],
  },
];

// ---------- the answers ----------

const json = (status: number, body: JsonObject): TestReply => ({
  status,
  headers: { 'content-type': 'application/json; charset=utf-8' },
  body: JSON.stringify(body),
});
const refused = (status: number, type: string, message?: string): TestReply =>
  json(status, { error: { type, ...(message !== undefined && { message }) } });

const MISSING_PATH = json(404, { error: 'NOT_FOUND' });
/** For what is missing and for what may not be read: the answer does not tell which. */
const MISSING_MODEL = refused(
  403,
  'INVALID_PERMISSIONS_OR_MODEL_NOT_FOUND',
  'Invalid permissions, or the requested model was not found. Check that both your user and your ' +
    'token have the required permissions, and that the model names and/or ids are correct.',
);
// The word stands on the page of errors.
// not documented: that a wrong query name or value gets it, which is from memory.
const WRONG_QUERY = refused(
  422,
  'INVALID_REQUEST_UNKNOWN',
  'Invalid request: parameter validation failed. Check your request data.',
);
// The page of records names it for a read of records.
// not documented: that the list of bases answers so too, which is an assumption.
const NO_ITERATOR = refused(422, 'LIST_RECORDS_ITERATOR_NOT_AVAILABLE');

const RATE_TEXT = 'Rate limit exceeded. Please try again later';
/** The forms of a 429. */
const TOO_FAST = {
  error: refused(429, 'RATE_LIMIT_REACHED', RATE_TEXT),
  // not documented: from what a third party shows of its answers.
  errors: json(429, { errors: [{ error: 'RATE_LIMIT_REACHED', message: RATE_TEXT }] }),
  // The word is documented.
  // not documented: the form of the body around it, taken from the other errors.
  spent: refused(429, 'PUBLIC_API_BILLING_LIMIT_EXCEEDED', 'The monthly API limit is reached.'),
};

/** Whose time a world counts by; `kitClock()` is one. */
export interface AirtableClock {
  now(): Date;
  advance(ms: number): void;
}

/** What a request takes on `AirtableOptions.clock`, and on the clock of the kit (kit.ts). */
const ANSWER_MS = 50;
const KIT_REQUEST_MS = 200;

/**
 * The clock of a started source without the 200 ms the kit moves it for each request, so that a
 * world with `perSecond` sees the waits only: `s.clock` itself would hide a loop that never waits.
 * `started` is asked late, since the kit makes the world before `startSource` answers.
 */
export function clockOfWaits(
  started: () => { clock: Pick<AirtableClock, 'now'>; handed: readonly unknown[] },
): AirtableClock {
  let moved = 0;
  return {
    now() {
      const { clock, handed } = started();
      return new Date(clock.now().getTime() - KIT_REQUEST_MS * handed.length + moved);
    },
    advance(ms) {
      moved += ms;
    },
  };
}

/** A number of a request counts from 1 over all requests of the world with a good token. */
export interface AirtableOptions {
  /** Every read without an offset starts in another order: "the order of records is arbitrary". */
  order?: 'changing';
  /**
   * An offset is taken only with the `pageSize` it was given for.
   * not documented: whether Airtable does so.
   */
  offsetPerSize?: boolean;
  /** An iterator nobody asked for this many seconds of `clock` is gone. */
  offsetDies?: number;
  /** So many requests a second to one base; one more and the base refuses all for 30 seconds. */
  perSecond?: number;
  /** Each answer moves it by 50 ms. With `offsetDies` or `perSecond` it must be there. */
  clock?: AirtableClock;
  /** Bases on one page. The vendor gives 1,000. */
  basesPerPage?: number;
  /** Refuses `count` requests in this form of a 429, after the first `after` (default 0). */
  tooFast?: { form: keyof typeof TOO_FAST; count: number; after?: number };
  /** A base that is listed as readable, but whose tables are 403. */
  hiddenBase?: string;
  /** From the request with the number `from` on, this table is gone: not in its base, and 403. */
  lostTable?: { table: string; from: number };
  /** A table without a record. */
  emptyTable?: string;
  /** No base is listed, as when a company blocks the integration. */
  noBases?: boolean;
}

export interface AirtableWorld extends FakeWorld {
  /** Someone adds a record to an object: its id. */
  addRow(object: string): string;
}

/** A list as it was at its first page; the offsets given out go on in it. */
interface Iterator {
  path: string;
  ids: readonly string[];
  /** The last id of each page given, with the sizes it was given for. */
  given: Map<string, Set<number>>;
  usedAt: number;
}

/** A number made of an id and a turn: near ids, and near turns, give numbers far apart. */
function scattered(id: string, turn: number): number {
  let n = 0x811c9dc5 ^ turn;
  for (const char of id) n = Math.imul(n ^ char.charCodeAt(0), 0x01000193);
  n = Math.imul(n ^ (n >>> 15), 0x85ebca6b);
  return (n ^ (n >>> 13)) >>> 0;
}

/** The order of one turn: neither that of the records' making nor that of another turn. */
const mixed = (ids: readonly string[], turn: number): string[] =>
  [...ids].sort((a, b) => scattered(a, turn) - scattered(b, turn));

const WHOAMI = '/v0/meta/whoami';
const BASES = '/v0/meta/bases';
const TABLES_PATH = /^\/v0\/meta\/bases\/(app[A-Za-z0-9]+)\/tables$/;
const RECORDS_PATH = /^\/v0\/(app[A-Za-z0-9]+)\/(tbl[A-Za-z0-9]+)$/;
/** "Airtable's API only accepts request with a URL shorter than 16,000 characters." */
const ADDRESS_CHARS = 16_000;
const PAGE = 100;

/** The query, or `null` when a name is not one of `names`, or stands there twice. */
function queryOf(req: RecordedRequest, names: readonly string[]): Record<string, string> | null {
  const at = req.url.indexOf('?');
  const pairs = at < 0 ? [] : [...new URLSearchParams(req.url.slice(at + 1))];
  const seen = new Set(pairs.map(([name]) => name));
  if (seen.size !== pairs.length || [...seen].some((name) => !names.includes(name))) return null;
  return Object.fromEntries(pairs);
}

const sizeOf = (text: string | undefined): number | null => {
  if (text === undefined) return PAGE;
  return /^[1-9]\d{0,2}$/.test(text) && Number(text) <= PAGE ? Number(text) : null;
};

const objectKey = (base: string, table: string): string => `${base}:${table}`;

export function airtableWorld(options: AirtableOptions = {}): AirtableWorld {
  const { clock, perSecond, offsetDies, hiddenBase, lostTable, emptyTable, tooFast } = options;
  if (clock === undefined && (perSecond !== undefined || offsetDies !== undefined)) {
    throw new Error('airtableWorld: perSecond and offsetDies need a clock');
  }
  // Nothing of one world is seen in another.
  const bases = structuredClone(basesOfAll());
  const tables = new Map(
    bases.flatMap((base) => base.tables.map((table) => [objectKey(base.id, table.id), table])),
  );
  const tableIds = [...tables.values()].map((table) => table.id);
  for (const id of [lostTable?.table, emptyTable]) {
    if (id !== undefined && !tableIds.includes(id))
      throw new Error(`airtableWorld: no table ${id}`);
  }
  if (hiddenBase !== undefined && !bases.some((base) => base.id === hiddenBase)) {
    throw new Error(`airtableWorld: no base ${hiddenBase}`);
  }
  for (const table of tables.values()) if (table.id === emptyTable) table.records = [];

  const iterators = new Map<string, Iterator>();
  const pace = new Map<string, { sent: number[]; until: number }>();
  let [requests, turns, made, added] = [0, 0, 0, 0];
  const nowMs = (): number => clock?.now().getTime() ?? 0;

  /**
   * A page of the list at `path`, or `null` for an offset that is not taken. `now` gives the ids
   * that are there now, in the order of a read that starts.
   * An offset is `itr<14>/<last id of the page>`.
   * not documented: the page of bases shows one offset of this form, that those of records have it
   * is from memory; what a deleted or a new record does to an iterator, and how long it lives
   * ("client inactivity or server restarts"), no page says.
   */
  function pageOf(
    path: string,
    now: () => string[],
    size: number,
    offset?: string,
  ): { ids: string[]; next: JsonObject } | null {
    let name: string;
    let iterator: Iterator;
    let start = 0;
    if (offset === undefined) {
      made += 1;
      name = numbered('itr', 'Turn', made);
      iterator = { path, ids: now(), given: new Map(), usedAt: 0 };
      iterators.set(name, iterator);
    } else {
      const [first = '', last = '', ...more] = offset.split('/');
      const known = iterators.get(first);
      const sizes = known?.given.get(last);
      if (known === undefined || sizes === undefined || more.length > 0) return null;
      if (known.path !== path || (options.offsetPerSize && !sizes.has(size))) return null;
      if (offsetDies !== undefined && nowMs() - known.usedAt > offsetDies * 1_000) return null;
      name = first;
      iterator = known;
      start = known.ids.indexOf(last) + 1;
    }
    iterator.usedAt = nowMs();
    const there = new Set(now());
    const rest = iterator.ids.slice(start).filter((id) => there.has(id));
    const ids = rest.slice(0, size);
    const last = ids.at(-1);
    if (last === undefined || rest.length === ids.length) return { ids, next: {} };
    iterator.given.set(last, (iterator.given.get(last) ?? new Set()).add(size));
    return { ids, next: { offset: `${name}/${last}` } };
  }

  /** "5 requests per second per base", then 30 seconds of refusals. */
  function isTooFast(base: string): boolean {
    if (perSecond === undefined) return false;
    const now = nowMs();
    const state = pace.get(base) ?? { sent: [], until: Number.NEGATIVE_INFINITY };
    pace.set(base, state);
    if (now < state.until) return true;
    state.sent = state.sent.filter((at) => now - at < 1_000);
    if (state.sent.length >= perSecond) {
      state.until = now + 30_000;
      state.sent = [];
      return true;
    }
    state.sent.push(now);
    return false;
  }

  function listBases(req: RecordedRequest): TestReply {
    const query = queryOf(req, ['offset']);
    if (query === null) return WRONG_QUERY;
    const all = options.noBases ? [] : bases;
    const ids = () => all.map((base) => base.id);
    const page = pageOf(BASES, ids, options.basesPerPage ?? 2, query.offset);
    if (page === null) return NO_ITERATOR;
    const listed = all.filter((base) => page.ids.includes(base.id));
    return json(200, {
      bases: listed.map(({ id, name, permissionLevel }) => ({ id, name, permissionLevel })),
      ...page.next,
    });
  }

  const isLost = (table: string): boolean =>
    lostTable !== undefined && lostTable.table === table && requests >= lostTable.from;

  /** A base whose tables may be read. */
  const openBase = (id: string): Base | undefined =>
    options.noBases || id === hiddenBase
      ? undefined
      : bases.find((base) => base.id === id && base.permissionLevel !== 'none');

  function listTables(req: RecordedRequest, baseId: string): TestReply {
    const base = openBase(baseId);
    if (base === undefined) return MISSING_MODEL;
    if (queryOf(req, []) === null) return WRONG_QUERY;
    const there = base.tables.filter((table) => !isLost(table.id));
    return json(200, {
      tables: there.map(({ id, name, fields }) => ({
        id,
        name,
        primaryFieldId: fields[0]?.id ?? null,
        fields,
        views: [{ id: `viw${id.slice(3)}`, name: 'Grid view', type: 'grid' }],
      })),
    });
  }

  function listRecords(req: RecordedRequest, baseId: string, tableId: string): TestReply {
    const table = openBase(baseId)?.tables.find(({ id }) => id === tableId && !isLost(id));
    if (table === undefined) return MISSING_MODEL;
    const query = queryOf(req, ['pageSize', 'offset', 'returnFieldsByFieldId']);
    const size = sizeOf(query?.pageSize);
    // Without it the names of the fields are the keys, and a renamed field is lost.
    if (query === null || size === null || query.returnFieldsByFieldId !== 'true') {
      return WRONG_QUERY;
    }
    if (query.offset === undefined && options.order === 'changing') turns += 1;
    const ids = () =>
      mixed(
        table.records.map((row) => row.id as string),
        turns,
      );
    const page = pageOf(req.path, ids, size, query.offset);
    if (page === null) return NO_ITERATOR;
    const byId = new Map(table.records.map((row) => [row.id, row]));
    return json(200, { records: page.ids.map((id) => byId.get(id) as JsonObject), ...page.next });
  }

  function answerTo(req: RecordedRequest, tokens: ReadonlySet<string>): TestReply {
    if (req.headers.host?.replace(/:443$/, '') !== HOST) return MISSING_PATH;
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    // The two words are those of the support page, in the form of the other errors. It names the
    // first one also for a personal token cut off before its point.
    if (token === undefined || /^pat[^.]*$/.test(token)) {
      return refused(401, 'AUTHENTICATION_REQUIRED');
    }
    if (!tokens.has(token)) return refused(401, 'UNAUTHORIZED', 'Invalid authentication token');
    requests += 1;
    if (tooFast !== undefined) {
      const { form, count, after = 0 } = tooFast;
      if (requests > after && requests <= after + count) return TOO_FAST[form];
    }
    // not documented: what a wrong method or a too long address is answered.
    if (req.method !== 'GET') return MISSING_PATH;
    if (`https://${HOST}${req.url}`.length >= ADDRESS_CHARS) {
      return refused(413, 'REQUEST_TOO_LARGE');
    }
    if (req.path === WHOAMI) {
      if (queryOf(req, []) === null) return WRONG_QUERY;
      // The scopes are told of a sign-in only; the e-mail address needs a scope nobody asked for.
      const scopes = ['data.records:read', 'schema.bases:read'];
      return json(200, { id: MAJA.id, ...(token !== AIRTABLE_TOKEN && { scopes }) });
    }
    if (req.path === BASES) return listBases(req);
    const ofTables = TABLES_PATH.exec(req.path);
    const ofRecords = RECORDS_PATH.exec(req.path);
    const base = ofTables?.[1] ?? ofRecords?.[1];
    if (base === undefined) return MISSING_PATH;
    if (isTooFast(base)) return TOO_FAST.error;
    return ofRecords === null
      ? listTables(req, base)
      : listRecords(req, base, ofRecords[2] as string);
  }

  const tableOf = (object: string): Table => {
    const table = tables.get(object);
    if (table === undefined) throw new Error(`the made-up Airtable has no ${object}`);
    return table;
  };

  return {
    answer(req, tokens) {
      const reply = answerTo(req, tokens);
      clock?.advance(ANSWER_MS);
      return reply;
    },
    addField(object) {
      // Right after the primary field, so that all others move.
      const table = tableOf(object);
      added += 1;
      const id = numbered('fld', 'Added', added);
      table.fields.splice(1, 0, field(id, `Added ${added}`, 'singleLineText'));
      for (const row of table.records) row.fields = { [id]: 'new', ...(row.fields as JsonObject) };
    },
    deleteRow(object, id) {
      const { records } = tableOf(object);
      const at = records.findIndex((row) => row.id === id);
      if (at < 0) throw new Error(`the made-up Airtable has no ${id} in ${object}`);
      records.splice(at, 1);
    },
    addRow(object) {
      const { fields, records } = tableOf(object);
      added += 1;
      const id = numbered('rec', 'Added', added);
      const text = { [fields[0]?.id as string]: 'Added' };
      records.push(record(id, '2026-04-01T08:00:00.000Z', text));
      return id;
    },
    // The vendor gives no marks.
    change() {},
    expireMarks() {},
    expireCursors() {
      iterators.clear();
    },
  };
}

// ---------- what the kit is told ----------

/** The fields that hold text a person wrote, by id, as the answers name them. */
const TEXT_TYPES = [
  'singleLineText',
  'multilineText',
  'richText',
  'email',
  'url',
  'phoneNumber',
] as const;
const TEXT_FIELDS = [...BOAT_FIELDS, ...VISIT_FIELDS, ...ODD_FIELDS, ...MEMBER_FIELDS]
  .filter(({ type }) => (TEXT_TYPES as readonly Json[]).includes(type as Json))
  .map(({ id }) => id as string);

const sameRow = (row: JsonObject): JsonObject => row;

/**
 * The vendor's side of the fake. What a source makes of it (objects with their columns, files and
 * notices) is added in `airtableFake`. The entry that is signed in comes first: the kit runs most of
 * its cases for the first one, and Airtable's terms do not allow the pasted token.
 */
export const airtableVendor: Omit<
  SourceFake,
  'objects' | 'pipelines' | 'users' | 'files' | 'notices'
> = {
  hosts: [HOST, 'airtable.com'],
  entries: [
    { connector: 'airtable_signin', settings: {}, secrets: {} },
    { connector: 'airtable', settings: {}, secrets: { token: AIRTABLE_TOKEN } },
  ],
  world: () => airtableWorld(),
  account: { id: MAJA.id, label: null },
  params: {},
  inputs: {
    import_account: [{}],
    import_bases: [{}, { offset: `itrTurn0000000001/${PRIVATE}` }],
    import_tables: [{ base: BOAT_YARD }],
    import_page: [
      { base: BOAT_YARD, table: BOATS, size: PAGE },
      { base: BOAT_YARD, table: BOATS, size: PAGE, offset: `itrTurn0000000001/${boat(7)}` },
    ],
  },
  paths: [/^\/v0\/meta\/whoami$/, /^\/v0\/meta\/bases$/, TABLES_PATH, RECORDS_PATH],
  posts: [],
  freeText: [
    // Of bases, tables, fields, choices and people; of attachments, barcodes, buttons and AI text.
    ...['name', 'description', 'email', 'filename', 'text', 'label', 'value'],
    ...TEXT_FIELDS,
  ],
  ids: ['id', 'primaryFieldId', 'linkedTableId', 'inverseLinkFieldId', 'recordLinkFieldId'],
  asked: (req) => (RECORDS_PATH.test(req.path) ? Number(req.query.pageSize ?? PAGE) : null),
  cursorNames: {
    offset:
      'Airtable calls its opaque iterator token (itr…/rec…) so; a record deleted moves nothing',
  },
  edit(req: RecordedRequest, body: JsonObject, change: AnswerChange): JsonObject {
    const { next, noRows, row = sameRow } = change;
    // The tables of a base are never paged, and the account is no list.
    const goesOn = next !== undefined && { offset: next };
    const rows = (name: string) => (noRows ? [] : (body[name] as JsonObject[]));
    if (Array.isArray(body.bases)) return { ...body, bases: rows('bases').map(row), ...goesOn };
    if (Array.isArray(body.tables)) return { ...body, tables: rows('tables').map(row) };
    if (!RECORDS_PATH.test(req.path) || !Array.isArray(body.records)) return body;
    // A row of the kit is flat: `id`, `createdTime` and the cells by the id of their field.
    const records = rows('records').map(({ fields, ...rest }) => {
      const flat = row({ ...rest, ...(fields as JsonObject) });
      const own = Object.entries(flat).filter(([key]) => key.startsWith('fld'));
      const others = Object.entries(flat).filter(([key]) => !key.startsWith('fld'));
      return { ...Object.fromEntries(others), fields: Object.fromEntries(own) };
    });
    return { ...body, records, ...goesOn };
  },
};

// ---------- what a complete read gives, written out by hand ----------

const row = (id: string, cells: NonNullable<FakeRow['cells']>): FakeRow => ({
  id,
  // Nothing in an answer tells when a record was changed.
  changedAt: null,
  cells: { id, ...cells },
});
const raw = (text: string, textColumn: string): FakeObject['raw'] => ({
  id: 'id',
  text,
  textColumn,
});

const BOATS_READ: FakeObject = {
  key: 'appBoatYard000001:tblBoats000000001',
  idField: 'id',
  changes: 'full',
  paging: 'cursor',
  columns: [
    'id',
    'Name',
    'Length',
    'Kind',
    'Tags',
    'Price',
    'Fee',
    'Discount',
    'Launched',
    'Last washed',
    'Insured',
    'Rating',
    'Crossing',
    'Mail',
    'Website',
    'Phone',
    'Log',
    'Story',
    'Visits',
    'Visit count',
    'Number',
    'Added on',
    'Changed on',
    'Made by',
    'Changed by',
    'Photos',
    // After the customer's own fields: what we add.
    'createdTime',
    'Price_currency',
    'Fee_currency',
    'Made by_name',
    'Made by_email',
    'Changed by_name',
    'Changed by_email',
  ],
  rows: [
    row('recBoat0000000001', {
      Name: 'Alva "Queen" | second',
      Length: '12.5',
      Kind: 'sail',
      Tags: 'Wood|Blue/white|Old, dry',
      Price: '98500.75',
      Fee: '40',
      Discount: '0.125',
      Launched: '2019-05-04',
      'Last washed': '2026-03-01T07:30:00.000Z',
      Insured: 'true',
      Rating: '4',
      Crossing: '5400',
      Mail: 'alva@example.com',
      Website: 'alva.example.com/boats?id=1',
      Phone: '+46 31 555 01 01',
      Log: LONG,
      Story: '**Bold** start\n\n- one\n- "two"\n[ ] three 🚤\n',
      Visits: 'recVisit000000001|recVisit000000002',
      'Visit count': '2',
      Number: '1',
      'Added on': '2026-03-02T08:01:00.000Z',
      'Changed on': '2026-03-05',
      'Made by': 'usrMajaLind000001',
      'Changed by': 'usrNilsAberg00002',
      Photos: 'front.jpg|plan / v2.pdf',
      createdTime: '2026-03-02T08:01:00.000Z',
      Price_currency: 'EUR',
      Fee_currency: null,
      'Made by_name': 'Maja Lind',
      'Made by_email': 'maja.lind@example.com',
      'Changed by_name': 'Nils Åberg',
      'Changed by_email': null,
    }),
    row('recBoat0000000002', {
      Name: 'قارب أزرق 🚤',
      Length: '0.00000012',
      Kind: 'Rowing / old',
      Tags: 'wood',
      Price: '0',
      Price_currency: 'EUR',
      Fee: null,
      Fee_currency: null,
      Discount: null,
      Launched: null,
      'Last washed': null,
      Insured: null,
      Rating: null,
      Crossing: null,
      Mail: null,
      Website: null,
      Phone: null,
      Log: 'Line one\r\nline "two" | three\ttab \\ end',
      Story: null,
      Visits: 'recVisit000000003',
      'Visit count': '1',
      Number: '2',
      'Added on': '2026-03-02T08:02:00.000Z',
      'Changed on': null,
      'Made by': 'usrNilsAberg00002',
      'Made by_name': 'Nils Åberg',
      'Made by_email': null,
      'Changed by': 'usrMajaLind000001',
      'Changed by_name': 'Maja Lind',
      'Changed by_email': 'maja.lind@example.com',
      Photos: null,
      createdTime: '2026-03-02T08:02:00.000Z',
    }),
    row('recBoat0000000003', {
      Name: 'Boat 3',
      Length: '-3',
      Kind: 'Sail',
      Tags: null,
      Price: null,
      Price_currency: null,
      Fee: '12.25',
      Fee_currency: null,
      Discount: '1',
      'Made by': null,
      'Made by_name': null,
      'Made by_email': null,
    }),
    row('recBoat0000000131', {
      Name: null,
      Kind: null,
      Visits: null,
      'Visit count': null,
      Number: null,
      'Added on': null,
      // Brought in with 101 to 160.
      createdTime: '2026-03-02T09:41:00.000Z',
    }),
    row('recBoat0000000340', {
      Name: 'Boat 340',
      Kind: 'Motor / electric',
      Number: '340',
      Photos: 'last.png',
      createdTime: '2026-03-02T13:40:00.000Z',
    }),
    ...PLAIN_BOATS.map((n) =>
      row(boat(n), {
        Name: `Boat ${n}`,
        Number: String(n),
        Visits: n <= 130 ? visit(n) : null,
        Price: null,
        Photos: null,
        createdTime: boatTime(n),
      }),
    ),
  ],
  raw: raw(FIELD.boatName, 'Name'),
};

const VISITS_READ: FakeObject = {
  key: 'appBoatYard000001:tblVisits00000002',
  idField: 'id',
  changes: 'full',
  paging: 'cursor',
  // Without `Open`, `Manual sort` and `Broken`, which are no columns.
  columns: [
    'id',
    'Title',
    'Boat',
    'Follows',
    'Skipper',
    'Crew',
    'Berth',
    'Summary',
    'Papers',
    'Boat names',
    'Boat kinds',
    'Boat visits',
    'Boat makers',
    'Boat photos',
    'Cost',
    'Paid',
    'Late',
    'Route',
    'Origin',
    'Mood',
    'createdTime',
    'Skipper_name',
    'Skipper_email',
    'Crew_name',
    'Crew_email',
    'Boat makers_name',
    'Boat makers_email',
    'Cost_currency',
  ],
  rows: [
    row('recVisit000000001', {
      Title: 'Spring check',
      Boat: 'recBoat0000000001',
      Follows: 'recVisit000000002|recVisit000000003',
      Skipper: 'usrMajaLind000001',
      Crew: 'usrMajaLind000001|usrNilsAberg00002|usrOlgaBerg000003',
      Berth: 'B-17|4',
      Summary: 'All "well" | dry.',
      Papers: 'form.pdf',
      'Boat names': 'Alva "Queen" / second',
      'Boat kinds': 'sail',
      'Boat visits': 'recVisit000000001|recVisit000000002',
      'Boat makers': 'usrMajaLind000001',
      'Boat photos': 'front.jpg|plan / v2.pdf',
      Cost: '1250.5',
      Paid: '900',
      Late: 'true',
      Route: 'Dock|Reef / outer',
      Origin: 'Harbour log',
      Mood: '{"colour":"teal","levels":[1,2]}',
      createdTime: '2026-03-03T00:41:00.000Z',
      Skipper_name: 'Maja Lind',
      Skipper_email: 'maja.lind@example.com',
      Crew_name: 'Maja Lind|Nils Åberg|',
      Crew_email: 'maja.lind@example.com||olga.berg@example.com',
      'Boat makers_name': 'Maja Lind',
      'Boat makers_email': 'maja.lind@example.com',
      Cost_currency: 'SEK',
    }),
    row('recVisit000000002', {
      Title: 'Second look',
      Follows: 'recVisit000000001',
      Skipper: 'usrNilsAberg00002',
      Skipper_name: 'Nils Åberg',
      Skipper_email: null,
      Crew: 'usrNobody00000004',
      Crew_name: null,
      Crew_email: null,
      Berth: '9',
      Summary: null,
      Papers: null,
      'Boat kinds': null,
      'Boat makers': null,
      'Boat makers_name': null,
      'Boat makers_email': null,
      'Boat photos': null,
      Cost: '0',
      Cost_currency: 'SEK',
      Paid: null,
      Late: null,
      Route: 'Dock | straight',
      Origin: 'Office / old',
      Mood: null,
    }),
    row('recVisit000000003', {
      Boat: 'recBoat0000000002|recBoat0000000003',
      Follows: null,
      'Boat names': 'قارب أزرق 🚤|Boat 3',
      'Boat kinds': 'Rowing / old|Sail',
      'Boat makers': 'usrNilsAberg00002',
      'Boat makers_name': 'Nils Åberg',
      'Boat makers_email': null,
      Cost: null,
      Cost_currency: null,
      Route: null,
    }),
    row('recVisit000000130', {
      Title: 'Visit 130',
      Boat: 'recBoat0000000130',
      Papers: 'فاتورة.pdf|note.txt',
    }),
    ...PLAIN_VISITS.map((n) =>
      row(visit(n), {
        Title: `Visit ${n}`,
        Boat: boat(n),
        'Boat names': `Boat ${n}`,
        Papers: null,
        createdTime: visitTime(n),
      }),
    ),
  ],
  raw: raw(FIELD.title, 'Title'),
};

/** A row of the oddities; all were made in one moment. */
const oddRow = (id: string, cells: NonNullable<FakeRow['cells']>): FakeRow =>
  row(id, { createdTime: '2026-03-20T09:30:00.000Z', ...cells });
const ODDITIES_READ: FakeObject = {
  key: 'appBoatYard000001:tblOddities000003',
  idField: 'id',
  changes: 'full',
  paging: 'cursor',
  columns: [
    'id',
    'Name',
    'Name_2',
    '__proto__',
    // The fifth, whose name is empty.
    'column_5',
    'id_2',
    'Score',
    'Ratio',
    'Draft',
    'Found',
    'createdTime',
  ],
  rows: [
    oddRow('recOdd00000000001', {
      Name: 'Odd 1',
      Name_2: 'the other name',
      ['__proto__']: 'only a name',
      column_5: 'of a field without a name',
      id_2: 'A-1',
      Score: '42',
      Ratio: '0.5',
      Draft: 'Ready',
      Found: 'x/y|7|true',
    }),
    oddRow('recOdd00000000002', {
      Name: 'Odd 2',
      Name_2: null,
      ['__proto__']: null,
      column_5: null,
      id_2: null,
      Score: null,
      Ratio: null,
      Draft: null,
      Found: null,
    }),
    oddRow('recOdd00000000003', { Name: 'Odd 3', Score: null, Ratio: null, Draft: null }),
    oddRow('recOdd00000000004', {
      Name: 'Odd 4',
      column_5: null,
      Score: '0',
      Draft: null,
      Found: null,
    }),
    oddRow('recOdd00000000005', { Name: null, Name_2: 'without the first' }),
    ...PLAIN_ODDITIES.map((n) => oddRow(oddity(n), { Name: `Odd ${n}`, Score: null })),
  ],
  raw: raw(FIELD.oddName, 'Name'),
};

const MEMBERS_READ: FakeObject = {
  key: 'appClubhouse00003:tblMembers0000004',
  idField: 'id',
  changes: 'full',
  paging: 'cursor',
  columns: ['id', 'Name', 'Mail', 'About', 'createdTime'],
  rows: [
    row('recMember00000001', {
      Name: 'Alva Aspvik',
      Mail: 'alva.aspvik@example.com',
      About: 'Likes\nquiet water',
      createdTime: '2026-03-21T10:00:00.000Z',
    }),
    row('recMember00000002', { Name: 'Bosse Brolund', Mail: null, About: null }),
    row('recMember00000003', { Name: 'Cilla Castberg', Mail: 'cilla at example.com' }),
  ],
  raw: raw(FIELD.memberName, 'Name'),
};

const BOATS_KEY = BOATS_READ.key;
const VISITS_KEY = VISITS_READ.key;

/** The whole fake for the kit: the vendor's side, and what the source must make of it. */
export const airtableFake: SourceFake = {
  ...airtableVendor,
  objects: [BOATS_READ, VISITS_READ, ODDITIES_READ, MEMBERS_READ],
  // Not those that only a lookup shows: they are files of another record.
  files: [
    {
      id: `${BOATS_KEY}:recBoat0000000001:attBoatFront00001`,
      name: 'front.jpg',
      size: 48_213,
      object: BOATS_KEY,
      recordId: 'recBoat0000000001',
    },
    {
      id: `${BOATS_KEY}:recBoat0000000001:attBoatPlan000001`,
      name: 'plan | v2.pdf',
      size: 9_216,
      object: BOATS_KEY,
      recordId: 'recBoat0000000001',
    },
    {
      id: `${BOATS_KEY}:recBoat0000000340:attBoatLast000340`,
      name: 'last.png',
      size: 512,
      object: BOATS_KEY,
      recordId: 'recBoat0000000340',
    },
    {
      id: `${VISITS_KEY}:recVisit000000001:attVisitForm00001`,
      name: 'form.pdf',
      size: 120_000,
      object: VISITS_KEY,
      recordId: 'recVisit000000001',
    },
    {
      id: `${VISITS_KEY}:recVisit000000130:attVisitBill00130`,
      name: 'فاتورة.pdf',
      size: 2_048,
      object: VISITS_KEY,
      recordId: 'recVisit000000130',
    },
    {
      id: `${VISITS_KEY}:recVisit000000130:attVisitNote00130`,
      name: 'note.txt',
      size: 1,
      object: VISITS_KEY,
      recordId: 'recVisit000000130',
    },
  ],
  // The sums over the pages of rows; what `fields` and `objects` tell of is not among them.
  notices: [
    { code: 'error_cells', column: 'Score', count: 2 },
    { code: 'error_cells', column: 'Ratio', count: 2 },
    { code: 'error_cells', column: 'Found', count: 1 },
    // Of the field without a name.
    { code: 'error_cells', count: 1 },
    { code: 'ai_not_ready', column: 'Draft', count: 2 },
  ],
};
