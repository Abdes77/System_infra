// What the live preview of a view is made of, apart from the screen: its small configuration, the
// client that only reads and the words of a refusal.
import type { ResolvedConfig, ViewBody } from '@erp/config';
import { openablePages } from '@erp/runtime';
import { describe, expect, it, vi } from 'vitest';
import type { PreviewApi } from '../../src/index.tsx';
import {
  previewConfig,
  readingApi,
  refusalOf,
  resolvedView,
} from '../../src/views-editor/preview-config.ts';

const field = (id: string, more: object = {}) => ({
  id,
  key: id,
  typeId: 'task',
  type: 'text',
  name: { en: id },
  order: 1,
  readonly: false,
  ...more,
});
const allow = { allow: true };
const typeOf = (id: string, fields: object[]) => ({
  id,
  key: id,
  name: { en: id },
  pluralName: { en: id },
  storage: 'json',
  fields,
  access: { read: allow, create: allow, update: allow, delete: allow },
});
const config = {
  recordTypes: [
    typeOf('task', [field('title'), field('new', { unpublished: true }), field('due')]),
    typeOf('other', [field('elsewhere')]),
  ],
  navigation: [{ id: 'n', key: 'n', label: { en: 'N' }, pageId: 'home', children: [] }],
  pages: [{ id: 'home', key: 'home', title: { en: 'Home' }, params: [], vars: [], root: {} }],
  roles: [],
  heldRoleIds: ['r1'],
  grants: {},
  homePageId: 'home',
  views: [{ id: 'old', key: 'old', name: { en: 'Old' }, typeId: 'task' }],
} as unknown as ResolvedConfig;
const ids = { page: 'p1', node: 'b1', listVersion: 2 };
const view = (more: Partial<ViewBody> = {}) => ({
  id: 'v1',
  key: 'x_v1',
  body: { name: { en: 'Mine' }, typeId: 'task', ...more } as ViewBody,
});
const filter = (left: string, right: object = { value: 'a' }) =>
  ({ v: 1, root: { op: 'eq', left: { field: left }, right } }) as unknown as ViewBody['filter'];

describe('previewConfig', () => {
  it('has one page, which opens, with a list of the view and nothing to make or change', () => {
    const before = structuredClone(config);
    const v = view({ sort: [{ field: 'title', dir: 'asc' }], roles: ['r1'] });
    const out = previewConfig(config, v, ids);
    if ('problem' in out) throw new Error(out.problem);
    expect(out.pages).toHaveLength(1);
    expect(out.pages[0]).toMatchObject({ id: 'p1', title: { en: 'Mine' } });
    expect(out.pages[0]?.root).toEqual({
      id: 'b1',
      type: 'list',
      v: 2,
      settings: { typeId: 'task', viewId: 'v1', columns: [], pageSize: 10, userFilter: false },
    });
    expect([...openablePages(out)]).toEqual(['p1']);
    expect(out.navigation).toEqual([]);
    // The view alone, without its roles: whoever edits it sees it.
    expect(out.views).toEqual([resolvedView(v)]);
    expect(out.views?.[0]).not.toHaveProperty('roles');
    expect(out.recordTypes[0]?.access).toEqual({
      read: allow,
      create: { allow: false },
      update: { allow: false },
      delete: allow,
    });
    expect(out.recordTypes[1]).toEqual(config.recordTypes[1]);
    expect(config).toEqual(before);
  });

  it('says that the record type is not there', () => {
    expect(previewConfig(config, view({ typeId: 'gone' }), ids)).toEqual({ problem: 'type' });
  });

  it.each<[string, Partial<ViewBody>]>([
    ['sort', { sort: [{ field: 'BAD', dir: 'asc' }] }],
    ['columns', { columns: ['title', 'BAD'] }],
    ['filter', { filter: filter('BAD') }],
    ['the other side of a filter', { filter: filter('title', { field: 'BAD' }) }],
    ['groupBy', { groupBy: { field: 'BAD' }, measures: [{ fn: 'count' }] }],
    [
      'thenBy',
      { groupBy: { field: 'title' }, thenBy: { field: 'BAD' }, measures: [{ fn: 'count' }] },
    ],
    ['measures', { measures: [{ fn: 'sum', field: 'BAD' }] }],
  ])('refuses a field that is hidden, of another type or unpublished: %s', (_place, body) => {
    for (const bad of ['hidden', 'elsewhere', 'new']) {
      const named = JSON.parse(JSON.stringify(body).replaceAll('BAD', bad));
      expect(previewConfig(config, view(named), ids), bad).toEqual({ problem: 'field' });
    }
    const good = JSON.parse(JSON.stringify(body).replaceAll('BAD', 'due'));
    expect(previewConfig(config, view(good), ids)).not.toHaveProperty('problem');
  });

  it('takes the system fields', () => {
    const v = view({
      columns: ['id', 'ownerId'],
      sort: [{ field: 'createdAt', dir: 'desc' }],
      groupBy: { field: 'updatedAt', period: 'month' },
      measures: [{ fn: 'count' }],
    });
    expect(previewConfig(config, v, ids)).not.toHaveProperty('problem');
  });
});

