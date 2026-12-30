// The isolation entry of `assistant.turns.expire` (TAS1S03d; see README.md), in both its forms: by its
// schedule, here started by an event without a turn, and for one turn by its id. Every tenant has a turn
// past its day that saved something and was left. A's events name A's turn, then B's and C's in its
// place: a turn is looked up in the run's tenant only, so theirs are neither ended nor deleted (the
// case compares every row of B and C). `produced` proves of A that the job did its work, the control.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  asOwner,
  changeRow,
  leasedTurn,
  proposalOf,
  type TurnUser,
} from '../assistant/turns-support.ts';
import type { JobInputs } from './types.ts';

const JOB = 'assistant.turns.expire';
const TOPIC = `job.${JOB}`;

/** The turn of each tenant, by the tenant's id. */
const turnIn = new Map<string, string>();

async function leftTurn(tenantId: string): Promise<void> {
  const userId = newId();
  const user: TurnUser = {
    tenantId,
    db: getTenantDb(tenantId),
    userId,
    actor: { userId, staffId: null, requestId: newId() },
  };
  const { row } = await leasedTurn(user);
  await proposalOf(user, row.id, 'confirmed');
  const past = `created_at = now() - interval '25 hours', expires_at = now() - interval '1 hour',
    lease_until = now() - interval '24 hours'`;
  await changeRow(user, row.id, past);
  turnIn.set(tenantId, row.id);
}
const turnOf = ({ tenantId }: { tenantId: string }) => String(turnIn.get(tenantId));

export const jobs: JobInputs = {
  [JOB]: {
    setup: async ({ b, c }) => {
      await leftTurn(b.tenantId);
      await leftTurn(c.tenantId);
    },
    prepare: ({ a }) => leftTurn(a.tenantId),
    events: ({ a, b, c }) => [
      { topic: TOPIC, payload: { turnId: turnOf(a) } },
      { topic: TOPIC, payload: { turnId: turnOf(b) } },
      { topic: TOPIC, payload: { turnId: turnOf(c), tenantId: c.tenantId } },
      { topic: TOPIC, payload: {} },
      { topic: TOPIC, payload: { tenantId: b.tenantId } },
    ],
    produced: async ({ a }) => {
      const told = await asOwner(
        a.tenantId,
        `select m.parts, c.title from tenant.ai_proposals p
           join tenant.ai_messages m on m.tenant_id = p.tenant_id
            and m.conversation_id = p.conversation_id and m.seq = p.message_seq
           join tenant.ai_conversations c on c.tenant_id = p.tenant_id and c.id = p.conversation_id
          where p.tenant_id = $1::uuid and p.turn_id = $2::uuid`,
        [turnOf(a)],
      );
      const left = await asOwner(
        a.tenantId,
        'select id from tenant.assistant_turns where tenant_id = $1::uuid and id = $2::uuid',
        [turnOf(a)],
      );
      if (told.length !== 1 || left.length !== 0) {
        throw new Error(`${JOB} did not end and delete A's turn: ${told.length}, ${left.length}`);
      }
      return told;
    },
  },
};
