// The list of settings that `resolveConfig` leaves out alone when their field is hidden
// (`packages/config/src/solo-settings.ts`, configuration.md §5.9) is data in `@erp/config`, which
// cannot import the blocks. This keeps it true: every entry is a field setting of a standard
// block, optional there, and the settings without it still parse, with no default in its place.
import { describe, expect, it } from 'vitest';
import { SOLO_SETTINGS } from '../../config/src/solo-settings.ts';
import { createRegistry, registerStandardBlocks, settingsJsonSchema } from '../src';

const registry = createRegistry();
registerStandardBlocks(registry);

const id = (n: number) => `0190f520-0000-7000-8000-${String(n).padStart(12, '0')}`;
const source = {
  typeId: id(1),
  startFieldId: id(2),
  endFieldId: id(3),
  titleFieldId: id(4),
  colorFieldId: id(5),
};
/** Settings of each listed block with every listed member set. */
const FULL: Record<string, Record<string, unknown>> = {
  board: { typeId: id(1), columnFieldId: id(2), titleFieldId: id(3), sumFieldId: id(4) },
  calendar: { sources: [source, source] },
};

interface Schema {
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
  type?: string;
  'x-widget'?: string;
}

const ENTRIES = Object.entries(SOLO_SETTINGS).flatMap(([type, places]) =>
  places.map(({ list, member }) => ({ type, list, member })),
);

describe('the settings that go alone when their field is hidden', () => {
  it('are the three decided ones', () => {
    expect(ENTRIES).toEqual([
      { type: 'board', list: undefined, member: 'sumFieldId' },
      { type: 'calendar', list: 'sources', member: 'titleFieldId' },
      { type: 'calendar', list: 'sources', member: 'colorFieldId' },
    ]);
  });

  it.each(ENTRIES)(
    '$type $list $member is an optional field setting of the block, which parses without it',
    ({ type, list, member }) => {
      const def = registry.get(type);
      if (!def) throw new Error(`no block ${type}`);
      const root = settingsJsonSchema(def) as Schema;
      const at = list === undefined ? root : root.properties?.[list]?.items;
      expect(at?.properties?.[member]).toMatchObject({ type: 'string', 'x-widget': 'field' });
      expect(at?.required ?? []).not.toContain(member);

      const full = FULL[type] as Record<string, unknown>;
      const parse = (settings: unknown) => def.settings.parse(settings) as Record<string, unknown>;
      /** The objects of parsed settings that hold the member. */
      const holders = (settings: Record<string, unknown>) =>
        list === undefined ? [settings] : (settings[list] as Record<string, unknown>[]);
      for (const holder of holders(parse(full))) expect(holder[member]).toMatch(/^0190f520-/);

      const drop = (holder: Record<string, unknown>) =>
        Object.fromEntries(Object.entries(holder).filter(([name]) => name !== member));
      const without =
        list === undefined ? drop(full) : { ...full, [list]: holders(full).map(drop) };
      for (const holder of holders(parse(without))) expect(holder).not.toHaveProperty(member);
    },
  );
});
