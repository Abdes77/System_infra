// KWS9 (./kws9.mjs), part (d): an endpoint that breaks down behind the door. The ticket is used up
// and nothing was done, and the page gets no answer.
import { type DoorResult, doorRefusal } from '../../../packages/server/src/sites/door/index.ts';

/**
 * Answers the sendings of a page until the door, asked through `open`, lets one through: that one
 * ends as a lost connection does. What the door refuses before, a sum it asks for among it, reaches
 * the page as ever. Null for every sending after the crash: the endpoint works again.
 */
export function crashOnce(open: (request: Request) => Promise<DoorResult>) {
  let crashed = false;
  return async (request: Request): Promise<Response | null> => {
    if (crashed) return null;
    const result = await open(request);
    if (!result.ok) return doorRefusal(result);
    crashed = true;
    throw new TypeError('Failed to fetch');
  };
}
