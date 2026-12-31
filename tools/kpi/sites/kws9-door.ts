// KWS9 (./kws9.mjs): a public endpoint at the real door, as the head of `sites/door/index.ts` asks
// for it. It stores a sending as one change of the tenant and uses its ticket once; what counts as
// stored is read from the database afterwards.

import { newId } from '../../../packages/db/src/id.ts';
import {
  type Change,
  claimCommand,
  commitChange,
  completeCommand,
  getTenantDb,
  ValidationError,
} from '../../../packages/db/src/index.ts';
import { withConn } from '../../../packages/db/src/testing.ts';
import {
  askAgain,
  type Confirm,
  type DoorDeps,
  type DoorResult,
  type DoorRule,
  doorRefusal,
  openDoor,
  type SiteRef,
  ticketAnswer,
} from '../../../packages/server/src/sites/door/index.ts';
import { OUTBOX_ALL } from '../lib.mjs';

const ACTION = 'site.sending';
const TOPIC = 'kws9.sent';

/** The words of this ticket were stored before; this transaction rolls back. */
class Replay extends Error {}

export type Answer = { code: 'stored' | 'repeated' } | Exclude<DoorResult, { ok: true }> | Confirm;
export type Endpoint = (request: Request) => Promise<Answer>;

/** The endpoint of `site`. Whatever is neither stored nor an answer of the door is thrown. */
export function newEndpoint(site: SiteRef, rule: DoorRule, deps: DoorDeps): Endpoint {
  return async (request) => {
    const sent = await openDoor(request, site, rule, deps);
    if (!sent.ok) return sent;
    const { ticket, body, suspect } = sent;
    const id = newId();
    const actor = { userId: null, staffId: null, requestId: `kws9-${id}` };
    const row = { id, who: body.who?.[0], words: body.message?.[0], suspect };
    const change: Change<void> = {
      actor,
      action: ACTION,
      object: { kind: 'site.sending', id },
      authorize: async (tx) => {
        const claim = await claimCommand(tx, {
          commandId: ticket.command,
          actor,
          action: ACTION,
          object: { kind: 'site.sending', id: `${site.siteId}:${ticket.digest}` },
        });
        if (claim.replay) throw new Replay();
      },
      validate: async () => {},
      apply: (tx) => completeCommand(tx, ticket.command, { typeId: site.siteId, id, version: 1 }),
      audit: () => ({}),
      events: () => [{ topic: TOPIC, payload: row as never }],
    };
    try {
      await commitChange(getTenantDb(site.tenantId), change);
      return { code: 'stored' };
    } catch (error) {
      if (error instanceof Replay) return { code: 'repeated' };
      if (error instanceof ValidationError && error.issues.some((i) => i.code === 'key_reused')) {
        return askAgain(site, sent, deps);
      }
      throw error;
    }
  };
}

/** The endpoint and the address of tickets as the page's script meets them, for one visitor. */
export function newFetch(options: {
  site: SiteRef;
  deps: DoorDeps;
  endpoint: Endpoint;
  address: string;
}): typeof fetch {
  const { site, deps, endpoint, address } = options;
  return async (input, init) => {
    const request = new Request(new URL(String(input), `https://${site.host}/contact`), init);
    request.headers.set('x-forwarded-for', address);
    if (request.method === 'GET') return ticketAnswer(request, site, deps);
    request.headers.set('origin', `https://${site.host}`);
    return respond(await endpoint(request));
  };
}

/** An answer as the page's script gets it. */
export const respond = (answer: Answer): Response =>
  'ok' in answer ? doorRefusal(answer) : Response.json(answer);

export interface StoredRow {
  who: string;
  words: string;
  suspect: boolean;
}

/** Everything the tenant has stored, each with its claim and its audit row. */
export function storedRows(tenantId: string): Promise<StoredRow[]> {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query<{ payload: StoredRow }>(
      `select payload from ${OUTBOX_ALL} o where topic = $1`,
      [TOPIC],
    );
    const [claims] = await c.query<{ count: string }>(
      'select count(*) as count from tenant.command_log where action = $1',
      [ACTION],
    );
    await c.query('rollback');
    if (Number(claims?.count) !== rows.length) {
      throw new Error(`${rows.length} sendings stored, but ${claims?.count} tickets claimed`);
    }
    return rows.map(({ payload }) => payload);
  });
}
