import { describe, expect, it } from 'vitest';
import { listLeadForms } from '../src/lead-forms.ts';
import type { WireContext, WireResponse } from '../src/wire.ts';
import { expectRefusal } from './refusal.ts';
import { bytesOf } from './support.ts';

const ctx: WireContext = {
  accountId: '7000000000000000001',
  managerId: '7100000000000000001',
  currency: 'USD',
  currencyDigits: 2,
  timeZone: 'America/New_York',
  identityId: null,
  now: '2026-12-22T00:00:00Z',
};
const answer = (list: unknown, pages: unknown = 1): WireResponse => ({
  status: 200,
  headers: {},
  body: bytesOf(JSON.stringify({ code: 0, data: { list, page_info: { total_page: pages } } })),
});
const row = (page_id: unknown, more: object = {}) => ({
  page_id,
  title: 'Free quote',
  status: 'PUBLISHED',
  ...more,
});
const parse = (response: WireResponse, cursor: string | null = null) =>
  listLeadForms.parse(ctx, { cursor }, response);

describe('listLeadForms', () => {
  it('brings 250 forms over three pages, each once', () => {
    const all = Array.from({ length: 250 }, (_, i) =>
      String(7_400_000_000_000_000_000n + BigInt(i)),
    );
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let requests = 1; requests <= 3; requests++) {
      const query = new URL(listLeadForms.build(ctx, { cursor }).url).searchParams;
      expect(query.get('page_size')).toBe('100');
      const start = (Number(query.get('page')) - 1) * 100;
      const read = parse(
        answer(
          all.slice(start, start + 100).map((id) => row(id)),
          3,
        ),
        cursor,
      );
      if (!read.ok) throw new Error(read.error.message);
      seen.push(...read.value.items.map(({ id }) => id));
      cursor = read.value.nextCursor;
      expect(cursor === null).toBe(requests === 3);
    }
    expect(seen).toEqual(all);
  });

  it('calls only a published form active', () => {
    for (const [status, active] of [
      ['PUBLISHED', true],
      ['EDITED', false],
      ['SOMETHING_NEW', false],
    ]) {
      const read = parse(answer([row('74', { status })]));
      expect(read.ok && read.value.items).toEqual([{ id: '74', name: 'Free quote', active }]);
    }
  });

  it('keeps every digit of an id that TikTok writes as a number', () => {
    const body = JSON.stringify({
      code: 0,
      data: { list: [row('X')], page_info: { total_page: 1 } },
    });
    const response = { ...answer([]), body: bytesOf(body.replace('"X"', '7400000000000000123')) };
    const read = parse(response);
    expect(read.ok && read.value.items[0]?.id).toBe('7400000000000000123');
  });

  it('reads an account without forms as an empty list', () => {
    for (const pages of [0, 1]) {
      expect(parse(answer([], pages))).toEqual({
        ok: true,
        value: { items: [], nextCursor: null },
      });
    }
  });

  it.each<[string, WireResponse, string]>([
    ['no list', answer(null), 'list'],
    ['no page_info', answer([], null), 'page_info'],
    ['more rows than asked for', answer(Array(101).fill(row('74'))), 'list'],
    ['a form without an id', answer([row(undefined)]), 'page_id'],
    ['a form without a title', answer([row('74', { title: null })]), 'title'],
    ['a form without a status', answer([row('74', { status: undefined })]), 'status'],
  ])('is an error for %s', (_name, response, field) => {
    const read = parse(response);
    expect(!read.ok && [read.error.class, read.error.field]).toEqual(['unknown', field]);
  });

  it('refuses a cursor of another list and an account id that is none', () => {
    for (const cursor of ['', 'page:2', 'forms:0', 'forms:01', 'forms:2:3', 'forms']) {
      expectRefusal(() => listLeadForms.build(ctx, { cursor }), 'cursor', 'cursor');
    }
    const other = { ...ctx, accountId: 'x' };
    expectRefusal(() => listLeadForms.build(other, { cursor: null }), 'id_invalid', 'accountId');
  });
});
