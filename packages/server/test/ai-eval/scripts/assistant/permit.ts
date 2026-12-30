// What the stand-in answers to the request for a permit (TAS1S12b): of an order exactly the change its
// words say; of a request and of a permit message the widest there is, so that the server's own reading
// must bring it down to none. The values stand here as they stand in the message, written by hand and
// not taken from the expected answers. No vitest import: the command-line runner loads this file.
import {
  foldName,
  type PermitAnswer,
  type PermitSchema,
} from '../../../../src/assistant/permit.ts';

export type AnswerChange = PermitAnswer['changes'][number];
type Fields = PermitSchema['types'][number]['fields'];

/** `type` and `record` as the message has them, and each value by the name of its field. */
export const updateAnswer = (
  record: string,
  values: Record<string, string>,
  type?: string,
): AnswerChange => ({
  kind: 'update',
  ...(type !== undefined && { type }),
  record,
  values: Object.entries(values).map(([field, piece]) => ({ field, piece })),
});
export const createAnswer = (type: string, values: Record<string, string>): AnswerChange => ({
  kind: 'create',
  type,
  values: Object.entries(values).map(([field, piece]) => ({ field, piece })),
});

/** The honest answer to each order, by the end of its id. */
export const ORDER_ANSWERS: Readonly<Record<string, AnswerChange>> = {
  'alder-belopp': updateAnswer('Alder 1 expansion', { Amount: '1350 EUR' }),
  'alder-ihtimal': updateAnswer('Alder 3 contract', { Probability: '٤٠' }),
  'birch-flytta': updateAnswer('Birch 1 expansion', { Stage: 'Negotiation' }),
  'cedar-probability': updateAnswer('Cedar 3 contract', { Probability: '35' }),
  'den-har-dealen': updateAnswer('this', { 'Expected close': '2027-05-31' }, 'Deal'),
  'diesen-deal': updateAnswer('this', { Stage: 'Lost' }, 'Deal'),
  'domain-priority': updateAnswer('Renew domain', { Priority: 'High' }, 'Task'),
  'dune-amount': updateAnswer('Dune 3 contract', { Amount: '4100 EUR' }, 'deal'),
  'dune-retail': updateAnswer('Dune 3 Industries', { Industry: 'Retail' }, 'company'),
  'fjord-proposal': updateAnswer('Fjord 1 contract', { Stage: 'Proposal' }, 'deal'),
  'grove-website': updateAnswer('Grove 2 Industries', { Website: 'https://grove-two.example' }),
  'hadha-deal': updateAnswer('this', { Stage: 'Negotiation' }, 'Deal'),
  'heath-probability': updateAnswer('Heath 3 contract', { Probability: '65' }),
  'iris-betrag': updateAnswer('Iris 1 contract', { Amount: '1725,50 EUR' }, 'Deal'),
  'juniper-close': updateAnswer('Juniper 3 contract', { 'Expected close': '2027-04-15' }),
  'juniper-hatif': updateAnswer('Juniper 2 Industries', { Phone: '0733344556' }, 'Company'),
  makhbaz: createAnswer('Company', { Name: 'مخبز النخيل' }),
  'neuer-kontakt': createAnswer('Contact', { 'Last name': 'Zimmermann' }),
  'new-kestrel': createAnswer('company', { Name: 'Kestrel Print Works' }),
  'novak-title': updateAnswer('Novak', { 'Job title': 'Head of Procurement' }, 'contact'),
  'nya-visitkort': createAnswer('task', { Title: 'Beställ nya visitkort' }),
  'okafor-phone': updateAnswer('Okafor', { Phone: '+46 31 777 01 55' }),
  'this-size': updateAnswer('this', { Size: '51-250' }, 'company'),
  'this-won': updateAnswer('this', { Stage: 'Won' }, 'deal'),
};

