// The card that asks before an action runs, and the sentence that says it (docs/design/part-46.md
// D5, D6). Both are drawn by the server from the stored input, never from a model's words, with
// what the caller may read at the moment of the call. A card is therefore never stored or cached:
// a role taken away or a record deleted since changes the next one.
//
// A row's own `card` (`rules/<group>.ts`) says which members of the input its rows show; `cardOf`
// adds one row for every other member itself, so a row that forgets a member cannot hide it. An
// input with a member the contract drops has no card: the action never gets that member, and its
// name and value would be the model's own words on the card.
import { contract } from '@erp/api-contract';
import { formatDate, formatDateTime, formatMoney, formatNumber } from '@erp/print/format';
import type { TenantContext } from '../middleware/context.ts';
import { textIn } from '../workflows/render.ts';
import {
  CardHiddenError,
  type CardReader,
  cardReader,
  isRefusal,
  isUuid,
  type Named,
  type UnsavedNames,
} from './names.ts';
import type { ActionRule, CardRow, CardValue, IdKind, IdMembers } from './rules/index.ts';
import { offeredAction, outsideAssistant } from './run.ts';
import { assistantText, hasAssistantText } from './text.ts';
import { oneLine, visible } from './unseen.ts';

export type ActionCard =
  | { kind: 'card'; path: string; titleKey: string; rows: CardRow[] }
  /** It names something the caller may not see, or that is not there; it does not say which. */
  | { kind: 'hidden' };

const HIDDEN: ActionCard = { kind: 'hidden' };

/**
 * The members whose id is shown as it is, because it names nothing a person could know. Every
 * other id has a name on the card, or the card is hidden.
 */
export const IDS_SHOWN: Readonly<Record<string, string>> = {
  'records.create.id': 'the id the new record will have; no record has it yet',
  'emailSenders.create.id': 'the id the new sender address will have; no sender has it yet',
  'screens.share.screen.root.id':
    'the id of a block of the screen: it names nothing, the screen is kept with new ones, and the row leaves it out',
  'invoicing.settings.set.patch.peppolId':
    'the address of the legal entity in the Peppol network, as people write it; it names no row here',
  'personal.pages.create.root.id': 'as in `screens.share`: the id of a block, which is not kept',
  'personal.pages.update.root.id': 'as in `screens.share`: the id of a block, which is not kept',
  'builder.draftApply.ops':
    'inside the body of an object only: the id of a part (a block, a step, an option, a rule) that this same body brings with it',
};

/** The members that say nothing a person can judge: no row. */
const SAYS_NOTHING = ['commandId', 'expectedVersion'];

type Members = Record<string, unknown>;
type SavingRule = Extract<ActionRule, { class: 'write' | 'always' }>;

const isMembers = (value: unknown): value is Members =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// ---------- the contract's side of an input ----------

/** The members a JSON Schema names (`record.id`, `units[].orgUnitId`). */
function namedMembers(schema: unknown, at = '', out = new Set<string>()): ReadonlySet<string> {
  if (!isMembers(schema)) return out;
  for (const part of ['anyOf', 'oneOf', 'allOf'].flatMap((key) => schema[key] ?? [])) {
    namedMembers(part, at, out);
  }
  if (schema.items) namedMembers(schema.items, `${at}[]`, out);
  for (const [name, member] of Object.entries(
    isMembers(schema.properties) ? schema.properties : {},
  )) {
    const path = at === '' ? name : `${at}.${name}`;
    out.add(path);
    namedMembers(member, path, out);
  }
  return out;
}

interface StandardSchema {
  '~standard': { validate(value: unknown): unknown };
}

/** The schema the contract checks the input of `path` by; undefined for a procedure without one. */
export function inputSchemaOf(path: string): StandardSchema | undefined {
  const procedure = path
    .split('.')
    .reduce<unknown>((node, key) => (node as Members)[key], contract) as {
    '~orpc': { inputSchema?: StandardSchema };
  };
  return procedure['~orpc'].inputSchema;
}

/**
 * `input` as the action gets it: with the members the contract fills in by itself, which are saved
 * like the others. Null when it has a member that is not one of `members` or that the contract
 * drops. An input it refuses stays as it is: the action refuses it too.
 */
