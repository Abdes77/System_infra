// The PDF of a page whose record may not be exported (TUI02S08b): no button where the answer is no
// for every record, and a sentence where only the print can tell.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import type { ResolvedRecordType } from '@erp/config';
import { toast } from '@erp/ui';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  TITLE as CAL_TITLE,
  itemType as calendarItemType,
  DUE,
  ITEM,
} from '../../blocks/test/calendar/helpers.tsx';
import { itemType, QTY, row, TITLE, TYPE } from '../../blocks/test/list/helpers.tsx';
import { PageView, type RuntimeApi } from '../src/index.ts';
import { fakeApi, meOf } from './data/helpers.tsx';
import { config, type MountedApp, mountApp, nav, node, page, settle } from './render/helpers.tsx';

let made: () => Promise<Blob>;
vi.mock('../src/print/pdf.tsx', () => ({ renderPdf: () => made() }));

const REFUSED = 'You may not make a PDF of this record.';
const FAILED = 'The PDF could not be made.';
const registry = createRegistry();
registerStandardBlocks(registry);

let app: MountedApp | undefined;
let error: ReturnType<typeof vi.spyOn>;
let warned: ReturnType<typeof vi.spyOn>;
let saved: string[];
beforeEach(() => {
  saved = [];
  made = async () => new Blob(['%PDF-'], { type: 'application/pdf' });
  error = vi.spyOn(toast, 'error').mockImplementation(() => 1);
  warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
  vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push(this.download);
  });
});
afterEach(async () => {
  await app?.unmount();
  app = undefined;
  vi.restoreAllMocks();
});

const more = (op: string, value: number) => ({
  v: 1,
  root: { op, left: { field: QTY }, right: { value } },
});
const answering = <T extends ResolvedRecordType>(type: T, answer: unknown): T =>
  answer === undefined ? type : { ...type, access: { ...type.access, export: answer } };

const detail = (visibleWhen?: object) =>
  node(
    'detail',
    {
      typeId: TYPE,
      recordId: { value: row(7).id },
      sections: [{ title: { en: 'Main' }, fields: [TITLE, QTY] }],
      showPdf: true,
    },
    visibleWhen ? { visibleWhen: visibleWhen as never } : {},
  );
const calendar = (typeIds: string[]) =>
  node('calendar', {
    label: { en: 'Plan' },
    sources: typeIds.map((typeId) => ({
      typeId,
      startFieldId: DUE,
      titleFieldId: CAL_TITLE,
    })),
  });

async function open(
  root: ReturnType<typeof node>,
  recordTypes: ResolvedRecordType[],
  features = ['core', 'records.pdf', 'calendar.view'],
) {
  const fake = fakeApi();
  const api = {
    ...fake.api,
    me: { get: async () => ({ ...meOf({ user: 'u1' }), features }) },
    records: {
      ...fake.api.records,
      get: async () => row(7),
      list: async () => ({ rows: [], nextCursor: null }),
      labels: async () => ({}),
    },
  } as unknown as RuntimeApi;
  app = await mountApp(
    { ...config([page('home', 'Home', root)], [nav('i', 'Home', 'home')]), recordTypes },
    '/p/home',
    {
      api,
      registry,
      children: <PageView />,
    },
  );
  await vi.waitFor(async () => {
    await settle();
    expect(app?.host.querySelector('[data-slot$="-block"]')).not.toBeNull();
    expect(app?.host.querySelector('[data-slot="detail-loading"]')).toBeNull();
  });
}
const pdf = (block = 'detail') => document.querySelector<HTMLElement>(`[data-slot="${block}-pdf"]`);
const press = async () => {
  await act(async () => pdf()?.click());
  await vi.waitFor(async () => {
    await settle();
    expect(saved.length + error.mock.calls.length).toBeGreaterThan(0);
  });
};

