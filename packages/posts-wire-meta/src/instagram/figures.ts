// The figures of one media: `ig.figures` of docs/research/posting-meta.md.
import type { PostWire } from '@erp/posts';
import { type Metrics, onlyId, readRows } from '../facebook/figures.ts';
import { idOf } from '../read.ts';
import { get } from '../request.ts';

const MEDIA: Metrics = {
  shown: 'views',
  reached: 'viewers',
  interactions: 'total_interactions',
};

/** A media of Instagram has an id of one number. */
function mediumOf(ids: readonly string[]): string {
  const id = onlyId(ids);
  if (idOf(id) === null) throw new TypeError('a media id is 1 to 20 digits');
  return id;
}

export const figures: NonNullable<PostWire['figures']> = {
  most: 1,
  request: (account, ids) =>
    get(
      `/${mediumOf(ids)}/insights`,
      { metric: Object.values(MEDIA).join(',') },
      account.externalId,
    ),
  read: (r, ids) => readRows(r, mediumOf(ids), 'instagram', MEDIA),
};