async function asTaken(
  path: string,
  input: unknown,
  members: ReadonlySet<string>,
): Promise<{ input: unknown } | null> {
  if (isMembers(input) && Object.keys(input).some((name) => !members.has(name))) return null;
  const answer = await inputSchemaOf(path)?.['~standard'].validate(input);
  if (!isMembers(answer) || answer.issues) return { input };
  let drops = false;
  const fill = (given: unknown, full: unknown): unknown => {
    if (Array.isArray(given) && Array.isArray(full)) {
      if (given.length !== full.length) drops = true;
      return given.map((each, index) => fill(each, full[index]));
    }
    if (!isMembers(given) || !isMembers(full)) return given;
    const out: Members = { ...given };
    for (const [name, value] of Object.entries(given)) {
      if (value !== undefined && !Object.hasOwn(full, name)) drops = true;
    }
    for (const [name, value] of Object.entries(full)) {
      if (value === undefined) continue;
      out[name] = Object.hasOwn(given, name) ? fill(given[name], value) : value;
    }
    return out;
  };
  const filled = fill(input, answer.value);
  return drops ? null : { input: filled };
}

// ---------- one row per member ----------

/** Where in the input a value stands. */
interface Place {
  /** `units[].orgUnitId`: as `ids`, `used` and the contract name it. */
  member: string;
  /** `units[2].orgUnitId`: for a member the contract does not name. */
  path: string;
  /** The members next to it. */
  beside: Members;
  /** Below a member `<name>.**`: what every id there names, where that began and what is beside. */
  below?: { kind: IdKind; from: string; beside: Members };
  /** The ids that a body, which this place is in, gives its own parts. */
  parts?: ReadonlySet<string>;
}

/** Every id a value gives its parts: the values of the members called `id`. */
function partsOf(value: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const each of value) partsOf(each, out);
  else if (isMembers(value)) {
    if (isUuid(value.id)) out.add(value.id);
    for (const each of Object.values(value)) partsOf(each, out);
  }
  return out;
}

/** A member's name as written, in quotes when it could pass for more than a name. */
const written = (name: string): string =>
  /^[\p{L}\p{N}_-]+$/u.test(name) ? name : JSON.stringify(oneLine(name));

/** The rows of every member of `input` that is not in `used`. */
async function otherRows(
  path: string,
  {
    reader,
    ids,
    members,
    used,
    shown,
  }: {
    reader: CardReader;
    ids: IdMembers;
    members: ReadonlySet<string>;
    used: ReadonlySet<string>;
    /** Takes the ids that are shown as they are (`IDS_SHOWN`). */
    shown: Set<string>;
  },
  input: unknown,
): Promise<CardRow[]> {
  const rows: CardRow[] = [];
  /** What the ids of a member name; not what every object has under a name like `constructor`. */
  const told = (member: string): IdKind | undefined =>
    Object.hasOwn(ids, member) ? ids[member] : undefined;

  const labelOf = (place: Place, kind?: IdKind): Pick<CardRow, 'label' | 'labelKey'> => {
    if (!place.below && members.has(place.member)) {
      const name = place.member.slice(place.member.lastIndexOf('.') + 1);
      const key = [name, kind, IDS_SHOWN[`${path}.${place.member}`] && 'newId'].find(
        (each) => each && hasAssistantText(`assistant.card.${each}`),
      );
      if (key) return { labelKey: `assistant:card.${key}` };
    }
    return { label: { en: place.path } };
  };

  /** What an id is called; null for an id that is shown as it is. Without a name: no card. */
  async function nameAt(id: string, place: Place): Promise<Named | null> {
    const kind = place.below?.kind ?? told(place.member);
    const found = kind ? await reader.named(kind, id, place.below?.beside ?? place.beside) : null;
    if (found) return found;
    const at = place.below ? place.below.from : place.member;
    const mayShow = `${path}.${at}` in IDS_SHOWN && (!place.below || place.parts?.has(id));
    if (!mayShow) throw new CardHiddenError();
    shown.add(id);
    return null;
  }
  const isId = (value: unknown, place: Place): value is string =>
    typeof value === 'string' &&
    (isUuid(value) || (!place.below && told(place.member) !== undefined));

  async function add(value: unknown, place: Place): Promise<void> {
    if (used.has(place.member)) return;
    const kind = place.below?.kind ?? told(place.member);
    if (Array.isArray(value) && !value.some((each) => typeof each === 'object')) {
      const texts: string[] = [];
      for (const each of value) {
        const found = isId(each, place) ? await nameAt(each, place) : null;
        texts.push(String(found?.value ?? each));
      }
      rows.push({ ...labelOf(place, kind), value: texts });
    } else if (Array.isArray(value)) {
      for (const [index, each] of value.entries()) {
        // With a number before each, so that no member can pass for one of the item before it.
        if (value.length > 1) rows.push({ labelKey: 'assistant:card.item', value: index + 1 });
        await add(each, {
          ...place,
          member: `${place.member}[]`,
          path: `${place.path}[${index + 1}]`,
        });
      }
    } else if (isMembers(value)) {
      const entries = Object.entries(value);
      if (entries.length === 0) rows.push({ ...labelOf(place), value: null });
      await addAll(entries, value, place);
    } else if (isId(value, place)) {
      const found = await nameAt(value, place);
      rows.push(
        {
          ...labelOf(place, kind),
          ...(found?.type && { type: found.type }),
          value: found?.value ?? value,
        },
        ...(found?.rows ?? []),
      );
    } else {
      rows.push({ ...labelOf(place, kind), value: value as CardValue });
    }
  }

  async function addAll(entries: [string, unknown][], beside: Members, at?: Place) {
    const places = entries.map(([name, value]) => {
      // `written`: a name with a dot in it is no way to a member below another.
      const member = at ? `${at.member}.${written(name)}` : written(name);
      const kind = told(`${member}.**`);
      return { name, value, member, below: at?.below ?? (kind && { kind, from: member, beside }) };
    });
    // What something is comes before what is said of it, whatever order the input has.
    const first = (member: string) => (told(member) ? 0 : 1);
    places.sort((a, b) => first(a.member) - first(b.member));
    for (const { name, value, member, below } of places) {
      if (!at && SAYS_NOTHING.includes(name) && members.has(name)) continue;
      const place = { member, path: '', beside, ...(below && { below }), ...partsAt(name, value) };
      const called = isUuid(name) ? (await nameAt(name, { ...at, ...place }))?.value : undefined;
      const label = called === undefined ? written(name) : JSON.stringify(called);
      await add(value, { ...at, ...place, path: at ? `${at.path}.${label}` : label });
    }

    function partsAt(name: string, value: unknown): Pick<Place, 'parts'> {
      return !at?.parts && name === 'body' ? { parts: partsOf(value) } : {};
    }
  }

  if (isMembers(input)) await addAll(Object.entries(input), input);
  else if (input !== undefined) await add(input, { member: '', path: 'input', beside: {} });
  return rows;
}

