// What a member sees of a calendar whose source he may not read (TUI09S05a), through the real path:
// `resolveConfig` over a page with the calendar as its root, then the block on what it gives. With
// one readable source left the calendar shows that one; a type he may not read is never asked for.
//
// Not here: a calendar whose only source the resolver takes out. The block then gets `sources: []`,
// which its schema refuses, as it must for the builder; the repair belongs in `@erp/config`
// (autobuild/reports/TUI09S05a.md, "Resolve").
import type { BlockNode } from '@erp/config';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ConfigInput, type ConfigObject, resolveConfig } from '../../../config/src/index.ts';
import {
  BlockBoundary,
  BlockRuntimeContext,
  createRegistry,
  registerStandardBlocks,
} from '../../src';
import { calendarBlock } from '../../src/blocks/calendar/definition.ts';
import { calendarPrint } from '../../src/blocks/calendar/print.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import {
  AT,
  AT_END,
  type CalendarRuntime,
  calendarRuntime,
  DUE,
  DUE_END,
  ITEM,
  itemType,
  MEETING,
  meetingType,
  record,
  STATUS,
  SUBJECT,
  setZone,
  TITLE,
  wait,
} from './helpers.tsx';

const id = (n: number) => `0190f520-0000-7000-8000-${String(n).padStart(12, '0')}`;
const PAGE = id(30);
const CLERK = id(20);
const yes = { allow: true };
const no = { allow: false };
const all = { read: yes, create: yes, update: yes, delete: yes };
const none = { read: no, create: no, update: no, delete: no };

const object = (objectId: string, kind: string, key: string, body: object): ConfigObject =>
  ({ id: objectId, kind, key, rev: 1, body }) as ConfigObject;

/** The configuration a clerk gets: `rule` is his rule for `item`, `hidden` its hidden fields. */
function forClerk(root: BlockNode, rule: object, hidden: readonly string[]) {
  const types = [itemType(), meetingType()].flatMap(({ fields, id: typeId, key, ...type }) => [
    object(typeId, 'record_type', key, {
      name: type.name,
      pluralName: type.pluralName,
      storage: 'json',
      ...(type.labelFieldId ? { labelFieldId: type.labelFieldId } : {}),
    }),
    ...fields.map(({ id: fieldId, key: fieldKey, readonly: _, ...body }) =>
      object(fieldId, 'field', fieldKey, body),
    ),
  ]);
  const fields = Object.fromEntries(hidden.map((f) => [f, 'hidden']));
  const input: ConfigInput = {
    layers: [
      {
        templateId: id(98),
        version: 1,
        doc: {
          schemaVersion: 2,
          objects: [
            ...types,
            object(CLERK, 'role', 'clerk', {
              name: { en: 'Clerk' },
              grants: {},
              rules: { [ITEM]: { ...rule, fields }, [MEETING]: all },
            }),
            object(PAGE, 'page', 'x_page', { title: { en: 'P' }, params: [], vars: [], root }),
          ],
        },
      },
    ],
    doc: { schemaVersion: 2, objects: [] },
    features: ['core', 'calendar.view'],
  };
  return resolveConfig(input, [CLERK], { id: id(99) });
}

const filter = { v: 1, root: { op: 'eq', left: { field: STATUS }, right: { value: 'open' } } };
const items = { typeId: ITEM, startFieldId: DUE, endFieldId: DUE_END, titleFieldId: TITLE };
const meetings = {
  typeId: MEETING,
  startFieldId: AT,
  endFieldId: AT_END,
  titleFieldId: SUBJECT,
};
const calendar = (...sources: object[]) =>
  ({ id: id(40), type: 'calendar', v: 1, settings: { sources } }) as BlockNode;

let view: Mounted;
let rt: CalendarRuntime;

beforeAll(async () => {
  await calendarBlock.component();
});
beforeEach(() => {
  view = mount();
  setZone('Europe/Berlin');
});
afterEach(() => {
  view.unmount();
  vi.restoreAllMocks();
});

async function show(config: ReturnType<typeof forClerk>) {
  const root = config.pages.find((p) => p.id === PAGE)?.root;
  if (!root) throw new Error('the page is gone');
  const registry = createRegistry();
  registerStandardBlocks(registry);
  rt = calendarRuntime({
    types: [...config.recordTypes],
    rows: [
      record(ITEM, { [DUE]: '2030-02-12', [TITLE]: 'Report' }),
      record(MEETING, { [AT]: '2030-02-12T08:00:00Z', [SUBJECT]: 'Call' }),
    ],
  });
  await view.render(
    <BlockRuntimeContext.Provider value={rt.runtime}>
      <BlockBoundary registry={registry} node={root} emit={() => {}} />
    </BlockRuntimeContext.Provider>,
  );
  const drawn = '[data-slot="calendar-block"], [data-slot="block-placeholder"]';
  for (let i = 0; i < 100 && !view.host.querySelector(drawn); i++) await wait(10);
}
const titles = () =>
  [...view.host.querySelectorAll('[data-slot="calendar-entry"] .font-bold')].map(
    (e) => e.textContent,
  );
const asked = () => [...new Set(rt.queries.map((x) => x.typeId))];

describe('calendar: a source the user may not read', () => {
  it.each<[string, object, readonly string[], object]>([
    ['its type is not readable at all', none, [], items],
    ['its type may be made but not read', { ...all, read: no }, [], items],
    ['its start is hidden', all, [DUE], items],
    ['its end is hidden', all, [DUE_END], items],
    ['a field of its filter is hidden', all, [STATUS], { ...items, filter }],
  ])('one of two, %s: the calendar shows the other one only', async (_, rule, hidden, source) => {
    await show(forClerk(calendar(source, meetings), rule, hidden));
    expect(titles()).toEqual(['Call']);
    expect(asked()).toEqual([MEETING]);
    expect(view.host.querySelector('[data-slot="calendar-failed"]')).toBeNull();
    expect(view.host.querySelector('[data-slot="block-placeholder"]')).toBeNull();
  });

  it('the only one, of a type he may make but not read: the sentence of a missing right', async () => {
    const config = forClerk(calendar(items), { ...all, read: no }, []);
    await show(config);
    expect(view.host.textContent).toBe('This calendar is not available.');
    expect(asked()).toEqual([]);
    // Nor is it asked for ahead of the page, nor printed.
    const settings = calendarBlock.settings.parse({ sources: [items] });
    const scope = { user: { id: null }, now: '2030-02-10T12:00:00.000Z' };
    expect(calendarBlock.data?.(settings, scope, config.recordTypes)).toEqual([]);
    const list = vi.fn(() => []);
    const ctx = { scope, recordTypes: config.recordTypes, lang: 'en', t: (k: string) => k, list };
    expect(calendarPrint(settings, ctx as never, 'UTC')).toEqual({ kind: 'stack', children: [] });
    expect(list).not.toHaveBeenCalled();
  });
});
