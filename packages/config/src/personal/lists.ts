// The lists inside the settings of a block a person may order and cut (docs/design/part-47.md,
// section 5; Q47.101): per block type how the ids are read, how they are put back, and how few and
// how many there may be. Pure. The numbers are those of the blocks' own schemas, which this package
// cannot import: packages/blocks/test/personal-lists.test.ts holds the two together, and holds every
// standard block to an entry here or to a sentence why it has none.
//
// Settings come as the configuration has them, so any shape may stand there. One that is not the
// expected one is no list: `read` gives null, `put` gives the settings back, neither throws.

export interface PersonalList {
  /** The list's name in a container's key: `<nodeId>#<list>`. */
  list: 'columns' | 'fields' | 'cardFieldIds' | 'tabs';
  /** Least number of ids in the whole block. */
  min: number;
  /** Largest number of ids in the whole block. */
  max: number;
  /** Largest number of ids in one group (a section). */
  groupMax: number;
  /** Whether an own field of the block's record type may stand here. */
  own: boolean;
  /** The ids in the order of the settings, by group: a section of `fields`, else one group. Null: no list here. */
  read(settings: unknown): string[][] | null;
  /**
   * The settings with the list as `groups` says, one entry for each group `read` gave; an empty
   * section goes. An id the settings do not hold makes a new item where `own` is true, else it is
   * passed over. The settings as they are when there is no list or the number of groups differs.
   */
  put(settings: unknown, groups: readonly (readonly string[])[]): unknown;
}

type Members = Record<string, unknown>;

const isObject = (v: unknown): v is Members =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

/** The own member `name` of an object; undefined when there is none. */
const memberOf = (v: unknown, name: string): unknown =>
  isObject(v) && Object.hasOwn(v, name) ? v[name] : undefined;

/** How one kind of item names its id, and the item made for an own field, where one may stand. */
interface Item {
  idOf(item: unknown): unknown;
  make?: (id: string) => unknown;
}

/** The ids of each array of `lists`; null when one is no array, is empty, or an id is no text or there twice. */
function idsOf(lists: readonly unknown[], { idOf }: Item): string[][] | null {
  const seen = new Set<string>();
  const groups: string[][] = [];
  for (const items of lists) {
    if (!Array.isArray(items) || items.length === 0) return null;
    const ids: string[] = [];
    for (const item of items) {
      const id = idOf(item);
      if (typeof id !== 'string' || seen.has(id)) return null;
      seen.add(id);
      ids.push(id);
    }
    groups.push(ids);
  }
  return groups.length === 0 ? null : groups;
}

/** The items of `lists` as `groups` names them, each the very one it was. */
function itemsOf(
  lists: readonly unknown[],
  { idOf, make }: Item,
  groups: readonly (readonly string[])[],
): unknown[][] {
  const items = new Map(lists.flat().map((item) => [idOf(item), item]));
  return groups.map((ids) =>
    ids.flatMap((id) => (items.has(id) ? [items.get(id)] : make ? [make(id)] : [])),
  );
}

/** A list that is one array of the settings; `replaced`: whether something else is drawn in its place. */
function oneArray(
  list: PersonalList['list'],
  min: number,
  max: number,
  item: Item,
  replaced: (settings: unknown) => boolean = () => false,
): PersonalList {
  const read = (settings: unknown) =>
    replaced(settings) ? null : idsOf([memberOf(settings, list)], item);
  return {
    list,
    min,
    max,
    groupMax: max,
    own: item.make !== undefined,
    read,
    put(settings, groups) {
      if (read(settings)?.length !== groups.length) return settings;
      const [items] = itemsOf([memberOf(settings, list)], item, groups);
      return { ...(settings as Members), [list]: items };
    },
  };
}

/** The fields of all `sections`, a group for each section. */
function sectionFields(item: Item): PersonalList {
  const fieldsOf = (settings: unknown): unknown[] => {
    const sections = memberOf(settings, 'sections');
    return Array.isArray(sections) ? sections.map((s) => memberOf(s, 'fields')) : [];
  };
  const read = (settings: unknown) => idsOf(fieldsOf(settings), item);
  return {
    list: 'fields',
    min: 1,
    // 20 sections of 60 fields.
    max: 1200,
    groupMax: 60,
    own: item.make !== undefined,
    read,
    put(settings, groups) {
      if (read(settings)?.length !== groups.length) return settings;
      const fields = itemsOf(fieldsOf(settings), item, groups);
      const all = settings as { sections: Members[] };
      const sections = all.sections.map((s, i) => ({ ...s, fields: fields[i] as unknown[] }));
      return { ...all, sections: sections.filter((s) => s.fields.length > 0) };
    },
  };
}

const itself = (item: unknown): unknown => item;

/**
 * By block type. The type comes from data, so look it up by `Object.hasOwn(PERSONAL_LISTS, type)`:
 * a block type called `constructor` has no list.
 */
export const PERSONAL_LISTS: Readonly<Record<string, PersonalList>> = Object.freeze({
  // A saved view that names columns puts them in the place of the block's own (`listWithView` of
  // @erp/blocks): an arrangement of these would be kept and never seen. Whether the view names any
  // is not known here, so a list with a view has no list to arrange, whatever it draws.
  list: oneArray(
    'columns',
    1,
    30,
    { idOf: (column) => memberOf(column, 'field'), make: (field) => ({ field }) },
    (settings) => memberOf(settings, 'viewId') !== undefined,
  ),
  detail: sectionFields({ idOf: itself, make: itself }),
  form: sectionFields({ idOf: itself }),
  board: oneArray('cardFieldIds', 0, 3, { idOf: itself }),
  tabs: oneArray('tabs', 1, 20, { idOf: (tab) => memberOf(tab, 'id') }),
});