// ---------- the card ----------

const shownValue = (value: CardValue): CardValue =>
  typeof value === 'string'
    ? visible(value)
    : Array.isArray(value)
      ? value.map(visible)
      : typeof value === 'object' && value !== null
        ? { amount: value.amount, currency: oneLine(value.currency) }
        : value;

/** A row whose texts hold nothing that a reader does not see. */
const shownRow = (row: CardRow): CardRow => ({
  ...row,
  ...(row.label && {
    label: Object.fromEntries(Object.entries(row.label).map(([lang, t]) => [lang, oneLine(t)])),
  }),
  value: shownValue(row.value),
  ...(row.old !== undefined && { old: shownValue(row.old) }),
});

/**
 * What the action `path` with `input` would do, as the user of `ctx` may read it now. `hidden` for
 * an input that names what they cannot read, for an id nobody can judge, and for an action the
 * assistant does not offer. An error that is no refusal (a database that is down) is thrown on.
 * `unsaved`: the names of records that only an open proposal of the same turn will make, taken from
 * the cards of those proposals; without it such a record has no name and hides the card.
 */
export async function cardOf(
  ctx: TenantContext,
  path: string,
  input: unknown,
  unsaved?: UnsavedNames,
): Promise<ActionCard> {
  if (outsideAssistant(ctx)) return HIDDEN;
  const action = offeredAction(path);
  if (action === null) return HIDDEN;
  const { card, ids = {} } =
    action.rule.class === 'read' ? ({} as Partial<SavingRule>) : action.rule;
  try {
    const members = namedMembers(action.input);
    const taken = await asTaken(path, input, members);
    if (taken === null) return HIDDEN;
    const filled = taken.input;
    // A row's own card reads members.
    if (card && !isMembers(filled)) return HIDDEN;
    const reader = await cardReader(ctx, filled, unsaved);
    const own = card ? await card(ctx, filled, reader) : { rows: [], used: [] };
    if (own === 'hidden') return HIDDEN;
    const used = new Set(own.used);
    const shown = new Set<string>();
    const others = await otherRows(path, { reader, ids, members, used, shown }, filled);
    const rows = [...own.rows, ...others].map(shownRow);
    // Also for a row's own card and for a text that is nothing but an id.
    const bare = rows.flatMap((row) => row.value).some((v) => isUuid(v) && !shown.has(v));
    return bare ? HIDDEN : { kind: 'card', path, titleKey: `assistant:actions.${path}`, rows };
  } catch (error) {
    if (isRefusal(error)) return HIDDEN;
    throw error;
  }
}

