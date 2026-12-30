// The client the page runtime gets (QU23.15): `portal.me` in the form of a member's, the reads and
// writes of `portal.records.*` and `portal.files.*`, the modes of the calculated fields from the
// configuration, and a refusal, without a call, of everything else.
import type { ResolvedConfig, ResolvedField, ResolvedRecordType } from '@erp/config';
import { ORPCError } from '@orpc/client';
import { describe, expect, it, vi } from 'vitest';
import { typePlansSchema } from '../../../packages/api-contract/src/contract/formulas.ts';
import { meSchema } from '../../../packages/api-contract/src/contract/me.ts';
import type { PortalClient } from '../src/api';
import { portalRuntimeApi } from '../src/runtime-api';
import { configOf, meOf } from './support';

const field = (id: string, more: Partial<ResolvedField> = {}): ResolvedField => ({
  id,
  key: id,
  typeId: 'quote',
  type: 'number',
  name: {},
  order: 1,
  readonly: true,
  ...more,
});
const type = (id: string, fields: ResolvedField[]) => ({ id, fields }) as ResolvedRecordType;

function apiWith(answers: Record<string, unknown> = {}, config: ResolvedConfig = configOf()) {
  const asked: [string, unknown][] = [];
  const group = (name: string) =>
    new Proxy(
      {},
      {
        get: (_target, procedure: string) => async (input: unknown) => {
          const path = `${name}${procedure}`;
          asked.push([path, input]);
          if (answers[path] instanceof Error) throw answers[path];
          return answers[path];
        },
      },
    );
  const portal = new Proxy(
    {},
    {
      get: (_target, name: string) =>
        name === 'records' || name === 'files'
          ? group(`${name}.`)
          : (group('') as Record<string, unknown>)[name],
    },
  );
  const api = portalRuntimeApi({ portal } as unknown as PortalClient, () => config);
  return { api, asked };
}

describe('me.get', () => {
  it('is `portal.me` in the form of a member without a role or a right', async () => {
    const me = await apiWith({ me: meOf() }).api.me.get();
    expect(me).toEqual({
      user: { id: 'user-anna', name: 'Anna Alpha', email: 'anna@alpha.test' },
      tenant: { id: 'tenant-acme', name: 'Acme Trading', subdomain: '' },
      roles: [],
      grants: configOf().grants,
      // The files procedures refuse by themselves without the feature, which `portal.me` never names.
      features: ['core', 'portal', 'files.attachments'],
      permissionsVersion: 1,
      configVersion: 1,
      billingAlert: null,
      locked: false,
      support: null,
    });
    expect(Object.values(me.grants)).not.toContain(true);
    expect(meSchema.parse(me)).toEqual(me);
  });

  it('is nobody with a name for a public link', async () => {
    const link = { id: 'link-1', expiresAt: '2030-01-01T00:00:00.000Z' };
    const me = await apiWith({ me: { ...meOf(), portalUser: null, link } }).api.me.get();
    expect(me.user).toEqual({ id: 'link-1', name: '', email: '' });
  });

  it('is asked of whom the page gives it', async () => {
    const shared = vi.fn(async () => meOf({ name: 'Shared' }));
    const client = { portal: { records: {}, files: {} } } as unknown as PortalClient;
    const api = portalRuntimeApi(client, () => configOf(), shared);
    expect((await api.me.get()).user.name).toBe('Shared');
  });
});

describe('records and files', () => {
  it('are asked of the portal with what the runtime asks', async () => {
    const { api, asked } = apiWith({ 'records.get': { id: 'r' } });
    const { records, files } = api;
    const one = { typeId: 't', id: 'r' };
    expect(await records.get(one)).toEqual({ id: 'r' });
    await records.list({ typeId: 't' });
    await records.totals({ typeId: 't', measures: [] });
    await records.labels({ typeId: 't', ids: ['r'] });
    await records.computed({ typeId: 't', ids: ['r'] });
    await records.create({ typeId: 't', values: {} });
    await records.update({ ...one, expectedVersion: 1, values: {} });
    await records.remove({ ...one, expectedVersion: 1 });
    await files?.info({ ...one, fieldId: 'f' });
    await files?.download({ ...one, fieldId: 'f', fileId: 'x' });
    expect(asked.map(([path]) => path)).toEqual([
      'records.get',
      'records.list',
      'records.totals',
      'records.labels',
      'records.computed',
      'records.create',
      'records.update',
      'records.remove',
      'files.info',
      'files.download',
    ]);
    expect(asked[0]?.[1]).toEqual(one);
  });

  it('a type the customer reads nothing of has no names; another failure stays one', async () => {
    const asked = { typeId: 't', ids: ['r'] };
    const hidden = apiWith({ 'records.labels': new ORPCError('NOT_FOUND') });
    expect(await hidden.api.records.labels(asked)).toEqual({});
    const down = apiWith({ 'records.labels': new ORPCError('SERVICE_UNAVAILABLE') });
    await expect(down.api.records.labels(asked)).rejects.toThrow();
    const list = apiWith({ 'records.list': new ORPCError('NOT_FOUND') });
    await expect(list.api.records.list({ typeId: 't' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('what a customer has no part in', () => {
  it.each([
    'exportCsv',
    'importCsv',
    'importStart',
    'importStatus',
    'importCancel',
    'search',
    'history',
    'uniqueStatus',
    'uniqueRecheck',
  ] as const)('records.%s is refused without a call', async (name) => {
    const { api, asked } = apiWith();
    const call = api.records[name] as unknown as (input: unknown) => Promise<unknown>;
    await expect(call({})).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(asked).toEqual([]);
  });

  it('has no group, so the runtime offers nothing of it', () => {
    expect(Object.keys(apiWith().api).sort()).toEqual(['files', 'formulas', 'me', 'records']);
  });
});

describe('formulas.plans', () => {
  it('has the mode of each calculated field, never `save`, and a plan that reads nothing', async () => {
    const computed = (stored?: boolean) => ({
      computed: { formula: '', ...(stored === undefined ? {} : { stored }) },
    });
    const config = configOf({
      recordTypes: [
        type('quote', [
          field('total', computed(true)),
          field('days', computed()),
          field('margin', computed(false)),
          field('number'),
        ]),
        type('ticket', [field('title')]),
      ],
    });
    const plans = await apiWith({}, config).api.formulas?.plans();
    const quote = plans?.types.quote;
    expect(Object.keys(plans?.types ?? {})).toEqual(['quote']);
    expect(typePlansSchema.parse(quote)).toEqual(quote);
    expect(Object.entries(quote?.computed ?? {}).map(([id, { mode }]) => [id, mode])).toEqual([
      ['total', 'job'],
      ['days', 'read'],
      ['margin', 'read'],
    ]);
    expect(quote).toMatchObject({ defaults: {}, showWhen: {}, rules: [] });
    for (const { plan } of Object.values(quote?.computed ?? {}))
      expect(plan).toMatchObject({ deps: [], needs: [], cross: false });
  });
});
