// Where results are sent to: TikTok's event sets, of two sorts (Q41.918). `crm` matches by TikTok's
// own lead id (docs 1780896521680898, 1861366342223874), `offline` by hashed e-mail or phone (doc
// 1765596808589313). The sort stands before the id, because `sendResults` must name it.
import { at, idAt, listAt, readAnswer, textAt } from './answer.ts';
import { cursorOf, readCursor } from './cursor.ts';
import { missing } from './errors.ts';
import { operation } from './operation.ts';
import { checkId, refuse } from './refuse.ts';
import { get, post } from './request.ts';
import type { Page, Paged } from './wire.ts';

const MAX_NAME = 40;

const SETS = {
  crm: { path: '/crm/list/', list: 'crm_event_sets' },
  offline: { path: '/offline/get/', list: 'event_set_list' },
} as const;
export type EventSource = keyof typeof SETS;

const conversionIdOf = (source: EventSource, eventSetId: string): string =>
  `${source}:${eventSetId}`;

/** The event source and the event set of a `conversionId`. */
export function readConversionId(id: string): { source: EventSource; eventSetId: string } {
  const [, source, eventSetId] = /^(crm|offline):(\d+)$/.exec(id) ?? [];
  if (source === undefined || eventSetId === undefined) refuse('id_invalid', 'conversionId');
  return { source: source as EventSource, eventSetId };
}

/** The first stage has no cursor. */
const STAGES = { offline: [] } as const;

const sourceOf = (cursor: string | null): EventSource =>
  cursor === null ? 'crm' : readCursor(cursor, STAGES).stage;

/** The id of the event set in `row`; undefined for none, which TikTok writes as 0. */
function eventSetIdOf(row: unknown): string | undefined {
  const id = idAt(row, 'event_set_id');
  return id === undefined || /^0+$/.test(id) ? undefined : id;
}

export const listConversions = operation<Page, Paged<{ id: string; name: string }>>({
  effect: 'read',
  build(ctx, { cursor }) {
    const { path } = SETS[sourceOf(cursor)];
    return get(path, { advertiser_id: checkId(ctx.accountId, 'accountId') });
  },
  parse(_ctx, { cursor }, response) {
    const source = sourceOf(cursor);
    const answer = readAnswer(response);
    if (!answer.ok) return answer;
    const { list } = SETS[source];
    const rows = at(answer.data, list) === null ? [] : listAt(answer.data, list);
    if (rows === undefined) return { ok: false, error: missing(list) };
    const items: { id: string; name: string }[] = [];
    for (const row of rows) {
      const eventSetId = eventSetIdOf(row);
      if (eventSetId === undefined) return { ok: false, error: missing('event_set_id') };
      const name = textAt(row, 'name');
      if (name === undefined) return { ok: false, error: missing('name') };
      items.push({ id: conversionIdOf(source, eventSetId), name });
    }
    return {
      ok: true,
      value: { items, nextCursor: source === 'crm' ? cursorOf('offline') : null },
    };
  },
});

/** `kind` is not sent: an event set has none, the name of each event says it. */
export const createConversion = operation<
  { name: string; kind: 'qualified' | 'won' },
  { id: string }
>({
  effect: 'change',
  build(ctx, input) {
    // TikTok trims it as well.
    const name = input.name.trim();
    if (name === '') refuse('text_not_supported', 'name');
    if (name.length > MAX_NAME) refuse('too_long', 'name');
    return post('/crm/create/', { advertiser_id: checkId(ctx.accountId, 'accountId'), name });
  },
  parse(_ctx, _input, response) {
    const answer = readAnswer(response);
    if (!answer.ok) return answer;
    const eventSetId = eventSetIdOf(answer.data);
    if (eventSetId === undefined) return { ok: false, error: missing('event_set_id') };
    return { ok: true, value: { id: conversionIdOf('crm', eventSetId) } };
  },
});