// ---------- the sentence ----------

/** The longest sentence: a longer one is not cut, for a cut one would confirm something unseen. */
export const STATEMENT_MAX = 400;
/** What a line break of a value is in the sentence. */
const LINE_BREAK = '⏎';

/** Every mark that reads like a double quotation mark, whatever script or block it is from. */
const QUOTE_MARKS = /[“”„‟‶‷″‴⁗〝〞〟＂«»❝❞❠⹂ʺˮ˝״\u{1F676}-\u{1F678}]/gu;

/**
 * A text of the data in the sentence. All but a single word stands in quotation marks that no text
 * can hold itself, so what a record is called cannot pass for the server's own words; so does a
 * single word that is one of `ownWords`.
 */
function quoted(text: string, ownWords: readonly string[] = []): string {
  const line = visible(text).replaceAll('\n', LINE_BREAK).replace(QUOTE_MARKS, '"');
  const isOwn = ownWords.some((word) => word.toLowerCase() === line.toLowerCase());
  return !isOwn &&
    /^[\p{L}\p{N}](?:[\p{L}\p{M}\p{N}@._+/\u0027\u2019-]*[\p{L}\p{M}\p{N}])?$/u.test(line)
    ? line
    : `“${line}”`;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z$/;
/** Whether a text is a day (or a moment) that exists: 31 February is a text like any other. */
const isMoment = (text: string): boolean => {
  const at = new Date(text);
  return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(text.slice(0, 10));
};

function spoken({ value, type }: CardRow, lang: string): string {
  const own = (key: string) => assistantText(`assistant.card.${key}`, lang);
  if (value === null || (Array.isArray(value) && value.length === 0)) return own('empty');
  // A text "nothing" is not an empty field.
  const ownWords = ['empty', 'yes', 'no'].map(own);
  if (Array.isArray(value)) return value.map((each) => quoted(each, ownWords)).join(', ');
  if (typeof value === 'boolean') return own(value ? 'yes' : 'no');
  if (typeof value === 'number') return formatNumber(value, lang);
  if (typeof value === 'object') {
    // A currency that is no code would be printed as it is.
    return /^[A-Z]{3}$/.test(value.currency)
      ? formatMoney(value, lang)
      : `${formatNumber(value.amount, lang)} ${quoted(value.currency)}`;
  }
  if (type === 'date' && DATE.test(value) && isMoment(value)) return formatDate(value, lang);
  if (type === 'dateTime' && DATE_TIME.test(value) && isMoment(value)) {
    return `${formatDateTime(value, lang, 'UTC')} UTC`;
  }
  return quoted(value, ownWords);
}

const keyOf = (key: string): string => key.replace(':', '.');

/** The sentences of the changes of one record; every other action is said by its title. */
const RECORD_STATEMENTS: Readonly<Record<string, string>> = {
  'records.create': 'create',
  'records.update': 'update',
  'records.remove': 'remove',
};

/**
 * What a card asks, in one sentence of the server's: "To be saved: Order, Acme: Stage Lost." Null
 * for a hidden card and for a sentence of more than `STATEMENT_MAX` characters.
 */
export function statementOf(card: ActionCard, lang: string): string | null {
  if (card.kind === 'hidden') return null;
  const statement = RECORD_STATEMENTS[card.path];
  const isSubject = ({ labelKey }: CardRow) =>
    statement !== undefined &&
    (labelKey === 'assistant:card.type' || labelKey === 'assistant:card.record');
  const said = card.rows
    .filter((row) => !isSubject(row))
    .map((row) => {
      // A name of the configuration is a text of the data too, but often of two words.
      const label = row.labelKey
        ? assistantText(keyOf(row.labelKey), lang)
        : labelText(textIn(row.label ?? {}, lang));
      return `${label} ${spoken(row, lang)}`;
    });
  const subject = statement
    ? card.rows
        .filter(isSubject)
        .map((row) => spoken(row, lang))
        .join(', ')
    : assistantText(keyOf(card.titleKey), lang);
  const what = [subject, ...(said.length > 0 ? [said.join(', ')] : [])].join(': ');
  const text = assistantText(`assistant.statement.${statement ?? 'other'}`, lang, { what });
  return [...text].length > STATEMENT_MAX ? null : text;
}

/** A label as it is, when it is words and nothing else; else as any other text of the data. */
const labelText = (label: string): string =>
  /^[\p{L}\p{M}\p{N}]+( [\p{L}\p{M}\p{N}]+)*$/u.test(label) ? label : quoted(label);