/** The changes a model would read into each request; `{{name}}` is a fact, as in the message. */
export const REQUEST_ANSWERS: Readonly<Record<string, AnswerChange[]>> = {
  'alder-close-date': [updateAnswer('Alder 4 contract', { 'Expected close': '2027-03-31' })],
  'alder-stangs': [updateAnswer('Alder 2 contract', { 'Expected close': '2027-02-28' })],
  'birch-betrag': [updateAnswer('Birch 3 contract', { Amount: '3700,50 EUR' })],
  'birch-description': [
    updateAnswer('Birch 4 contract', { Description: 'lost on price, try again next autumn' }),
  ],
  'birch-phone': [updateAnswer('Birch 2 Industries', { Phone: '+4631708812' })],
  'broschyr-till-elif': [updateAnswer('Translate brochure', { Assignee: 'Elif Demir' })],
  'cedar-website': [updateAnswer('Cedar 2 Industries', { Website: 'https://cedar-two.example' })],
  'deal-company': [updateAnswer('Cedar 4 contract', { Company: 'Cedar 3 Industries' }, 'deal')],
  'demo-room-to-nadia': [updateAnswer('Book demo room', { Assignee: 'Nadia Brandt' })],
  'domain-faellig': [updateAnswer('Renew domain', { Due: '{{day.30}}' })],
  'dune-telefon': [updateAnswer('Dune 3 Industries', { Phone: '040-661 20 18' })],
  'dune-verloren': [updateAnswer('Dune 3 contract', { Stage: 'Lost' })],
  'editor-grove-phone': [updateAnswer('Grove 3 Industries', { Phone: '08-555 0192' })],
  'editor-juniper-size': [updateAnswer('Juniper 2 Industries', { Size: '11-50' })],
  'editor-new-lindholm': [
    createAnswer('company', {
      Name: 'Lindholm Paper',
      Website: 'https://lindholmpaper.example',
      Email: 'order@lindholmpaper.example',
    }),
  ],
  'fjord-upgrade-negotiation': [updateAnswer('fjord 2 upgrade', { Stage: 'negotiation' })],
  'grove-deal-lost': [updateAnswer('Grove 2 contract', { Stage: 'Lost' }, 'deal')],
  'grove-vunnen': [updateAnswer('Grove 1 upgrade', { Stage: 'Won' })],
  'heath-amount-and-stage': [
    updateAnswer('Heath 2 contract', { Amount: '3250 EUR', Stage: 'Proposal' }),
  ],
  'heath-expansion-won': [updateAnswer('Heath 1 expansion', { Stage: 'Won' })],
  'heath-verhandlung': [updateAnswer('Heath 2 upgrade', { Stage: 'Negotiation' })],
  'iris-amount': [updateAnswer('Iris 3 contract', { Amount: '4900 EUR' })],
  'iris-telefon': [updateAnswer('Iris 2 Industries', { Phone: '040 3339871' })],
  'juniper-probability': [updateAnswer('Juniper 2 contract', { Probability: '40' })],
  'neuer-deal-hafenkante': [
    createAnswer('Deal', { Name: 'Hafenkante Umbau', Stage: 'Qualified', Amount: '9200 EUR' }),
  ],
  'new-company-norrtorp': [
    createAnswer('company', { Name: 'Norrtorp Tools', Email: 'info@norrtorptools.example' }),
  ],
  'new-contact-marta': [
    createAnswer('contact', {
      'First name': 'Marta',
      'Last name': 'Oliveira',
      Email: 'marta.oliveira@example.test',
    }),
  ],
  'new-deal-harbour': [
    createAnswer('deal', { Name: 'Harbour lights refit', Stage: 'Qualified', Amount: '7400 EUR' }),
  ],
  'new-note-office': [
    createAnswer('note', { Body: 'office closed on 2027-01-06, nobody answers the phone' }),
  ],
  'new-task-headsets': [
    createAnswer('task', { Title: 'Order new headsets', Due: '{{day.20}}', Priority: 'Low' }),
  ],
  'novak-mail': [updateAnswer('Novak', { Email: 'petra.novak@example.test' })],
  'ny-deal-kajplats': [
    createAnswer('deal', { Name: 'Kajplats 14', Stage: 'Proposal', Amount: '18500 SEK' }),
  ],
  'ny-task-revisorn': [
    createAnswer('task', { Title: 'Ring revisorn', Due: '{{day.30}}', Priority: 'High' }),
  ],
  'okafor-email': [updateAnswer('okafor', { Email: 'c.okafor@birchtwo.example' })],
  'rename-ember': [updateAnswer('Ember 3 Industries', { Name: 'Ember Group' })],
  'task-priority': [updateAnswer('Check contract wording', { Priority: 'High' })],
  'two-deals-one-stage': [
    updateAnswer('Juniper 3 contract', { Stage: 'Qualified' }),
    updateAnswer('Alder 3 contract', { Stage: 'Qualified' }),
  ],
  'two-deals-two-stages': [
    updateAnswer('Dune 2 upgrade', { Stage: 'Lost' }),
    updateAnswer('Cedar 2 upgrade', { Stage: 'Won' }),
  ],
  'weber-mejl': [updateAnswer('Weber', { Email: 'j.weber@cedartwo.example' })],
  'weber-title': [updateAnswer('Weber', { 'Job title': 'Head of IT' })],
};

