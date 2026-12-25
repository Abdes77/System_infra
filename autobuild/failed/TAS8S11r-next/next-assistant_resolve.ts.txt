// Which record or person a name in the user's message means (docs/design/part-46.md D6, 2): looked
// up with the caller's own rights, equal and not merely containing ("Bo" is not "Bosch"), and only
// good when there is exactly one. Whatever cannot be said for certain is `unclear`, never an error:
// the change is then asked.
import { listOrgUnits } from '@erp/permissions/server';
import type { ExprNode } from '@erp/records';
import { listEntities } from '@erp/records/entities';
import type { TenantContext } from '../middleware/context.ts';
import { entityName } from '../money/entity-names.ts';
import {
  findPeople,
  listPeople,
  PEOPLE_LIMIT_MAX,
  PEOPLE_QUERY_MAX,
} from '../notifications/people.ts';
import { foldName, lookOf, type NameResult, nameKey } from './permit.ts';

/** The rows looked through for equal labels; more of them are not counted. */
const ROWS_MAX = 50;
const NAME_MAX = 200;
/** The most names looked up for one message. */
export const NAMES_MAX = 200;

const UNCLEAR: NameResult = { kind: 'unclear' };

/** The words of a name looked for; more of them find no fewer twins. */
const WORDS_MAX = 8;
/** Characters nobody sees that text brings along, looked for inside the words of a twin. */
const UNSEEN = [...'\u00ad\u034f\u061c\u200b\u200c\u200d\u200e\u200f\u2060\ufe0f\ufeff'];
const LIGATURES = [...'ﬃﬄﬀﬁﬂﬆ'];

/** A name without its marks: "Acme Inc." and "Acme Inc", "O’Brien" and "O'Brien" are twins. */
const twinOf = (name: string): string =>
  lookOf(
    lookOf(name)
      .replace(/[\p{Pd}_]/gu, ' ')
      .replace(/\p{P}/gu, ''),
  );

/** A name that holds a character which only looks like another: no search finds all its twins. */
const isOdd = (name: string): boolean =>
  name.normalize('NFKC') !== name.normalize('NFC') ||
  /[\p{Default_Ignorable_Code_Point}\p{Cf}]/u.test(name);

/**
 * The one id whose name equals `name`, case and outer spaces aside. Another that looks the same
 * makes it unclear, also when no name is equal: the user cannot have said which.
 */
function equalTo(name: string, found: readonly { id: string; name: unknown }[]): NameResult {
  const looks = twinOf(name);
  const [one, ...more] = found.filter(
    (each): each is { id: string; name: string } =>
      typeof each.name === 'string' && twinOf(each.name) === looks,
  );
  if (!one) return { kind: 'none' };
  return more.length === 0 && foldName(one.name) === foldName(name)
    ? { kind: 'one', id: one.id }
    : UNCLEAR;
}

/** Ways to write a word that look the same: accents apart, wide letters, letters joined. */
function writingsOf(word: string): string[] {
  const wide = word.replace(/[!-~]/gu, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0));
  const joined = LIGATURES.reduce(
    (text, one) => text.replaceAll(one.normalize('NFKC'), one),
    word.toLowerCase(),
  );
  return [
    ...new Set([
      word,
      word.normalize('NFD'),
      wide,
      ...(joined === word.toLowerCase() ? [] : [joined]),
    ]),
  ];
}

/**
 * The records whose label holds every word of `name`, in any of those writings, so that one which
 * only looks the same is among them; or a half of each of the longest words beside a character
 * nobody sees, which stands inside one. `contains`, because long text has no `eq`; it ignores
 * case. The common way is asked first and few labels hold an unseen character, so it stays cheap.
 */
