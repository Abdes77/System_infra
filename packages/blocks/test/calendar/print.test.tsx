// The calendar in a printed page: an agenda table of the entries `ctx.list()` gives for the
// month of `scope.today`, in start order, date-times in the zone the print runs in, headings
// from the `records.calendar.print` texts of the real catalog; and the PDF button of the header.
import { readFileSync } from 'node:fs';
import type { BlockNode } from '@erp/config';
import type { RecordRow } from '@erp/records/model';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  BlockRuntimeContext,
  createRegistry,
  type PrintContext,
  type RecordsQuery,
  registerStandardBlocks,
} from '../../src';
import { calendarBlock } from '../../src/blocks/calendar/definition.ts';
import { calendarPrint } from '../../src/blocks/calendar/print.ts';
import { calendarNeeds } from '../../src/blocks/calendar/query.ts';
import { calendarSettings } from '../../src/blocks/calendar/settings.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import {
  AT,
  calendarRuntime,
  DUE,
  DUE_END,
  ITEM,
  itemType,
  MEETING,
  meetingType,
  record,
  SUBJECT,
  setZone,
  TITLE,
  wait,
} from './helpers.tsx';

const catalog = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as {
  records: Record<string, unknown>;
};
/** A text of the `records` catalog as the real `en.json` has it. */
const t = (key: string): string => {
  let at: unknown = catalog.records;
  for (const part of key.split('.')) at = (at as Record<string, unknown> | undefined)?.[part];
  return typeof at === 'string' ? at : key;
};
const print = catalog.records.calendar as { print: Record<string, string> };

const scope = {
  user: { id: null },
  now: '2030-02-10T12:00:00.000Z',
  today: '2030-02-10',
  page: {},
  vars: {},
};
const itemSource = { typeId: ITEM, startFieldId: DUE, endFieldId: DUE_END, titleFieldId: TITLE };
const meetingSource = { typeId: MEETING, startFieldId: AT, titleFieldId: SUBJECT };
const parse = (s: object) => calendarSettings.parse(s);

const task = record(ITEM, { [TITLE]: 'Ship it', [DUE]: '2030-02-12' });
const early = record(ITEM, { [TITLE]: 'Plan it', [DUE]: '2030-02-03' });
// 23:30 UTC on 9 February is 00:30 on 10 February in Berlin: the day changes with the zone.
const late = record(MEETING, { [SUBJECT]: 'Night call', [AT]: '2030-02-09T23:30:00.000Z' });
const noon = record(MEETING, { [SUBJECT]: 'Lunch', [AT]: '2030-02-12T11:00:00.000Z' });

function context(
  rows: Record<string, readonly RecordRow[]> | null,
  extra: Partial<PrintContext> = {},
): PrintContext {
  return {
    lang: 'en',
    scope,
    recordTypes: [itemType(), meetingType()],
    record: () => null,
    label: () => undefined,
    t,
    ...(rows ? { list: (q: RecordsQuery) => rows[q.typeId] ?? [] } : {}),
    ...extra,
  };
}

const tableOf = (node: ReturnType<typeof calendarPrint>) =>
  node.kind === 'stack' ? node.children.find((n) => n.kind === 'table') : undefined;

