// The figures of one post: `fb.figures.post` and `fb.figures.reel` of docs/research/posting-meta.md, and
// the reader both networks use. What Meta does not give is null, never 0; nothing is added up, estimated or
// taken from another metric.
import type { FigureKey, FigureRow, Network, PostWire, WireAnswer, WireResponse } from '@erp/posts';
import { rulesOf } from '@erp/posts';
import { objectAccount } from '../account-of.ts';
import { readAnswer } from '../errors.ts';
import { at, objectIdOf, wholeOf } from '../read.ts';
import { get, objectId } from '../request.ts';

/** The metric that stands for each figure; a figure without one is never given. */
export type Metrics = Readonly<Partial<Record<FigureKey, string>>>;

/** The id that an entry's own `id` begins with, in the forms of Meta's samples. */
const OF_POST = /^(\d+(?:_\d+)?)\/(?:video_)?insights\//;

/** The one id a request is for: Meta closed `ids=` to new apps. */
export function onlyId(ids: readonly string[]): string {
  if (ids.length !== 1) throw new TypeError('figures are asked for one post');
  return objectId(ids[0] as string);
}

/** What one entry says, or null: another period, another post, two places that disagree, no whole number. */
function saidBy(entry: unknown, id: string): number | null {
  const period = at(entry, 'period');
  if (period !== undefined && period !== 'lifetime') return null;
  const own = at(entry, 'id');
  const named = typeof own === 'string' ? OF_POST.exec(own)?.[1] : undefined;
  if (named !== undefined && objectIdOf(named) !== id) return null;
  const said = [at(entry, 'values', 0, 'value'), at(entry, 'total_value', 'value')]
    .filter((value) => value !== undefined)
    .map(wholeOf);
  const [first = null] = said;
  return said.every((value) => value === first) ? first : null;
}

/** A metric that comes twice counts once, and not at all when the two differ. */
function figureOf(data: readonly unknown[], metric: string, id: string): number | null {
  const said = data.filter((e) => at(e, 'name') === metric).map((e) => saidBy(e, id));
  const [first = null] = said;
  return said.every((value) => value === first) ? first : null;
}

/**
 * One row for each figure of the network's rules, in their order. At Facebook an empty `data` can also mean
 * that `read_insights` is not granted; the answer does not tell the two apart, so the caller asks `granted`.
 */
export function readRows(
  r: WireResponse,
  id: string,
  network: Network,
  metrics: Metrics,
): WireAnswer<readonly FigureRow[]> {
  const rows = (data: readonly unknown[]): FigureRow[] =>
    rulesOf(network).figures.map((figure) => {
      const metric = metrics[figure];
      const value = metric === undefined ? null : figureOf(data, metric, id);
      return { externalId: id, figure, value };
    });
  const read = readAnswer(r, (json) => {
    const data = at(json, 'data');
    return Array.isArray(data) ? rows(data) : null;
  });
  // Meta says that this Page or post has no figures for us: that is an answer, and no figure is 0.
  return !read.ok && read.error.code === 'no_figures' ? { ok: true, value: rows([]) } : read;
}

const POST: Metrics = {
  shown: 'post_media_view',
  reached: 'post_total_media_view_unique',
  clicks: 'post_clicks',
};
/**
 * A Reel has one metric of its own, which counts replays. Never `post_impressions_unique`: Meta ended it,
 * and one refused metric can fail the whole request.
 */
const REEL: Metrics = { shown: 'fb_reels_total_plays' };

/** A post on a Page has an id of two numbers, a Reel is asked by its video, of one. */
const isReel = (id: string): boolean => !id.includes('_');

export const figures: NonNullable<PostWire['figures']> = {
  most: 1,
  request(account, ids) {
    const id = onlyId(ids);
    const reel = isReel(id);
    const metric = Object.values(reel ? REEL : POST).join(',');
    return get(
      `/${id}/${reel ? 'video_insights' : 'insights'}`,
      { metric, period: 'lifetime' },
      objectAccount(account, id, !reel),
    );
  },
  read(r, ids) {
    const id = onlyId(ids);
    return readRows(r, id, 'facebook', isReel(id) ? REEL : POST);
  },
};