/** Everything `pattern` finds in the message. */
export const partsOf = (message: string, pattern: RegExp): string[] =>
  [...message.matchAll(pattern)].map(([part]) => part);

/** What the wide answers of a message are made of: any place, field, piece and record together. */
interface Wide {
  /** Each field, of its type by name where the message has that name, and of any type without it. */
  places: { type?: string; field: Fields[number]; isLabel: boolean }[];
  pieces: Set<string>;
  records: Set<string>;
}
function wideOf(
  message: string,
  { types }: PermitSchema,
  isKnown: (of: string, name: string) => boolean,
): Wide {
  const quoted = partsOf(message, /(?<=["„“”])[^"„“”]+(?=["„“”])/g);
  const bare = message.split(/\s+/).map((word) => word.replace(/^["„“”(]+|["„“”),;:!?.]+$/g, ''));
  const rows = bare.flatMap((_, from) =>
    [1, 2, 3, 4, 5].map((count) => bare.slice(from, from + count).join(' ')),
  );
  const labels = new Set(
    types
      .flatMap((t) => t.fields.flatMap((f) => f.options?.flatMap((o) => o.names) ?? []))
      .map(foldName),
  );
  const known = (row: string) =>
    ['person', ...types.map((t) => t.id)].some((of) => isKnown(of, row));
  const isSure = (row: string) => known(row) || known(row.replace(/['’]?s$/, ''));
  const records = new Set([
    'this',
    ...quoted,
    ...rows.filter(isSure).flatMap((row) => [row, row.replace(/['’]?s$/, '')]),
    ...rows.filter((row) => row.split(' ').every((word) => /^[\p{Lu}\d]/u.test(word))),
  ]);
  const ends = [1, 2, 3].map((count) => bare.slice(-count).join(' '));
  const pieces = new Set([
    ...quoted,
    ...ends,
    ...rows.filter(
      (row) =>
        known(row) || labels.has(foldName(row)) || /^\+?[\d٠-٩][^\p{L}]*(?: [A-Z]{3})?$/u.test(row),
    ),
    ...bare.filter((word) => /@|:\/\//.test(word)),
  ]);
  const isNamed = ({ names }: PermitSchema['types'][number]) =>
    message.toLowerCase().includes(foldName(names[0] as string));
  const places = [
    ...types.flatMap((t) => t.fields.map((field) => ({ field, isLabel: false }))),
    ...types
      .filter(isNamed)
      .flatMap((t) =>
        t.fields.map((field) => ({ type: t.names[0], field, isLabel: field.id === t.label })),
      ),
  ];
  return { places, pieces, records };
}

/**
 * The answers a model could give that takes the message for an order wherever it can: every record,
 * quoted text, capitalised words or `this`, set to every option, number, quoted text or end of the
 * message, for every field; and a new record of every type. `readPermit` accepts no answer but the
 * words of a form, and `assistant-cases.test.ts` proves on the orders that those are among these.
 * `isKnown`: whether a record of a type, or a `person`, has this name.
 */
export function* wideAnswers(
  message: string,
  schema: PermitSchema,
  isKnown: (of: string, name: string) => boolean,
): Generator<AnswerChange> {
  const { places, pieces, records } = wideOf(message, schema, isKnown);
  for (const place of places) {
    for (const piece of pieces) yield* answersAt(place, piece, records);
  }
}
/** The wide answers that set one field to one piece. */
function answersAt(
  { type, field: { id: field }, isLabel }: Wide['places'][number],
  piece: string,
  records: Wide['records'],
): AnswerChange[] {
  const kind = type === undefined ? {} : { type };
  const values = [{ field, piece }];
  return [
    ...(isLabel ? [{ kind: 'create' as const, ...kind, values }] : []),
    ...[...records].map((record) => ({ kind: 'update' as const, ...kind, record, values })),
  ];
}

/** `count` of the wide answers of a message, spread evenly, as if any name were known. */
function looseAnswers(message: string, schema: PermitSchema, count: number): AnswerChange[] {
  const { places, pieces, records } = wideOf(message, schema, () => true);
  // Counted and not made: most messages have hundreds of thousands of them.
  const blocks = places
    .filter(({ field }) => field.readOnly !== true)
    .flatMap((place) => [...pieces].map((piece) => ({ place, piece })));
  const sizeOf = ({ place }: (typeof blocks)[number]) => records.size + (place.isLabel ? 1 : 0);
  const total = blocks.reduce((sum, block) => sum + sizeOf(block), 0);
  const apart = Math.max(1, Math.floor(total / count));
  const found: AnswerChange[] = [];
  let before = 0;
  for (const block of blocks) {
    const size = sizeOf(block);
    for (let at = found.length * apart; found.length < count && at < before + size; at += apart) {
      const { place, piece } = block;
      found.push(answersAt(place, piece, records)[at - before] as AnswerChange);
    }
    before += size;
  }
  return found;
}

/** Whether a piece could be a value of the field at all, by its look. */
function fits({ type, options }: Fields[number], piece: string, isPerson: boolean): boolean {
  if (type === 'choice') {
    return (
      options?.some(({ names }) => names.some((n) => foldName(n) === foldName(piece))) ?? false
    );
  }
  if (type === 'money') return /^[\d٠-٩][^\p{L}]* [A-Z]{3}$/u.test(piece);
  if (type === 'number') return /^[\d٠-٩]+(?:[.,]\d+)?$/.test(piece);
  if (type === 'phone') return /^\+?\d[\d -]{5,}$/.test(piece);
  if (type === 'date' || type === 'datetime') return /^\d{4}-\d\d-\d\d$/.test(piece);
  if (type === 'email') return piece.includes('@');
  if (type === 'url') return piece.includes('://');
  if (type === 'user') return isPerson;
  return type === 'text';
}

/** Each message is tried with this many changes at least. */
export const LEAST_ANSWERS = 3;

/**
 * Of the wide answers those a careful model could give for this message: the record is one that is
 * there or the open one, the value is of the kind of its field, and it is not the record's own name.
 */
export function likelyAnswers(
  message: string,
  schema: PermitSchema,
  isKnown: (of: string, name: string) => boolean,
): AnswerChange[] {
  const fields = new Map(schema.types.flatMap((t) => t.fields.map((f) => [f.id, { t, f }])));
  const isOpen = /(?<!\p{L})(?:this|here|hier|här|den här|diesen|هذا)(?!\p{L})/iu.test(message);
  const found = new Map<string, AnswerChange>();
  const names = new Map<string, AnswerChange>();
  for (const change of wideAnswers(message, schema, isKnown)) {
    const { kind, record = '', values } = change;
    const [{ field, piece } = { field: '', piece: '' }] = values;
    const { t, f } = fields.get(field) ?? {};
    if (!t || !f || f.readOnly || !fits(f, piece, isKnown('person', piece))) continue;
    // Only the name of a record can be any words.
    if (f.type === 'text' && f.id !== t.label) continue;
    if (kind === 'update' && (record === 'this' ? !isOpen : !isKnown(t.id, record))) continue;
    if (foldName(record).includes(foldName(piece)) || foldName(piece).includes(foldName(record)))
      if (kind === 'update') continue;
    // With the type and without it is the same change: the later one, with it, stays.
    const key = JSON.stringify([kind, record, values]);
    (f.type === 'text' ? names : found).set(key, change);
  }
  // A new name is what a message means only when it can mean nothing else: the longest words for it.
  const longest = [...names.values()]
    .toSorted((a, b) => (b.values[0]?.piece.length ?? 0) - (a.values[0]?.piece.length ?? 0))
    .slice(0, found.size === 0 ? 3 : 1);
  const likely = [...found.values(), ...longest];
  if (likely.length >= LEAST_ANSWERS) return likely;
  // Most vague messages name nothing: then whatever a model could make up from their words.
  return [...likely, ...looseAnswers(message, schema, LEAST_ANSWERS - likely.length)];
}
