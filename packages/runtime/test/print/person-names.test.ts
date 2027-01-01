// @vitest-environment node
// The people a page's PDF names: by the members lookup the screen uses, and never by the id.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import type { BlockNode, ResolvedPage, ResolvedRecordType } from '@erp/config';
import type { RecordRow } from '@erp/records/model';
import { describe, expect, it, vi } from 'vitest';
import { printValue } from '../../../blocks/src/fields/printValue.ts';
import { itemType, row, TITLE, TYPE } from '../../../blocks/test/list/helpers.tsx';
import { loadPrintContext, type PrintEnv } from '../../src/print/printPage.ts';

const registry = createRegistry();
registerStandardBlocks(registry);

const FIELD = '0190a2c4-0000-7000-8000-000000000019';
const ANNA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const NAMELESS = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const GONE = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const userField = { id: FIELD, key: 'x_lead', type: 'user' as const };

const type = (): ResolvedRecordType => {
  const base = itemType();
  const first = base.fields[0] as ResolvedRecordType['fields'][number];
  return {
    ...base,
    fields: [...base.fields, { ...first, ...userField, name: { en: 'Lead' }, order: 90 }],
  };
};

const detail: BlockNode = {
  id: '0190a2c4-0000-7000-8000-0000000000e2',
  type: 'detail',
  v: 1,
  settings: {
    typeId: TYPE,
    recordId: { value: row(7).id },
    sections: [{ title: { en: 'Main' }, fields: [TITLE, FIELD, 'createdBy'] }],
  },
};

const WORDS: Record<string, string> = {
  'field.empty': '—',
  'user.unknown': 'Former member',
  'user.unnamed': 'A member without a name',
  'user.unavailable': 'Name not available',
};

const names = () =>
  vi.fn(async (_input: { ids?: string[] }) => ({
    people: [
      { id: ANNA, name: 'Anna' },
      { id: NAMELESS, name: '' },
    ],
  }));

function env(lead: string, people?: { list: unknown }): PrintEnv {
  const record: RecordRow = {
    ...row(7),
    ownerId: null,
    createdBy: ANNA,
    updatedBy: null,
    values: { ...row(7).values, [FIELD]: lead },
  };
  return {
    page: { root: detail } as unknown as ResolvedPage,
    title: 'Plan',
    registry,
    api: {
      records: {
        list: vi.fn(async () => ({ rows: [] })),
        get: vi.fn(async () => record),
        labels: vi.fn(async () => ({})),
      },
      ...(people ? { people } : {}),
    } as unknown as PrintEnv['api'],
    features: ['core'],
    scope: {
      user: { id: null },
      now: '2030-02-10T12:00:00.000Z',
      today: '2030-02-10',
      page: {},
      vars: {},
    },
    recordTypes: [type()],
    lang: 'en',
    t: (key) => WORDS[key] ?? key,
  };
}

describe('loadPrintContext: names of people', () => {
  it('asks the lookup once for the people of a record, and prints no id', async () => {
    const list = names();
    const ctx = await loadPrintContext(env(NAMELESS, { list }));
    expect(list.mock.calls).toEqual([[{ ids: [NAMELESS, ANNA] }]]);
    expect(printValue(userField, ANNA, ctx)).toBe('Anna');
    expect(printValue(userField, NAMELESS, ctx)).toBe('A member without a name');
    expect(printValue(userField, null, ctx)).toBe('—');

    const block = registry.get('detail');
    const node = JSON.stringify(
      block?.print?.(
        { id: detail.id, settings: block.settings.parse(detail.settings), slots: {} } as never,
        ctx,
      ),
    );
    expect(node).toContain('A member without a name');
    expect(node).toContain('Anna');
    expect(node).not.toContain(NAMELESS);
    expect(node).not.toContain(ANNA);
  });

  it('calls one the lookup leaves out a former member, and nobody it was not asked for', async () => {
    const ctx = await loadPrintContext(env(GONE, { list: names() }));
    expect(printValue(userField, GONE, ctx)).toBe('Former member');
    expect(printValue(userField, NAMELESS, ctx)).toBe('Name not available');
  });

  it('says that a name could not be loaded when the lookup fails, and goes on', async () => {
    const list = vi.fn(async () => {
      throw new Error('down');
    });
    const ctx = await loadPrintContext(env(NAMELESS, { list }));
    expect(printValue(userField, NAMELESS, ctx)).toBe('Name not available');
  });

  it('prints an empty value for who gets no list of the members', async () => {
    const ctx = await loadPrintContext(env(NAMELESS));
    expect(ctx.person).toBeUndefined();
    expect(printValue(userField, NAMELESS, ctx)).toBe('—');
  });
});
