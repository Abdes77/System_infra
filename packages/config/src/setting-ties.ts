// The settings of a block that are made of other settings of the same block (configuration.md
// §5.9, step TUI10S03). A measure or a column has a `key`, and other settings name it by that key,
// not by the field: the calculated column "Average salary" (`pay_sum / count`), the sort by it,
// the total under a column. When a hidden field takes the measure, those words would stay and
// tell of it, so they go too. `@erp/config` cannot import `@erp/print`, so it holds the names here.
//
// `needed` is the list a block cannot be without (`min(1)` in its settings): when hidden fields
// take its last element, the block goes, as it does for a hidden field outside every list. A list
// stored empty stays as stored, so a builder still sees his own mistake. An element may hold a list
// of its own (the `fields` of a section): the element goes when that list lost its last one.
//
// A tied setting of the wrong shape, a string where the object should stand (`sort: 'pay_sum'`), is
// read as the value the object would hold under `names`: publishing does not check the settings of a
// block, so it can be stored, and it would keep the key.
//
// An element of the needed list may also stand for a slot of the node (`slots`, step TUI10S06d): a
// tab is drawn with the slot its `id` names, and nothing else draws that slot. When a hidden field
// takes the tab, its slot goes with it, but for a slot that an element that stays names too.
//
// `PATH_SETTINGS`, at the end, are the arrays that are one path, not a list (step TUI10S06a).
//
// `packages/print/test/setting-ties.test.ts` proves the lines of the print and report blocks against
// their settings, `packages/blocks/test/setting-ties.test.ts` those of the standard blocks.

/** A setting that names elements by their `key`. */
export interface TiedSetting {
  /** The member of `settings`: of an array the naming elements go, an object goes as a whole. */
  readonly member: string;
  /** The member of that element or object which names a key. */
  readonly names: string;
  /** Its value is a formula with the key as a name in it; else the value is the key itself. */
  readonly formula?: true;
}

export interface SettingTies {
  readonly needed: string;
  readonly tied: readonly TiedSetting[];
  /** The member of an element of the needed list that names the slot drawn for it. */
  readonly slots?: string;
}

/** Per block type, as stored in a node's `type`. Look a type up with `settingTiesOf`. */
export const SETTING_TIES: Readonly<Record<string, SettingTies>> = {
  'report.table': {
    needed: 'measures',
    tied: [
      { member: 'calculated', names: 'formula', formula: true },
      { member: 'sort', names: 'by' },
    ],
  },
  'report.list': { needed: 'columns', tied: [] },
  'report.params': { needed: 'items', tied: [] },
  'print.lines': { needed: 'columns', tied: [{ member: 'totals', names: 'columnKey' }] },
  'print.fields': { needed: 'fields', tied: [] },
  'print.totals': { needed: 'rows', tied: [] },
  calendar: { needed: 'sources', tied: [] },
  list: { needed: 'columns', tied: [] },
  detail: { needed: 'sections', tied: [] },
  form: { needed: 'sections', tied: [] },
  tabs: { needed: 'tabs', tied: [], slots: 'id' },
};

/** The ties of a block type; none for a type named like a member of `Object`. */
export const settingTiesOf = (type: string): SettingTies | undefined =>
  Object.hasOwn(SETTING_TIES, type) ? SETTING_TIES[type] : undefined;

/**
 * A setting whose array is one path through references: a member of `settings` or, with `list`, of
 * each object in that array of `settings`. Without one of its steps it would lead to another field,
 * so it is never cut: with a hidden step, what holds it goes.
 */
export interface PathSetting {
  readonly list?: string;
  readonly member: string;
}

/** Per block type, as stored in a node's `type`. Look a type up with `pathSettingsOf`. */
export const PATH_SETTINGS: Readonly<Record<string, readonly PathSetting[]>> = {
  'print.field': [{ member: 'via' }],
  'print.fields': [{ list: 'fields', member: 'via' }],
};

/** The path settings of a block type; none for a type named like a member of `Object`. */
export const pathSettingsOf = (type: string): readonly PathSetting[] =>
  Object.hasOwn(PATH_SETTINGS, type) ? (PATH_SETTINGS[type] ?? []) : [];
