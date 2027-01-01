// The calendar block's definition: registered as a standard block behind `calendar.view`,
// settings with defaults and labels for the generated form (custom date fields only), and the
// data it declares: one list per visible source over the month of `today`, only when it is given
// the record types (a range value must be typed by the start field).
import { describe, expect, it } from 'vitest';
import {
  createRegistry,
  defineBlock,
  migrateNode,
  registerStandardBlocks,
  settingsJsonSchema,
} from '../../src';
import { calendarBlock } from '../../src/blocks/calendar/definition.ts';
import { rangeFilter, visibleSources } from '../../src/blocks/calendar/query.ts';
import {
  AT,
  AT_END,
  DUE,
  DUE_END,
  ITEM,
  itemType,
  MEETING,
  meetingType,
  STATUS,
  SUBJECT,
  TITLE,
} from './helpers.tsx';

const minimal = { sources: [{ typeId: ITEM, startFieldId: DUE }] };
const parse = (s: object) => calendarBlock.settings.parse(s);
const scope = { user: { id: null }, now: '2030-02-10T12:00:00.000Z' };
const cmp = (op: string, field: string, value: string) => ({
  op,
  left: { field },
  right: { value },
});

describe('calendar block definition', () => {
  it('is a standard block of the feature calendar.view with the events open and create', () => {
    const registry = createRegistry();
    registerStandardBlocks(registry);
    expect(registry.get('calendar')).toBe(calendarBlock);
    expect(defineBlock(calendarBlock)).toBe(calendarBlock);
    expect(calendarBlock.feature).toBe('calendar.view');
    expect(calendarBlock.version).toBe(1);
    expect(calendarBlock.events).toEqual(['open', 'create']);
  });

  it('fills defaults and refuses settings it cannot show', () => {
    expect(parse(minimal)).toEqual({
      ...minimal,
      view: 'month',
      weekStart: 'locale',
      allowMove: true,
    });
    const source = minimal.sources[0];
    const refused = [
      { sources: [] },
      { sources: [source, source, source, source] },
      { sources: [{ ...source, typeId: 'x_item' }] },
      { sources: [{ ...source, startFieldId: 'created_at' }] },
      { sources: [{ ...source, endFieldId: 'updated_at' }] },
      { sources: [{ ...source, colorFieldId: 'x_status' }] },
      { sources: [{ ...source, filter: { v: 1, root: { op: 'eq', left: { field: DUE } } } }] },
      { ...minimal, view: 'day' },
      { ...minimal, weekStart: 'saturday' },
      { ...minimal, allowMove: 'yes' },
    ];
    for (const s of refused) {
      expect(calendarBlock.settings.safeParse(s).success, JSON.stringify(s)).toBe(false);
    }
    expect(
      calendarBlock.settings.safeParse({
        sources: [
          { ...source, endFieldId: DUE_END, titleFieldId: 'created_at', colorFieldId: STATUS },
          { typeId: MEETING, startFieldId: AT },
          { typeId: MEETING, startFieldId: AT_END },
        ],
        view: 'agenda',
        weekStart: 'sunday',
        allowMove: false,
        label: { en: 'Due' },
      }).success,
    ).toBe(true);
  });

  it('labels every setting for the generated form and offers date fields for start and end', () => {
    const schema = settingsJsonSchema(calendarBlock) as {
      properties: Record<string, Record<string, unknown>>;
    };
    for (const [key, prop] of Object.entries(schema.properties)) {
      expect(prop['x-label'], key).toBe(`records:calendar.settings.${key}`);
      expect(typeof prop.title, key).toBe('string');
    }
    const items = schema.properties.sources?.items as {
      properties: Record<string, Record<string, unknown>>;
    };
    for (const [key, prop] of Object.entries(items.properties)) {
      expect(prop['x-label'], key).toBe(`records:calendar.settings.${key}`);
    }
    const p = items.properties;
    expect(p.typeId?.['x-widget']).toBe('recordType');
    expect(p.startFieldId?.['x-widget']).toBe('field');
    expect(p.startFieldId?.['x-field-types']).toEqual(['date', 'dateTime']);
    expect(p.startFieldId?.pattern).toEqual(expect.any(String));
    expect(p.endFieldId?.['x-field-types']).toEqual(['date', 'dateTime']);
    expect(p.colorFieldId?.['x-field-types']).toEqual(['choice']);
    expect(p.titleFieldId?.['x-widget']).toBe('field');
    expect(p.titleFieldId?.pattern).toBeUndefined();
    expect(p.filter?.['x-widget']).toBe('expression');
  });

  it('migrates a stored version 1 node by validating it', () => {
    const node = { id: TITLE, type: 'calendar', v: 1, settings: minimal };
    expect(migrateNode(calendarBlock, node).settings.view).toBe('month');
    expect(() => calendarBlock.migrate({ unexpected: true }, 1)).toThrow();
  });
});