describe('readingApi', () => {
  /** As an oRPC client: every name is there and is a function. */
  const proxy = (calls: string[], path: string[] = []): unknown =>
    new Proxy(() => {}, {
      get: (_t, name) =>
        typeof name === 'string' && name !== 'then' ? proxy(calls, [...path, name]) : undefined,
      apply: async () => {
        calls.push(path.join('.'));
        return { features: ['core', 'records.csv', 'ai.chat'] };
      },
    });

  it('sends the reads on and never a write', async () => {
    const calls: string[] = [];
    const api = readingApi(proxy(calls) as PreviewApi);
    type Call = (input?: unknown) => Promise<unknown>;
    const records = api.records as unknown as Record<string, Call>;
    for (const name of ['create', 'update', 'remove', 'importCsv', 'exportCsv', 'uniqueRecheck']) {
      await expect(records[name]?.({}), name).rejects.toThrow('only reads');
    }
    expect(calls).toEqual([]);
    for (const name of ['list', 'get', 'totals', 'labels', 'computed']) await records[name]?.({});
    await api.people?.list({ ids: [] });
    await api.org?.unitsList();
    await api.formulas?.plans();
    await api.money?.context();
    await api.money?.rates?.table();
    expect(calls).toEqual([
      'records.list',
      'records.get',
      'records.totals',
      'records.labels',
      'records.computed',
      'people.list',
      'org.unitsList',
      'formulas.plans',
      'money.context',
      'money.rates.table',
    ]);
  });

  it('has no other procedure, although the client has every name', () => {
    const api = readingApi(proxy([]) as PreviewApi);
    expect(Object.keys(api).sort()).toEqual([
      'formulas',
      'me',
      'money',
      'org',
      'people',
      'records',
    ]);
    for (const name of ['importStart', 'history', 'importCancel']) {
      expect(api.records).not.toHaveProperty(name);
    }
  });

  it('leaves the files of a list out of the features', async () => {
    const me = await readingApi(proxy([]) as PreviewApi).me.get();
    expect(me.features).toEqual(['core', 'ai.chat']);
  });

  it('offers no lookup the client does not have (the staff app)', () => {
    const own = { me: { get: vi.fn() }, records: {}, config: {} } as unknown as PreviewApi;
    expect(Object.keys(readingApi(own)).sort()).toEqual(['me', 'records']);
  });
});

describe('refusalOf', () => {
  const issue = (...codes: string[]) => ({
    code: 'VALIDATION',
    issues: codes.map((code) => ({ path: 'sort', code })),
  });
  it('tells the refusals apart', () => {
    expect(refusalOf(issue('field_not_ready'))).toBe('fieldNotReady');
    expect(refusalOf(issue('unknown_field'))).toBe('unknownField');
    // To try again would not help.
    expect(refusalOf(issue('field_not_ready', 'unknown_field'))).toBe('unknownField');
    expect(refusalOf(issue('too_complex'))).toBe('filter');
    expect(refusalOf({ code: 'VALIDATION' })).toBe('filter');
    expect(refusalOf({ code: 'QUERY_LIMIT' })).toBe('queryLimit');
    expect(refusalOf({ code: 'FORBIDDEN' })).toBe('forbidden');
    for (const code of ['NOT_FOUND', 'UNKNOWN', 'RATE_LIMITED']) {
      expect(refusalOf({ code })).toBe('other');
    }
    expect(refusalOf(null)).toBe('other');
  });
});
