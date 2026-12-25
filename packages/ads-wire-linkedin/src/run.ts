// Q41.1586 and Q41.1591: LinkedIn's own word and schedule of a group or a LinkedIn campaign, and the
// end of a LinkedIn campaign set with its whole schedule, the only form LinkedIn's page shows.
import { update, updated } from './changes.ts';
import { addDays, dayStart, instantOf } from './days.ts';
import { parsing, unreadable } from './errors.ts';
import { idIn, type UrnKind } from './ids.ts';
import { isObject, readJson } from './json.ts';
import { objectPath } from './objects.ts';
import { MAX_RESPONSE, restRequest } from './request.ts';
import type { WireContext, WireOperation } from './wire.ts';

const wholeAboveZero = (x: unknown): x is number => Number.isSafeInteger(x) && Number(x) > 0;

/**
 * Both members of a `runSchedule`, in epoch milliseconds. The start is the one LinkedIn gave, which
 * never changes, so it goes out as it is, also when it has passed. The last day runs in full.
 */
export function wholeSchedule(
  ctx: WireContext,
  { startAt, endDay }: { startAt: number; endDay: string },
): { start: number; end: number } {
  if (!wholeAboveZero(startAt)) throw new TypeError('The start is no instant in milliseconds');
  // LinkedIn's end is exclusive.
  const end = dayStart(addDays(endDay, 1));
  if (end <= startAt) throw new TypeError('The last day is over before the start');
  if (end <= instantOf(ctx.now)) throw new TypeError('The last day is over');
  return { start: startAt, end };
}

function urnKindOf(kind: 'campaign' | 'ad_group'): UrnKind {
  if (kind === 'campaign') return 'sponsoredCampaignGroup';
  if (kind === 'ad_group') return 'sponsoredCampaign';
  throw new TypeError('Only a campaign and an ad group have a schedule');
}

/** Absent or null is null. What is there and is no instant throws: a doubt is never "no end". */
function instantIn(member: unknown): number | null {
  if (member === undefined || member === null) return null;
  if (!wholeAboveZero(member)) throw new TypeError('A member of the schedule is no instant');
  return member;
}

export const readState: WireOperation<
  { kind: 'campaign' | 'ad_group'; id: string },
  { id: string; word: string; startAt: number | null; endAt: number | null } | null
> = {
  effect: 'read',
  build: (ctx, { kind, id }) => {
    urnKindOf(kind);
    return restRequest({
      method: 'GET',
      path: objectPath(ctx, kind, id),
      maxResponseBytes: MAX_RESPONSE,
    });
  },
  // An exception here is class unknown (`parsing`).
  parse: parsing([200, 404], (_ctx, { kind, id }, { status, body }) => {
    const urnKind = urnKindOf(kind);
    if (status === 404) return { ok: true, value: null };
    const json = readJson(body);
    if (!json.ok || !isObject(json.value)) return unreadable('The answer is not one JSON object');
    const { status: word, runSchedule } = json.value;
    if (idIn(json.value.id, urnKind) !== id) {
      return unreadable('The answer is about another object, or names none');
    }
    if (typeof word !== 'string' || !/^[A-Z][A-Z_]{0,39}$/.test(word)) {
      return unreadable('The answer has no status that can be read');
    }
    const schedule = runSchedule ?? {};
    if (!isObject(schedule)) return unreadable('The schedule of the answer cannot be read');
    const { start, end } = schedule;
    return { ok: true, value: { id, word, startAt: instantIn(start), endAt: instantIn(end) } };
  }),
};

export const setRun: WireOperation<
  { adGroupId: string; startAt: number; endDay: string; startAgain: boolean },
  { id: string }
> = {
  effect: 'change',
  build: (ctx, { adGroupId, startAt, endDay, startAgain }) => {
    if (typeof startAgain !== 'boolean') {
      throw new TypeError('It is not said whether the ad group starts again');
    }
    const runSchedule = wholeSchedule(ctx, { startAt, endDay });
    // `ACTIVE` starts what was paused, so it is sent only when it is asked for.
    const $set = { runSchedule, ...(startAgain ? { status: 'ACTIVE' } : {}) };
    return update(objectPath(ctx, 'ad_group', adGroupId), { $set });
  },
  parse: parsing('any', (ctx, { adGroupId }, response) =>
    updated(ctx, { id: adGroupId }, response),
  ),
};
