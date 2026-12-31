// @vitest-environment node
// Finding by marker (Q41.913) beyond the fixtures: what counts as the marker, where it is looked
// for, and a match that stands on a later page.
import { describe, expect, it } from 'vitest';
import { findByMarker } from '../src/find.ts';
import type { WireContext, WireResponse } from '../src/wire.ts';
import { expectRefusal } from './refusal.ts';
import { bytesOf } from './support.ts';

const ctx: WireContext = {
  accountId: '7000000000000000001',
  managerId: null,
  currency: 'USD',
  currencyDigits: 2,
  timeZone: 'America/New_York',
  identityId: null,
  now: '2026-12-22T00:00:00Z',
};
const PARENT = '7300000000000000001';
const MARKER = 'mk1234567890';

type Kind = 'campaign' | 'ad_group' | 'ad';
const KINDS: Kind[] = ['campaign', 'ad_group', 'ad'];
const parentOf = (kind: Kind) => (kind === 'campaign' ? null : PARENT);

const answer = (list: unknown[], pages = 1): WireResponse => ({
  status: 200,
  headers: {},
  body: bytesOf(JSON.stringify({ code: 0, data: { list, page_info: { total_page: pages } } })),
});
function row(kind: Kind, id: string, name: string, more: object = {}): object {
  const key = { campaign: 'campaign', ad_group: 'adgroup', ad: 'ad' }[kind];
  return {
    [kind === 'ad' ? 'smart_plus_ad_id' : `${key}_id`]: id,
    [`${key}_name`]: name,
    operation_status: 'ENABLE',
    ...more,
  };
}
function find(
  kind: Kind,
  rows: object[],
  marker = MARKER,
  cursor: string | null = null,
  pages = 1,
) {
  const input = { kind, parentId: parentOf(kind), marker, cursor };
  const read = findByMarker.parse(ctx, input, answer(rows, pages));
  if (!read.ok) throw new Error(read.error.message);
  return { ids: read.value.items.map(({ id }) => id), next: read.value.nextCursor };
}

describe('the marker', () => {
  it.each(KINDS)('finds every %s that has it, and none that only resembles', (kind) => {
    const names = [
      `Winter [${MARKER}]`,
      'Winter [mk1234567891]',
      `Another [${MARKER}]`,
      `Winter [${MARKER.toUpperCase()}]`,
      `Winter [${MARKER.slice(0, -1)}]`,
      `Winter [${MARKER}0]`,
      `Winter [x${MARKER}]`,
      'Winter',
      '',
    ];
    const rows = names.map((name, i) => row(kind, String(i + 1), name));
    expect(find(kind, rows).ids).toEqual(['1', '3']);
    expect(find(kind, rows.slice(3)).ids).toEqual([]);
  });

  it('is found after a longer text that begins with it, and alone', () => {
    const rows = [row('campaign', '1', `${MARKER}0 [${MARKER}]`), row('campaign', '2', MARKER)];
    expect(find('campaign', rows).ids).toEqual(['1', '2']);
  });

  it('is text, not a pattern', () => {
    const rows = [row('campaign', '1', 'A [axb]'), row('campaign', '2', 'A [a.b]')];
    expect(find('campaign', rows, 'a.b').ids).toEqual(['2']);
  });

  it('is looked for in every landing address of an ad', () => {
    const at = (...urls: string[]) => ({
      landing_page_url_list: urls.map((landing_page_url) => ({ landing_page_url })),
    });
    const url = 'https://example.com/a';
    const rows = [
      row('ad', '1', 'A', at(`${url}?utm_content=${MARKER}`)),
      row('ad', '2', 'B', at(url, `${url}?utm_content=${MARKER}&x=1`)),
      row('ad', '3', 'C', at(`${url}?utm_content=${MARKER}1`)),
      row('ad', '4', 'D', at(url)),
      row('ad', '5', 'E'),
    ];
    expect(find('ad', rows).ids).toEqual(['1', '2']);
  });

  it('is found in an address behind an escaped character, and not inside a longer one', () => {
    const at = (query: string) => ({
      landing_page_url_list: [{ landing_page_url: `https://example.com/a?${query}` }],
    });
    const rows = [
      row('ad', '1', 'A', at(`utm_content=%5B${MARKER}%5D`)),
      row('ad', '2', 'B', at(`to=https%3a%2f%2fexample.com%3futm_content%3d${MARKER}%26x=1`)),
      row('ad', '3', 'C', at(`utm_content=%5B0${MARKER}%5D`)),
      row('ad', '4', 'D', at(`utm_content=%5B${MARKER}0%5D`)),
      row('ad', '5', 'E', at(`utm_content=5B${MARKER}`)),
    ];
    expect(find('ad', rows).ids).toEqual(['1', '2']);
  });

  it('is looked for in nothing else', () => {
    const more = { campaign_name: `Winter [${MARKER}]`, app_id: MARKER };
    expect(find('ad_group', [row('ad_group', '1', 'Everyone', more)]).ids).toEqual([]);
  });

  it('that is empty is refused, and reads no answer', () => {
    for (const marker of ['', ' ', undefined as unknown as string]) {
      const input = { kind: 'campaign' as const, parentId: null, marker, cursor: null };
      expectRefusal(() => findByMarker.build(ctx, input), 'marker_missing', 'marker');
      expect(findByMarker.parse(ctx, input, answer([row('campaign', '1', 'A')])).ok).toBe(false);
    }
  });
});

describe('the search', () => {
  it.each(KINDS)('goes on after an empty page and finds the %s on the last', (kind) => {
    const others = [row(kind, '1', 'Another')];
    expect(find(kind, others, MARKER, null, 3)).toEqual({ ids: [], next: 'found:2' });
    expect(find(kind, [], MARKER, 'found:2', 3)).toEqual({ ids: [], next: 'found:3' });
    const last = [row(kind, '2', `A [${MARKER}]`)];
    expect(find(kind, last, MARKER, 'found:3', 3)).toEqual({ ids: ['2'], next: null });
  });

  it('needs the parent of an ad group and of an ad, and a campaign has none', () => {
    const input = { marker: MARKER, cursor: null };
    for (const kind of ['ad_group', 'ad'] as const) {
      const build = () => findByMarker.build(ctx, { ...input, kind, parentId: null });
      expectRefusal(build, 'not_supported', 'parentId');
    }
    const campaign = { ...input, kind: 'campaign' as const, parentId: PARENT };
    expectRefusal(() => findByMarker.build(ctx, campaign), 'not_supported', 'parentId');
  });

  it('refuses a cursor of another list', () => {
    for (const cursor of ['smart:2', 'manual:1', 'found', 'found:0', '']) {
      const input = { kind: 'campaign' as const, parentId: null, marker: MARKER, cursor };
      expectRefusal(() => findByMarker.build(ctx, input), 'cursor', 'cursor');
    }
  });
});
