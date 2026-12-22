// Finding a creation whose answer was lost, by our marker (Q41.913).
import { cursorOf, readCursor } from './cursor.ts';
import { buildObjects, readObjects } from './objects.ts';
import { operation } from './operation.ts';
import { checkPage } from './paging.ts';
import { refuse } from './refuse.ts';
import type { Page, Paged, WireObject } from './wire.ts';

interface FindInput extends Page {
  kind: 'campaign' | 'ad_group' | 'ad';
  parentId: string | null;
  marker: string;
}

const STAGES = { found: ['whole'] } as const;

const pageOf = (cursor: string | null): number =>
  cursor === null ? 1 : checkPage(readCursor(cursor, STAGES).values[0]);

export function checkMarker(marker: string): string {
  if (typeof marker !== 'string' || marker.trim() === '') refuse('marker_missing', 'marker');
  return marker;
}

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
/** The end of `%5B` is no letter of a longer marker: in an address it stands for `[`. */
const ESCAPED = /%[0-9A-F]{2}$/i;

/** Whether `marker` stands in `text` as it is, and not as a part of a longer one. */
export function holds(text: string, marker: string): boolean {
  for (let i = text.indexOf(marker); i >= 0; i = text.indexOf(marker, i + 1)) {
    const before = ESCAPED.test(text.slice(Math.max(i - 3, 0), i)) ? '' : text.charAt(i - 1);
    if (!LETTER_OR_DIGIT.test(before + text.charAt(i + marker.length))) return true;
  }
  return false;
}

/**
 * All objects with the marker, removed ones too. What we make is Smart+, so only that path is
 * read. An empty page with a `nextCursor` is not "nothing found".
 */
export const findByMarker = operation<FindInput, Paged<WireObject>>({
  effect: 'read',
  build(ctx, { kind, parentId, marker, cursor }) {
    checkMarker(marker);
    // TikTok has no name filter for ads and does not say how the one for ad groups matches.
    if (kind !== 'campaign' && parentId === null) refuse('not_supported', 'parentId');
    const filter = kind === 'campaign' ? { campaign_name: marker } : undefined;
    return buildObjects(ctx, 'smart', { kind, parentId }, pageOf(cursor), filter);
  },
  parse(ctx, { kind, marker, cursor }, response) {
    checkMarker(marker);
    const read = readObjects(ctx, 'smart', kind, pageOf(cursor), response);
    if (!read.ok) return read;
    const items = read.rows
      .filter(({ object, addresses }) =>
        [object.name, ...addresses].some((text) => holds(text, marker)),
      )
      .map(({ object }) => object);
    const nextCursor = read.nextPage === null ? null : cursorOf('found', read.nextPage);
    return { ok: true, value: { items, nextCursor } };
  },
});
