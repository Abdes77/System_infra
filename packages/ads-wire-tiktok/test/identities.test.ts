// @vitest-environment node
// The identities of an account (Q41.909) beyond the fixtures: the text of an id, which identities
// are left out, and the stages walked to the end.
import { describe, expect, it } from 'vitest';
import { type Identity, identityText, listIdentities, readIdentity } from '../src/identities.ts';
import type { WireContext, WireResponse } from '../src/wire.ts';
import { expectRefusal } from './refusal.ts';
import { bytesOf } from './support.ts';

const BC = '7100000000000000001';
const ctx: WireContext = {
  accountId: '7000000000000000001',
  managerId: BC,
  currency: 'USD',
  currencyDigits: 2,
  timeZone: 'America/New_York',
  identityId: null,
  now: '2026-12-22T00:00:00Z',
};
const unmanaged = { ...ctx, managerId: null };

const answer = (rows: unknown[], pages = 1): WireResponse => ({
  status: 200,
  headers: {},
  body: bytesOf(
    JSON.stringify({ code: 0, data: { identity_list: rows, page_info: { total_page: pages } } }),
  ),
});
const row = (identity_type: string, identity_id: unknown, more: object = {}) => ({
  identity_type,
  identity_id,
  display_name: 'Made up',
  available_status: 'AVAILABLE',
  can_push_video: true,
  is_gpppa: false,
  ...(identity_type === 'BC_AUTH_TT' ? { identity_authorized_bc_id: BC } : {}),
  ...more,
});
function idsOf(cursor: string | null, rows: unknown[]): string[] | string | null {
  const read = listIdentities.parse(ctx, { cursor }, answer(rows));
  return read.ok ? read.value.items.map(({ id }) => id) : read.error.field;
}

describe('the text of an identity id', () => {
  it.each<[string, Identity]>([
    ['TT_USER:7300000000000000001', { type: 'TT_USER', id: '7300000000000000001' }],
    ['TT_USER:0a1b-2c_3d==', { type: 'TT_USER', id: '0a1b-2c_3d==' }],
    ['CUSTOMIZED_USER:73', { type: 'CUSTOMIZED_USER', id: '73' }],
    [`BC_AUTH_TT:0a1b-2c:${BC}`, { type: 'BC_AUTH_TT', id: '0a1b-2c', bcId: BC }],
  ])('%s goes both ways', (text, identity) => {
    expect(identityText(identity)).toBe(text);
    expect(readIdentity(text)).toEqual(identity);
  });

  it.each([
    '',
    '7300000000000000001',
    'TT_USER:',
    'TT_USER:73:',
    'TT_USER:73:74',
    'tt_user:73',
    ' TT_USER:73',
    'TT_USER:7 3',
    'AUTH_CODE:73',
    'constructor:73',
    'BC_AUTH_TT:73',
    'BC_AUTH_TT:73:',
    'BC_AUTH_TT:73:x',
    'BC_AUTH_TT::74',
    'BC_AUTH_TT:73:74:',
    'BC_AUTH_TT:73:74:75',
  ])('refuses "%s"', (text) => {
    expectRefusal(() => readIdentity(text), 'identity_shape', 'identityId');
  });

  it('refuses parts it could not read again, and what is no text', () => {
    const wrong: Identity[] = [
      { type: 'TT_USER', id: '' },
      { type: 'TT_USER', id: 'a:b' },
      { type: 'BC_AUTH_TT', id: '73', bcId: '' },
    ];
    for (const identity of wrong) {
      expectRefusal(() => identityText(identity), 'identity_shape', 'identityId');
    }
    expectRefusal(() => readIdentity(null as never), 'identity_shape', 'identityId');
  });
});