describe('the PDF button of a record', () => {
  it.each([
    ['is absent', undefined, true],
    ['allows it', { allow: true }, true],
    ['has a condition', { allow: true, when: more('gt', 5) }, true],
    ['is opaque', { allow: true, opaque: true }, true],
    ['refuses it', { allow: false }, false],
  ])('where the answer for exporting %s: %o', async (_name, answer, offered) => {
    await open(detail(), [answering(itemType(), answer)]);
    expect(document.body.textContent).toContain('Item 7');
    expect(pdf() !== null).toBe(offered);
  });

  it('is absent without the feature, as before', async () => {
    await open(detail(), [itemType()], ['core']);
    expect(document.body.textContent).toContain('Item 7');
    expect(pdf()).toBeNull();
  });
});

describe('the PDF button of a calendar', () => {
  const OTHER = '0190a2c4-0000-7000-8000-0000000000f2';
  const item = (answer: unknown) => answering(calendarItemType(), answer);
  const other = (answer: unknown) => ({ ...item(answer), id: OTHER });

  it('goes only when nothing the page reads may be exported', async () => {
    await open(calendar([ITEM, OTHER]), [item({ allow: false }), other(undefined)]);
    expect(pdf('calendar')).not.toBeNull();
    await app?.unmount();
    await open(calendar([ITEM, OTHER]), [item({ allow: false }), other({ allow: false })]);
    expect(app?.host.querySelector('[data-slot="calendar-block"]')).not.toBeNull();
    expect(pdf('calendar')).toBeNull();
  });

  it('goes with the record of the page, and not with one that is not shown', async () => {
    const both = (visibleWhen?: object) => ({
      ...node('text', { text: { en: 'Above' } }),
      children: [detail(visibleWhen), calendar([ITEM])],
    });
    const types = [answering(itemType(), { allow: false }), item(undefined)];
    await open(both(), types);
    expect(pdf('calendar')).toBeNull();
    await app?.unmount();
    const never = { v: 1, root: { op: 'eq', left: { value: 1 }, right: { value: 2 } } };
    await open(both(never), types);
    expect(pdf('calendar')).not.toBeNull();
  });

  it('goes with a record in a tab, but not in one that the plan leaves out', async () => {
    const tabs = (feature: string) => ({
      ...node('tabs', {
        variable: 'tab',
        tabs: [
          { id: 'plan', label: { en: 'Plan' } },
          { id: 'record', label: { en: 'Record' }, feature },
        ],
      }),
      slots: { plan: [calendar([ITEM])], record: [detail()] },
    });
    const types = [answering(itemType(), { allow: false }), item(undefined)];
    await open(tabs('core'), types);
    expect(pdf('calendar')).toBeNull();
    await app?.unmount();
    await open(tabs('crm.extra'), types);
    expect(pdf('calendar')).not.toBeNull();
  });
});

describe('pressing it', () => {
  it.each([
    ['no answer of its own', undefined],
    ['a condition the record meets', { allow: true, when: more('gt', 5) }],
  ])('saves the file with %s', async (_name, answer) => {
    await open(detail(), [answering(itemType(), answer)]);
    await press();
    expect(saved).toEqual(['Home.pdf']);
    expect(error).not.toHaveBeenCalled();
  });

  it.each([
    ['a condition the record does not meet', { allow: true, when: more('lt', 5) }],
    ['an answer the browser cannot decide', { allow: true, opaque: true }],
  ])('says that this record may not be printed with %s', async (_name, answer) => {
    await open(detail(), [answering(itemType(), answer)]);
    await press();
    expect(saved).toEqual([]);
    expect(error.mock.calls).toEqual([[REFUSED]]);
  });

  it('says of any other failure that the PDF could not be made', async () => {
    made = async () => Promise.reject(new Error('no font'));
    await open(detail(), [itemType()]);
    await press();
    expect(saved).toEqual([]);
    expect(error.mock.calls).toEqual([[FAILED]]);
    expect(warned).toHaveBeenCalledWith('the PDF could not be made', expect.any(Error));
  });
});
