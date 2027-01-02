// `trials.running` and `trials.offers.figures` (TOF3S01, requirements Q42.301 and Q42.302): which
// trials run and when each ends, and what came of every offer. Two reads with `tenants.read`; the
// statements are in ../auth/trial-figures.ts, where the sign-in tables may be named.
import { decodeTrialCursor, offerFigures, runningTrials } from '../auth/trial-figures.ts';
import { impl } from './base.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const trialsRunning = impl.trials.running.handler(async ({ input, errors }) => {
  const after = input.cursor === undefined ? undefined : decodeTrialCursor(input.cursor);
  if (after === null) {
    throw errors.VALIDATION({ data: { issues: [{ path: 'cursor', code: 'invalid_cursor' }] } });
  }
  if (input.offerFamily !== undefined && !UUID.test(input.offerFamily)) {
    throw errors.VALIDATION({ data: { issues: [{ path: 'offerFamily', code: 'invalid_id' }] } });
  }
  return runningTrials({
    ...(after ? { after } : {}),
    offerFamily: input.offerFamily,
    cardRequired: input.cardRequired,
  });
});

export const trialsOffersFigures = impl.trials.offers.figures.handler(async ({ input }) => ({
  offers: await offerFigures(input.families),
}));