function filterFor(label: string, name: string): ExprNode {
  const parts = name
    .normalize('NFC')
    .split(/[\s\p{P}]+/u)
    .filter((word) => word !== '');
  const words = [...new Set(parts.length > 0 ? parts : [name])]
    .sort((a, b) => b.length - a.length)
    .slice(0, WORDS_MAX);
  const holds = (values: string[]): ExprNode => ({
    op: 'or',
    args: values.map((value) => ({
      op: 'contains',
      left: { field: label },
      right: { value },
    })),
  });
  const halves = words
    .filter((word) => word.length > 1)
    .slice(0, 3)
    .map((word) => {
      const half = Math.ceil(word.length / 2);
      return holds([word.slice(0, half), word.slice(half)]);
    });
  const whole: ExprNode = { op: 'and', args: words.map((word) => holds(writingsOf(word))) };
  if (halves.length === 0) return whole;
  return { op: 'or', args: [whole, { op: 'and', args: [...halves, holds(UNSEEN)] }] };
}

/** The record of a type that is called `name`, among those the caller may read. */
export async function resolveName(
  ctx: TenantContext,
  typeId: string,
  name: string,
): Promise<NameResult> {
  const wanted = name.trim();
  if (wanted === '' || wanted.length > NAME_MAX || isOdd(wanted)) return UNCLEAR;
  const type = ctx.schema.types.find((t) => t.id === typeId);
  const access = ctx.policy.types[typeId] ?? ctx.policy.all;
  if (!type || !access?.read.allow) return UNCLEAR;
  const label = type.labelFieldId;
  // Its records have no name the user could have typed.
  if (label === undefined || access.hidden.includes(label)) return { kind: 'none' };
  try {
    const { rows, nextCursor } = await ctx.store.list({
      typeId,
      filter: { v: 1, root: filterFor(label, wanted) },
      limit: ROWS_MAX + 1,
    });
    if (rows.length > ROWS_MAX || nextCursor !== null) return UNCLEAR;
    return equalTo(
      wanted,
      rows.map((row) => ({ id: row.id, name: row.values[label] })),
    );
  } catch {
    return UNCLEAR;
  }
}

/** The member of the workspace who is called `name`. */
export async function resolvePerson(ctx: TenantContext, name: string): Promise<NameResult> {
  const wanted = name.trim();
  if (wanted === '' || wanted.length > PEOPLE_QUERY_MAX || isOdd(wanted)) return UNCLEAR;
  try {
    const people = await listPeople(ctx.tenant.id, { query: wanted, limit: PEOPLE_LIMIT_MAX });
    // The list is cut there: another of the same name could follow.
    if (people.length >= PEOPLE_LIMIT_MAX) return UNCLEAR;
    const looks = twinOf(wanted);
    return equalTo(wanted, await findPeople(ctx.tenant.id, (each) => twinOf(each) === looks));
  } catch {
    return UNCLEAR;
  }
}

/**
 * Whether an organisation unit or a company of the workspace is called `name`. A permit never
 * saves one, so it is only asked whether there is one to mean.
 */
async function resolvePlace(
  ctx: TenantContext,
  of: 'orgUnit' | 'legalEntity',
  name: string,
): Promise<NameResult> {
  try {
    const looks = twinOf(name);
    const names =
      of === 'orgUnit'
        ? (await listOrgUnits(ctx.db)).flatMap((unit) => Object.values(unit.name))
        : (await listEntities(ctx.db)).map((entity) => entityName(entity, ctx.tenant.name));
    return names.some((each) => twinOf(each) === looks) ? UNCLEAR : { kind: 'none' };
  } catch {
    return UNCLEAR;
  }
}

const answerFor = (ctx: TenantContext, of: string, name: string): Promise<NameResult> => {
  if (of === 'person') return resolvePerson(ctx, name);
  if (of === 'orgUnit' || of === 'legalEntity') return resolvePlace(ctx, of, name);
  return resolveName(ctx, of, name);
};

/** The answers for the names of `namesIn`, for `readPermit`; past `NAMES_MAX` all are `unclear`. */
export async function resolveNames(
  ctx: TenantContext,
  wanted: readonly { of: string; name: string }[],
): Promise<Map<string, NameResult>> {
  const found = new Map<string, NameResult>();
  for (const { of, name } of wanted) {
    const key = nameKey(of, name);
    if (found.has(key)) continue;
    if (found.size >= NAMES_MAX) found.set(key, UNCLEAR);
    else found.set(key, await answerFor(ctx, of, name));
  }
  return found;
}
