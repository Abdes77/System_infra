// What creating a campaign, an ad set or an ad has in common.
import { readId } from './answers.ts';
import { readAnswer } from './errors.ts';
import { checkMarker } from './objects.ts';
import { checkDay, dayStart, futureEnd, localDay } from './time.ts';
import type { WireAnswer, WireCampaignKind, WireContext, WireResponse } from './wire.ts';

/** `findByMarker` finds a thing again only by the marker in its name. */
export function checkName(name: string, marker: string): void {
  checkMarker(marker);
  if (typeof name !== 'string' || !name.endsWith(` [${marker}]`)) {
    throw new TypeError('the name must end with the marker in brackets');
  }
}

/** Search, products and Google's own kinds do not exist here. */
export function checkKind(kind: WireCampaignKind): void {
  if (kind !== 'feed') throw new TypeError(`Meta has no campaigns of the kind ${kind}`);
}

/**
 * The first and last second of a run. The end is always there: Meta takes an absent one, or 0, as
 * "no end". A start of today or before is left out, because its first second is already past.
 */
export function runOf(
  ctx: WireContext,
  { startDay, endDay }: { startDay: string; endDay: string },
): { start_time?: string; end_time: string } {
  checkDay(startDay);
  const end = futureEnd(endDay, ctx.timeZone, ctx.now);
  if (endDay < startDay) throw new TypeError('the end lies before the start');
  const isAhead = startDay > localDay(ctx.now, ctx.timeZone);
  return { ...(isAhead ? { start_time: dayStart(startDay, ctx.timeZone) } : {}), end_time: end };
}

/** Only the id proves that the thing was made. */
export const parseCreated = (
  _ctx: WireContext,
  _input: unknown,
  response: WireResponse,
): WireAnswer<{ id: string }> => readAnswer(response, (json) => ({ id: readId(json, 'id') }));