describe('an identity', () => {
  it('is left out when no ad can be made with it', () => {
    for (const [cursor, type, end] of [
      ['user:1', 'TT_USER', ''],
      ['center:1', 'BC_AUTH_TT', `:${BC}`],
    ] as const) {
      const statuses = [
        'NO_VALID_BIND_ACCOUNT',
        'SCOPE_UNAVAILABLE',
        'IS_PRIVATE_ACCOUNT',
        'NOT_BUSINESS_ACCOUNT',
        'MADE_UP',
      ];
      const rows = [
        row(type, '1'),
        ...statuses.map((available_status) => row(type, '2', { available_status })),
        row(type, '3', { can_push_video: false }),
        row(type, '4', { is_gpppa: true }),
        row(type, '5', { available_status: undefined }),
        row('AUTH_CODE', '6'),
      ];
      expect(idsOf(cursor, rows)).toEqual([`${type}:1${end}`, `${type}:5${end}`]);
    }
  });

  it('of the custom kind is not judged by the fields of the linked ones', () => {
    const rows = [
      row('CUSTOMIZED_USER', '1', { can_push_video: false, available_status: null }),
      row('CUSTOMIZED_USER', '2', { is_gpppa: true }),
    ];
    expect(idsOf('custom:1', rows)).toEqual(['CUSTOMIZED_USER:1']);
  });

  it('keeps the Business Center of its own row, and is an error without one', () => {
    const other = { identity_authorized_bc_id: '7100000000000000002' };
    const ids = idsOf('center:1', [row('BC_AUTH_TT', '1', other)]);
    expect(ids).toEqual(['BC_AUTH_TT:1:7100000000000000002']);
    const none = { identity_authorized_bc_id: null };
    expect(idsOf('center:1', [row('BC_AUTH_TT', '1', none)])).toBe('identity_authorized_bc_id');
  });

  it('is an error without its type, id or name', () => {
    expect(idsOf(null, [{ ...row('TT_USER', '1'), identity_type: null }])).toBe('identity_type');
    expect(idsOf(null, [row('TT_USER', null)])).toBe('identity_id');
    expect(idsOf(null, [row('TT_USER', 'a:b')])).toBe('identity_id');
    expect(idsOf(null, [row('TT_USER', '1', { display_name: null })])).toBe('display_name');
  });
});

describe('the stages', () => {
  const walk = (context: WireContext, pages: Record<string, number>) => {
    const asked: string[] = [];
    let cursor: string | null = null;
    do {
      const { url } = listIdentities.build(context, { cursor });
      const query = new URL(url).searchParams;
      const type = query.get('identity_type') as string;
      const bcId = query.get('identity_authorized_bc_id');
      expect(bcId).toBe(type === 'BC_AUTH_TT' ? BC : null);
      asked.push(`${type} ${query.get('page')}`);
      const read = listIdentities.parse(context, { cursor }, answer([], pages[type] ?? 0));
      if (!read.ok) throw new Error(read.error.message);
      expect(read.value.nextCursor).not.toBe(cursor);
      cursor = read.value.nextCursor;
    } while (cursor !== null && asked.length < 20);
    return asked;
  };

  it('follow each other, each to its last page', () => {
    expect(walk(ctx, { TT_USER: 2, CUSTOMIZED_USER: 3 })).toEqual([
      'TT_USER 1',
      'TT_USER 2',
      'BC_AUTH_TT 1',
      'CUSTOMIZED_USER 1',
      'CUSTOMIZED_USER 2',
      'CUSTOMIZED_USER 3',
    ]);
    expect(walk(unmanaged, {})).toEqual(['TT_USER 1', 'CUSTOMIZED_USER 1']);
  });

  it('refuse a cursor of another list, and the Business Center stage without one', () => {
    for (const cursor of ['managed:1', 'user:0', 'user', 'user:1:1']) {
      expectRefusal(() => listIdentities.build(ctx, { cursor }), 'cursor', 'cursor');
    }
    const build = () => listIdentities.build(unmanaged, { cursor: 'center:1' });
    expectRefusal(build, 'cursor', 'cursor');
  });
});
