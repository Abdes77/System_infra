// The related records of the timeline without React: which sources a user sees, what each one
// reads, and how its rows become entries of the merged list.
import type { ResolvedRecordType } from '@erp/config';
import type { RecordRow } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import { arrange, type Feed, relatedFeed } from '../../src/blocks/timeline/entries.ts';
import { relatedQuery, visibleRelated } from '../../src/blocks/timeline/related.ts';
import { HIDDEN, RECORD } from './helpers.tsx';
import {
  CALL,
  CALL_DATE,
  CALL_DEAL,
  CALL_PLANNED,
  CALL_TITLE,
  callRow,
  callSource,
  callType,
} from './related.fixtures.ts';

const types = [callType()];
const visible = (related: object[], recordTypes: ResolvedRecordType[] = types) =>
  visibleRelated({ related: related as never }, recordTypes);

describe('visibleRelated', () => {
  it('keeps up to five sources, also two of one type, with their places in the settings', () => {
    const five = [1, 2, 3, 4, 5].map(() => callSource());
    expect(visible(five).map((s) => s.index)).toEqual([0, 1, 2, 3, 4]);
    expect(visible([]).length).toBe(0);
    expect(visibleRelated({}, types)).toEqual([]);
  });

  it.each([
    ['a type the user does not have', { typeId: HIDDEN }],
    ['a hidden reference field', { fieldId: HIDDEN }],
    ['a hidden date field', { dateFieldId: HIDDEN }],
    ['a date field that is no date', { dateFieldId: CALL_TITLE }],
    ['a hidden title field', { titleFieldId: HIDDEN }],
    ['a field that is no reference', { fieldId: CALL_TITLE }],
  ])('leaves out %s', (_, over) => {
    expect(visible([callSource(), callSource(over)]).map((s) => s.index)).toEqual([0]);
  });

  it('leaves out a source whose field holds several references', () => {
    const type = callType();
    const field = type.fields.find((f) => f.id === CALL_DEAL);
    Object.assign(field as object, { type: 'multiReference' });
    expect(visible([callSource()], [type])).toEqual([]);
  });

  it('leaves out a type the user may not read', () => {
    const type = callType();
    type.access.read = { allow: false };
    expect(visible([callSource()], [type])).toEqual([]);
  });

  it('keeps a source without a title, and takes a date field too', () => {
    const [source] = visible([callSource({ dateFieldId: CALL_PLANNED, titleFieldId: undefined })]);
    expect(source?.date.type).toBe('date');
    expect(source?.title).toBeUndefined();
  });
});

describe('relatedQuery', () => {
  it('asks for the dated records that point at the record, newest first, the id as a value', () => {
    expect(relatedQuery(callSource(), RECORD, 25)).toEqual({
      typeId: CALL,
      filter: {
        v: 1,
        root: {
          op: 'and',
          args: [
            { op: 'eq', left: { field: CALL_DEAL }, right: { value: RECORD } },
            { op: 'not', arg: { op: 'empty', arg: { field: CALL_DATE } } },
          ],
        },
      },
      sort: [{ field: CALL_DATE, dir: 'desc' }],
      limit: 25,
    });
  });
});

describe('relatedFeed', () => {
  const [source] = visible([callSource()]);
  const feed = (rows: RecordRow[], hasMore = false) => {
    if (!source) throw new Error('no source');
    return relatedFeed({ rows, hasMore }, source);
  };

  it('takes the date field as the time, and leaves out a row without one', () => {
    const out = feed([callRow('rec-1', '2026-12-30T09:00:00.000Z'), callRow('rec-2', null)], true);
    expect(out.name).toBe('related:0');
    expect(out.page.hasMore).toBe(true);
    expect(out.page.entries.map((e) => [e.id, e.at])).toEqual([
      ['related-0-rec-1', '2026-12-30T09:00:00.000Z'],
    ]);
  });

  it('counts a day from its start in the zone of the browser', () => {
    const [dated] = visible([callSource({ dateFieldId: CALL_PLANNED })]);
    if (!dated) throw new Error('no source');
    const out = relatedFeed(
      { rows: [callRow('rec-1', null, { [CALL_PLANNED]: '2026-12-15' })], hasMore: false },
      dated,
    );
    expect(out.page.entries[0]?.at).toBe(new Date(2026, 11, 15).toISOString());
  });

  it('keeps no title for an empty value', () => {
    const out = feed([callRow('rec-1', '2026-12-15T09:00:00.000Z', { [CALL_TITLE]: '' })]);
    expect(out.page.entries[0]).not.toHaveProperty('title');
  });

  it('merges four feeds of which two have more down to the newest oldest loaded of those', () => {
    const at = (day: number) => `2026-12-${String(day).padStart(2, '0')}T10:00:00.000Z`;
    const own = (name: string, days: number[], hasMore: boolean): Feed => ({
      name,
      page: {
        entries: days.map((d) => ({
          kind: 'event' as const,
          id: `${name}-${d}`,
          at: at(d),
          event: {
            k: 'event' as const,
            id: `${name}-${d}`,
            at: at(d),
            kind: 'x',
            actor: null,
            text: '',
          },
        })),
        hasMore,
      },
    });
    const related = feed([callRow('rec-a', at(20)), callRow('rec-b', at(12))], true);
    const view = arrange(
      [
        own('comments', [19, 11, 5], false),
        own('changes', [21, 15], true),
        related,
        own('other', [14, 1], false),
      ],
      25,
    );
    expect(view.threads.map((t) => t.entry.id)).toEqual([
      'changes-21',
      'related-0-rec-a',
      'comments-19',
      'changes-15',
    ]);
    expect(view.next).toBe('changes');
  });
});
