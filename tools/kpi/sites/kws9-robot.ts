// KWS9 (./kws9.mjs): a robot that uses the page's own script and solves the sums. It runs in the
// pages of a real Chromium, bundled, and in Node; each of its sendings has a ticket of its own.
import { doorClient } from '../../../packages/server/src/sites/door/browser/ticket.ts';
import type { TicketPlace } from '../../../packages/server/src/sites/door/index.ts';

/** What became of each sending, and how long each sum took in milliseconds. */
export interface RobotResult {
  answers: string[];
  sums: number[];
}

export async function sendAll(options: {
  who: string;
  count: number;
  /** The name of the endpoint's rule. */
  door: string;
  place: TicketPlace;
  fetch: typeof fetch;
  now?: () => number;
}): Promise<RobotResult> {
  const { who, count, door, place, fetch: request, now } = options;
  const sums: number[] = [];
  const clients = Array.from({ length: count }, () => {
    let asked: number | undefined;
    const client = doorClient({
      action: '/_s/form',
      door,
      place,
      ...(now ? { now } : {}),
      fetch: async (input, init) => {
        if (asked !== undefined) sums.push(performance.now() - asked);
        asked = undefined;
        const response = await request(input, init);
        if (response.headers.get('x-door') === 'proof_needed') asked = performance.now();
        return response;
      },
    });
    client.touch();
    return client;
  });
  const answers: string[] = [];
  // One sum at a time: a browser that solves several at once only takes longer for each.
  for (const [i, client] of clients.entries()) {
    const id = `${who}-${i}`;
    const values = new URLSearchParams({ who: id, message: `${id} wrote`, _more: '' });
    const answer = await client.send(values);
    if (answer.state === 'answered') {
      const { status } = answer.response;
      answers.push(status === 200 ? 'stored' : `status ${status}`);
    } else answers.push(answer.state === 'refused' ? answer.code : answer.state);
  }
  return { answers, sums };
}
