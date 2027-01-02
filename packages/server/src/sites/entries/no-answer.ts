// What a person is told whose sending got no answer from a database (track TWS8; the forms and the
// bookings of a website answer alike).
import { isDbUnavailable } from '@erp/db';
import { DoorUnavailable } from '../door/index.ts';
import { kindOf } from '../door/table.ts';
import { plainAnswer } from '../headers.ts';
import type { LiveSite } from '../serve.ts';
import { wantsPage } from './answer-page.ts';
import { refusalPage } from './refusal-page.ts';

/**
 * The codes of a database that gave no answer, went away, had no room in time or moves the tenant.
 * Inside the change its last statement may have been the commit, so nobody knows what is stored.
 */
const NO_ANSWER: ReadonlySet<unknown> = new Set([
  // Of `@erp/db` (`NoAnswerError` and the others that end a wait), then of the door.
  ...['NO_ANSWER', 'PLATFORM_TIMEOUT', 'TRANSACTION_TIMEOUT', 'TENANT_BUSY'],
  ...['TENANT_MOVING', 'TENANT_MOVED', 'TENANT_NOT_HOSTED', 'door_unavailable'],
  // Of the driver and the socket.
  ...['CONNECT_TIMEOUT', 'CANCEL_UNANSWERED', 'CONNECTION_CLOSED', 'CONNECTION_DESTROYED'],
  ...['CONNECTION_ENDED', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE'],
  // Of the server: a statement or a wait past its time, a connection it ended or does not take.
  ...['57014', '55P03', '25P03', '57P01', '57P02', '57P03', '53300'],
]);
const gaveNoAnswer = (error: unknown): boolean =>
  isDbUnavailable(error) || NO_ANSWER.has((error as { code?: unknown } | null)?.code);

/**
 * The answer of `send`, or what is said when a database gave none. Never "sent", and never "not
 * sent". The script keeps its ticket over a 5xx without `x-door` and asks the person to press again; a
 * person without script gets a page that, loaded again, sends the same words with the same ticket,
 * which the endpoint does once. `event` is the name of the line in the log.
 */
export async function orNoAnswer(
  request: Request,
  site: LiveSite,
  event: string,
  send: () => Promise<Response>,
): Promise<Response> {
  try {
    return await send();
  } catch (error) {
    if (!wantsPage(request)) {
      if (error instanceof DoorUnavailable) return plainAnswer(503);
      throw error;
    }
    if (!gaveNoAnswer(error)) throw error;
    const { tenantId, siteId } = site;
    console.error(event, { tenantId, siteId, kind: kindOf(error) });
    return refusalPage(request, site, 'no_answer');
  }
}
