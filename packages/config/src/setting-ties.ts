// The settings of a block that are made of other settings of the same block (configuration.md
// §5.9, step TUI10S03). A measure or a column has a `key`, and other settings name it by that key,
// not by the field: the calculated column "Average salary" (`pay_sum / count`), the sort by it,
// the total under a column. When a hidden field takes the measure, those words would stay and
// tell of it, so they go too. `@erp/config` cannot import `@erp/print`, so it holds the names here.
//
// `needed` is the list a block cannot be without (`min(1)` in its settings): when hidden fields
// take its last element, the block goes, as it does for a hidden field outside every list. A list
// stored empty stays as stored, so a builder still sees his own mistake.
// `packages/print/test/setting-ties.test.ts` proves each line against the block's settings.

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
};

/** The ties of a block type; none for a type named like a member of `Object`. */
export const settingTiesOf = (type: string): SettingTies | undefined =>
  Object.hasOwn(SETTING_TIES, type) ? SETTING_TIES[type] : undefined;
