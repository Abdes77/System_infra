// Q41.1586 and Q41.1595: a total on a campaign group, LinkedIn's own hard limit. LinkedIn takes a total
// only together with an end, so the whole schedule goes with it.
import { moneyAboveZero } from './amounts.ts';
import { update, updated } from './changes.ts';
import { parsing } from './errors.ts';
import { objectPath } from './objects.ts';
import { wholeSchedule } from './run.ts';
import type { WireOperation } from './wire.ts';

export const setGroupTotal: WireOperation<
  { campaignId: string; startAt: number; endDay: string; totalMinor: number },
  { id: string }
> = {
  effect: 'change',
  build: (ctx, { campaignId, startAt, endDay, totalMinor }) =>
    update(objectPath(ctx, 'campaign', campaignId), {
      $set: {
        totalBudget: moneyAboveZero(ctx, totalMinor),
        runSchedule: wholeSchedule(ctx, { startAt, endDay }),
      },
    }),
  parse: parsing('any', (ctx, { campaignId }, response) =>
    updated(ctx, { id: campaignId }, response),
  ),
};
