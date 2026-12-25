// Which record or person a name in the user's message means (docs/design/part-46.md D6, 2): looked
// up with the caller's own rights, equal and not merely containing ("Bo" is not "Bosch"), and only
// good when there is exactly one. Whatever cannot be said for certain is `unclear`, never an error:
// the change is then asked.
import type { ExprNode } from '@erp/records';
import type { TenantContext } from '../middleware/context.ts';
import { listPeople, PEOPLE_LIMIT_MAX, PEOPLE_QUERY_MAX } from '../notifications/people.ts';
import { foldName, type NameResult, nameKey } from './permit.ts';

/** The rows looked through for equal labels; more of them are not counted. */
const ROWS_MAX = 50;
const NAME_MAX = 200;
/** The most names looked up for one message. */
export const NAMES_MAX = 200;

const UNCLEAR: NameResult = { kind: 'unclear' };

/** The words of a name looked for; more of them find no fewer twins. */
const WORDS_MAX = 8;

/** A name as it looks: "Acme AB" with a no-break space, two spaces or an invisible character. */
const lookOf = (name: string): string =>
  name
    .normalize('NFKC')
    .replace(/[\p{Default_Ignorable_Code_Point}\p{Cf}]/gu, '')
    .trim()
    .replace(/\s+/gu, ' ')
    .toLowerCase();

/**
 * The one id whose name equals `name`, case and outer spaces aside. Another that looks the same
 * makes it unclear, also when no name is equal: the user cannot have said which.
 */
function equalTo(name: string, found: readonly { id: string; name: unknown }[]): NameResult {
  const looks = lookOf(name);
  const [one, ...more] = found.filter(
    (each): each is { id: string; name: string } =>
      typeof each.name === 'string' && lookOf(each.name) === looks,
  );
  if (!one) return { kind: 'none' };
  return more.length === 0 && foldName(one.name) === foldName(name)
    ? { kind: 'one', id: one.id }
    : UNCLEAR;
}

/**
 * The records whose label holds every word of `name`, in either way of writing its accents, so that
 * one which only looks the same is among them. `contains`, because long text has no `eq`; it
 * ignores case.
 */
function filterFor(label: string, name: string): ExprNode {
  const words = [...new Set(name.normalize('NFC').split(/\s+/u))]
    .sort((a, b) => b.length - a.length)
    .slice(0, WORDS_MAX);
  const holds = (value: string): ExprNode => ({
    op: 'contains',
    left: { field: label },
    right: { value },
  });
  const args = words.map((word): ExprNode => {
    const apart = word.normalize('NFD');
    return apart === word ? holds(word) : { op: 'or', args: [holds(word), holds(apart)] };
  });
  return { op: 'and', args };
}

/** The record of a type that is called `name`, among those the caller may read. */
export async function resolveName(
  ctx: TenantContext,
  typeId: string,
  name: string,
): Promise<NameResult> {
  const wanted = name.trim();
  if (wanted === '' || wanted.length > NAME_MAX) return UNCLEAR;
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
  if (wanted === '' || wanted.length > PEOPLE_QUERY_MAX) return UNCLEAR;
  try {
    const people = await listPeople(ctx.tenant.id, { query: wanted, limit: PEOPLE_LIMIT_MAX });
    // The list is cut there: another of the same name could follow.
    return people.length >= PEOPLE_LIMIT_MAX ? UNCLEAR : equalTo(wanted, people);
  } catch {
    return UNCLEAR;
  }
}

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
    else
      found.set(
        key,
        await (of === 'person' ? resolvePerson(ctx, name) : resolveName(ctx, of, name)),
      );
  }
  return found;
}