describe('calendar data()', () => {
  const settings = parse({
    sources: [
      {
        typeId: ITEM,
        startFieldId: DUE,
        endFieldId: DUE_END,
        filter: { v: 1, root: cmp('eq', STATUS, 'x') },
      },
      { typeId: MEETING, startFieldId: AT, endFieldId: AT_END },
    ],
  });
  const types = [itemType(), meetingType()];

  it('declares nothing without the record types: a range value could not be typed', () => {
    expect(calendarBlock.data?.(settings, scope)).toEqual([]);
  });

  it('declares nothing to the prefetch of a page: the screen reads other days than the print', () => {
    expect(calendarBlock.data?.(settings, scope, types, undefined, { timeZone: 'UTC' })).toEqual(
      [],
    );
  });

  it('declares a list per source over the month of today, typed by the start field (UTC)', () => {
    expect(calendarBlock.data?.(settings, { ...scope, today: '2030-03-31' }, types)).toEqual([
      {
        source: 'records',
        kind: 'list',
        typeId: ITEM,
        filter: {
          v: 1,
          root: {
            op: 'and',
            args: [
              cmp('eq', STATUS, 'x'),
              cmp('lt', DUE, '2030-04-01'),
              {
                op: 'or',
                args: [cmp('gte', DUE, '2030-03-01'), cmp('gte', DUE_END, '2030-03-01')],
              },
            ],
          },
        },
        sort: [{ field: DUE, dir: 'asc' }],
        limit: 200,
      },
      {
        source: 'records',
        kind: 'list',
        typeId: MEETING,
        filter: {
          v: 1,
          root: {
            op: 'and',
            args: [
              cmp('lt', AT, '2030-04-01T00:00:00.000Z'),
              {
                op: 'or',
                args: [
                  cmp('gte', AT, '2030-03-01T00:00:00.000Z'),
                  cmp('gte', AT_END, '2030-03-01T00:00:00.000Z'),
                ],
              },
            ],
          },
        },
        sort: [{ field: AT, dir: 'asc' }],
        limit: 200,
      },
    ]);
  });

  it('takes the month of the UTC date of now without today, and binds page variables', () => {
    const s = parse({
      sources: [
        {
          typeId: ITEM,
          startFieldId: DUE,
          filter: { v: 1, root: { op: 'eq', left: { field: STATUS }, right: { var: 'page.s' } } },
        },
      ],
    });
    const needs = calendarBlock.data?.(s, { ...scope, page: { s: 'open' } }, types);
    expect(needs).toEqual([
      {
        source: 'records',
        kind: 'list',
        typeId: ITEM,
        filter: {
          v: 1,
          root: {
            op: 'and',
            args: [
              cmp('eq', STATUS, 'open'),
              cmp('lt', DUE, '2030-03-01'),
              cmp('gte', DUE, '2030-02-01'),
            ],
          },
        },
        sort: [{ field: DUE, dir: 'asc' }],
        limit: 200,
      },
    ]);
  });

  it('leaves out a source whose type or start field the user does not see', () => {
    const needs = calendarBlock.data?.(settings, scope, [itemType([DUE]), meetingType()]);
    expect(needs?.map((n) => n.source === 'records' && n.typeId)).toEqual([MEETING]);
    expect(
      calendarBlock
        .data?.(settings, scope, [itemType()])
        ?.map((n) => n.source === 'records' && n.typeId),
    ).toEqual([ITEM]);
    expect(calendarBlock.data?.(settings, scope, [])).toEqual([]);
  });
});

describe('visible sources', () => {
  it('counts an end field that is hidden or of another type as no end', () => {
    const s = parse({
      sources: [
        { typeId: ITEM, startFieldId: DUE, endFieldId: DUE_END, colorFieldId: STATUS },
        { typeId: MEETING, startFieldId: AT, endFieldId: DUE, titleFieldId: SUBJECT },
        { typeId: ITEM, startFieldId: TITLE },
      ],
    });
    const [item, meeting, ...rest] = visibleSources(s, [itemType([DUE_END]), meetingType()]);
    expect(rest).toEqual([]);
    expect(item?.kind).toBe('date');
    expect(item?.end).toBeUndefined();
    expect(item?.color?.id).toBe(STATUS);
    expect(item?.title?.id).toBe(TITLE);
    expect(meeting?.kind).toBe('dateTime');
    expect(meeting?.end).toBeUndefined();
    expect(meeting?.title?.id).toBe(SUBJECT);
    if (!item) throw new Error('no item source');
    expect(rangeFilter(item, { start: '2030-01-01', end: '2030-02-01' })).toEqual({
      v: 1,
      root: { op: 'and', args: [cmp('lt', DUE, '2030-02-01'), cmp('gte', DUE, '2030-01-01')] },
    });
  });

  it.each(['user', 'reference', 'orgUnit', 'legalEntity'] as const)(
    'calls no entry by a %s field, whose value is an id',
    (type) => {
      const base = itemType();
      const first = base.fields[0];
      if (!first) throw new Error('no field');
      const HELD = '0190a2c4-0000-7000-8000-000000000a77';
      const withId = {
        ...base,
        fields: [...base.fields, { ...first, id: HELD, key: 'held', type }],
      };
      const s = parse({ sources: [{ typeId: ITEM, startFieldId: DUE, titleFieldId: HELD }] });
      expect(visibleSources(s, [withId])[0]?.title?.id).toBe(TITLE);
      expect(visibleSources(s, [{ ...withId, labelFieldId: HELD }])[0]?.title).toBeUndefined();
    },
  );

  it('takes no colour from a field that is not a single choice', () => {
    const s = parse({ sources: [{ typeId: ITEM, startFieldId: DUE, colorFieldId: TITLE }] });
    expect(visibleSources(s, [itemType()])[0]?.color).toBeUndefined();
  });
});
