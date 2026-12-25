// The ids of Notion, for the connector (connectors/types/notion.ts), the cells and the source: which
// text is the id of a property, the one form of a UUID, and how the properties of a wide table are
// shared out over calls. Pure, and without imports, so a connector file can use it without loading
// the sources.
//
// A property id comes from the vendor URL-encoded (`f%5C%5C%3Ap`) and goes back as it came, never
// through an encoder again. No page says which characters it can hold; taken is what
// `encodeURIComponent` leaves or makes. So a `:`, a `,` and a `&` never stand bare in one.

const PROPERTY_ID = /^(?:[A-Za-z0-9_~.!'()*-]|%[0-9A-Fa-f]{2}){1,200}$/;
const CONTROL = /\p{Cc}/u;

/**
 * Whether this is a property id that can stand in a path and in a query as it is: decoded it is valid
 * UTF-8 without control characters, and no part of it between slashes is `.` or `..`, which the
 * parser of addresses would resolve (`%2e%2e` too).
 */
export function isPropertyId(value: unknown): value is string {
  if (typeof value !== 'string' || !PROPERTY_ID.test(value)) return false;
  let text: string;
  try {
    text = decodeURIComponent(value);
  } catch {
    return false;
  }
  if (CONTROL.test(text)) return false;
  return !text.split(/[/\\]/).some((part) => part === '.' || part === '..');
}

const UUID = /^([0-9a-f]{8})(-?)([0-9a-f]{4})\2([0-9a-f]{4})\2([0-9a-f]{4})\2([0-9a-f]{12})$/i;

/** A UUID, written with its hyphens or without any, in lower case with them; else null. */
export function uuidOf(text: unknown): string | null {
  const parts = typeof text === 'string' ? UUID.exec(text) : null;
  if (parts === null) return null;
  const [, a, , b, c, d, e] = parts;
  return `${a}-${b}-${c}-${d}-${e}`.toLowerCase();
}

/** The query name that asks for a property, once per id. */
export const PROPERTY_PARAMETER = 'filter_properties';
/** The most properties one call names, and the most characters it names them with: limits of ours. */
export const PROPERTIES_PER_CALL = 100;
export const QUERY_CHARS = 6_000;
/** With one more call for the cut values of a row this is the four calls of a page. */
const GROUPS = 3;

/** The characters of `filter_properties=<id>&` as it is sent: the address parser writes `'` as `%27`. */
const charsOf = (id: string): number =>
  PROPERTY_PARAMETER.length + 2 + id.length + 2 * (id.split("'").length - 1);

/**
 * The ids in groups of one call each, each id in the first group with room for it, and in `left`
 * those that fit into none. The same ids in the same order always give the same groups; an id named
 * twice counts once.
 */
export function groupsOf(ids: readonly string[]): { groups: string[][]; left: string[] } {
  const open: { ids: string[]; chars: number }[] = [];
  const left: string[] = [];
  for (const id of new Set(ids)) {
    const chars = charsOf(id);
    let group = open.find(
      (g) => g.ids.length < PROPERTIES_PER_CALL && g.chars + chars <= QUERY_CHARS,
    );
    if (group === undefined && open.length < GROUPS && chars <= QUERY_CHARS) {
      group = { ids: [], chars: 0 };
      open.push(group);
    }
    if (group === undefined) {
      left.push(id);
      continue;
    }
    group.ids.push(id);
    group.chars += chars;
  }
  return { groups: open.map((group) => group.ids), left };
}