describe('calendar print', () => {
  it('is a printing block that prints through the registry', () => {
    const registry = createRegistry();
    registerStandardBlocks(registry);
    expect(registry.get('calendar')?.lazyPrint).toBeDefined();
  });

  it('prints a table of the entries list() gives, in start order, with the label first', () => {
    const settings = parse({
      label: { en: 'Plan' },
      sources: [itemSource, meetingSource],
    });
    const node = calendarPrint(
      settings,
      context({ [ITEM]: [task, early], [MEETING]: [noon, late] }),
      'UTC',
    );
    expect(node).toEqual({
      kind: 'stack',
      children: [
        { kind: 'text', text: 'Plan', style: 'heading' },
        {
          kind: 'table',
          columns: ['Date', 'Time', 'Title', 'Record type'],
          rows: [
            ['Feb 3, 2030', 'All day', 'Plan it', 'Item'],
            ['Feb 9, 2030', expect.stringMatching(/^11:30\sPM$/), 'Night call', 'Meeting'],
            ['Feb 12, 2030', 'All day', 'Ship it', 'Item'],
            ['Feb 12, 2030', expect.stringMatching(/^11:00\sAM$/), 'Lunch', 'Meeting'],
          ],
        },
      ],
    });
  });

  it('has headings equal to the records.calendar.print texts of the real catalog', () => {
    const node = calendarPrint(
      parse({ sources: [itemSource] }),
      context({ [ITEM]: [task] }),
      'UTC',
    );
    const table = tableOf(node);
    expect(table?.kind === 'table' && table.columns).toEqual([
      print.print.date,
      print.print.time,
      print.print.title,
      print.print.type,
    ]);
    expect(print.print.allDay).toBe('All day');
  });

  it('shows a date-time row in the named zone, and orders by the day in that zone', () => {
    const settings = parse({ sources: [meetingSource] });
    const rows = { [MEETING]: [noon, late] };
    const berlin = tableOf(calendarPrint(settings, context(rows), 'Europe/Berlin'));
    expect(berlin).toEqual({
      kind: 'table',
      columns: expect.any(Array),
      rows: [
        ['Feb 10, 2030', expect.stringMatching(/^12:30\sAM$/), 'Night call', 'Meeting'],
        ['Feb 12, 2030', expect.stringMatching(/^12:00\sPM$/), 'Lunch', 'Meeting'],
      ],
    });
    const la = tableOf(calendarPrint(settings, context(rows), 'America/Los_Angeles'));
    expect(la).toEqual({
      kind: 'table',
      columns: expect.any(Array),
      rows: [
        ['Feb 9, 2030', expect.stringMatching(/^3:30\sPM$/), 'Night call', 'Meeting'],
        ['Feb 12, 2030', expect.stringMatching(/^3:00\sAM$/), 'Lunch', 'Meeting'],
      ],
    });
  });

  it('prints in the browser zone through the block definition', async () => {
    setZone('Europe/Berlin');
    const node = (await calendarBlock.lazyPrint?.())?.print(
      { id: 'c1', settings: parse({ sources: [meetingSource] }), emit: () => undefined },
      context({ [MEETING]: [late] }),
    );
    vi.restoreAllMocks();
    expect(tableOf(node as never)).toMatchObject({
      rows: [['Feb 10, 2030', expect.stringMatching(/^12:30\sAM$/), 'Night call', 'Meeting']],
    });
  });

  it('asks list() for the query the block declared, over the month of today', () => {
    const settings = parse({ sources: [itemSource, meetingSource] });
    const asked: RecordsQuery[] = [];
    const list = (q: RecordsQuery) => {
      asked.push(q);
      return [];
    };
    const ctx = context({}, { list });
    calendarPrint(settings, ctx, 'UTC');
    const declared = calendarNeeds(settings, scope, ctx.recordTypes).map(
      ({ source: _s, kind: _k, ...query }) => query,
    );
    expect(asked).toEqual(declared);
    expect(asked).toHaveLength(2);
  });

  it('prints only the label without list, and nothing without a label', () => {
    const settings = parse({ label: { en: 'Plan' }, sources: [itemSource] });
    expect(calendarPrint(settings, context(null), 'UTC')).toEqual({
      kind: 'stack',
      children: [{ kind: 'text', text: 'Plan', style: 'heading' }],
    });
    expect(calendarPrint(parse({ sources: [itemSource] }), context(null), 'UTC')).toEqual({
      kind: 'stack',
      children: [],
    });
  });

  it('leaves out a source whose fields the user does not see, and rows without a start', () => {
    const noStart = record(ITEM, { [TITLE]: 'No date' });
    const settings = parse({ sources: [itemSource] });
    const hidden = context({ [ITEM]: [task] }, { recordTypes: [itemType([DUE])] });
    expect(calendarPrint(settings, hidden, 'UTC')).toEqual({ kind: 'stack', children: [] });
    expect(
      tableOf(calendarPrint(settings, context({ [ITEM]: [noStart, task] }), 'UTC')),
    ).toMatchObject({
      rows: [['Feb 12, 2030', 'All day', 'Ship it', 'Item']],
    });
  });

  it("falls back to the type's label field for the title, then to the catalog's dash", () => {
    const labelled = record(ITEM, { [TITLE]: 'By label', [DUE]: '2030-02-01' });
    const none = record(MEETING, { [AT]: '2030-02-02T10:00:00.000Z' });
    const settings = parse({
      sources: [
        { typeId: ITEM, startFieldId: DUE },
        { typeId: MEETING, startFieldId: AT },
      ],
    });
    const table = tableOf(
      calendarPrint(settings, context({ [ITEM]: [labelled], [MEETING]: [none] }), 'UTC'),
    );
    expect(table).toMatchObject({
      rows: [
        ['Feb 1, 2030', 'All day', 'By label', 'Item'],
        ['Feb 2, 2030', expect.any(String), '—', 'Meeting'],
      ],
    });
  });
});

describe('calendar PDF button', () => {
  let view: Mounted;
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

  async function show(printPage?: () => void) {
    const registry = createRegistry();
    registerStandardBlocks(registry);
    const rt = calendarRuntime();
    const base = rt.runtime.useAction;
    const runtime = {
      ...rt.runtime,
      useAction: () => ({ ...base(), ...(printPage ? { printPage } : {}) }),
    };
    const node = {
      id: '0190a2c4-0000-7000-8000-0000000000c3',
      type: 'calendar',
      v: 1,
      settings: { sources: [itemSource] },
    } as BlockNode;
    await view.render(
      <BlockRuntimeContext.Provider value={runtime}>
        <BlockBoundary registry={registry} node={node} emit={() => undefined} />
      </BlockRuntimeContext.Provider>,
    );
    for (let i = 0; i < 100 && !view.host.querySelector('[data-slot="calendar-block"]'); i++) {
      await wait(10);
    }
  }
  const button = () =>
    view.host.querySelector<HTMLButtonElement>('header [data-slot="calendar-pdf"]');

  it('shows only when printPage exists, and calls it', async () => {
    await show();
    expect(button()).toBeNull();
    view.unmount();
    view = mount();
    const printPage = vi.fn();
    await show(printPage);
    expect(button()?.textContent).toBe('Download PDF');
    button()?.click();
    expect(printPage).toHaveBeenCalledTimes(1);
  });
});
