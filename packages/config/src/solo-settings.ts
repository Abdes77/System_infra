// The optional settings of a block that go alone when they name a hidden field (configuration.md
// §5.9, step TS10AS20). Without a line here a block whose setting names a hidden field, with no
// array element to remove instead, is removed whole, and its page with it when it is the root:
// `@erp/config` cannot import `@erp/blocks`, so it does not know which settings are optional.
//
// A setting may stand here only when the block without it shows the same thing with less on it,
// as it does for a field the user cannot see:
// - `board.sumFieldId`: the board draws no totals (`sumField` of the board's `model.ts`);
// - `calendar.sources[].titleFieldId`: the entries take the type's label field;
// - `calendar.sources[].colorFieldId`: the entries have no colour.
// Not here, on purpose:
// - `calendar.sources[].endFieldId`: without it the calendar would let the user move an entry and
//   leave its hidden end behind (`canMoveSource` of the calendar's `move.ts`), so the source goes;
// - every other optional field setting (the measure of a figure, the group of a chart, those of the
//   print and report blocks): without its field the block would show something else than it says.
// `packages/blocks/test/hidden-settings.test.ts` proves each line against the block's settings.

/** One setting: a member of `settings` or, with `list`, of each object in that array of `settings`. */
export interface SoloSetting {
  readonly list?: string;
  readonly member: string;
}

/** Per block type, as stored in a node's `type`. Look a type up with `soloSettingsOf`. */
export const SOLO_SETTINGS: Readonly<Record<string, readonly SoloSetting[]>> = {
  board: [{ member: 'sumFieldId' }],
  calendar: [
    { list: 'sources', member: 'titleFieldId' },
    { list: 'sources', member: 'colorFieldId' },
  ],
};

/** The settings of a block type that go alone; none for a type named like a member of `Object`. */
export const soloSettingsOf = (type: string): readonly SoloSetting[] =>
  Object.hasOwn(SOLO_SETTINGS, type) ? (SOLO_SETTINGS[type] ?? []) : [];
