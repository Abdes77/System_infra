// The isolation entry of `industry.finish` (TIP8S09b; see README.md). The job reads nothing of its
// event: it goes through the open commands of the company it runs for. A, B and C hold the same two
// rows, with the same command ids: one that stopped after its version and wants a role for B's owner,
// and one of two hours ago without a version. A's run ends both of A, giving B's owner nothing, and
// leaves those of B and C as they are (the case compares every row of them).
import { newId } from '@erp/db/id';
import { FINISH_AFTER_MS, INDUSTRY_FINISH_JOB } from '../../src/industry/install.ts';
import { asTableOwner } from '../isolation/world.ts';
import type { JobInputs } from './types.ts';

const TOPIC = `job.${INDUSTRY_FINISH_JOB}`;
const COMMANDS = { written: newId(), planned: newId() };

/** The two open commands, asked for by `userId` in this company. */
async function plant(tenantId: string, userId: string, forUser: string, roleId: string) {
  const asked = {
    ...{ by: { user: userId }, add: [], activate: null, expectedVersion: 1 },
    roles: [{ userId: forUser, roleIds: [roleId] }],
  };
  const lists = { given: [], refused: [], revoked: [], widened: [], stillAssigned: [] };
  for (const [state, commandId] of Object.entries(COMMANDS)) {
    const id = newId();
    const answer = state === 'written' ? { version: 1, changeId: id, ...lists } : null;
    await asTableOwner(
      tenantId,
      `insert into tenant.industry_changes
         (tenant_id, id, at, by_user, kind, state, command_id, asked, answer)
       values ($1::uuid, $2::uuid, now() - $3 * interval '1 ms', $4::uuid, 'add_modules', $5, $6,
               $7::text::jsonb, $8::text::jsonb)`,
      [
        ...[tenantId, id, FINISH_AFTER_MS * 120, userId, state, commandId],
        ...[JSON.stringify(asked), answer && JSON.stringify(answer)],
      ],
    );
  }
}

export const jobs: JobInputs = {
  [INDUSTRY_FINISH_JOB]: {
    setup: async ({ b, c }) => {
      await plant(b.tenantId, b.ownerId, b.ownerId, b.roleId);
      await plant(c.tenantId, c.ownerId, c.ownerId, b.roleId);
    },
    prepare: ({ a, b }) => plant(a.tenantId, a.ownerId, b.ownerId, a.roleId),
    events: ({ a, b, c }) => [
      { topic: TOPIC, payload: {} },
      { topic: TOPIC, payload: { tenantId: a.tenantId } },
      { topic: TOPIC, payload: { tenantId: b.tenantId } },
      { topic: TOPIC, payload: { tenantId: c.tenantId } },
    ],
    produced: async ({ a }) => {
      const rows = await asTableOwner(
        a.tenantId,
        `select command_id, state, reason, answer->'refused'->0->>'code' as refused
           from tenant.industry_changes where command_id = any($1::text[]) order by state`,
        [Object.values(COMMANDS)],
      );
      const [done, undone] = rows;
      // Without both ends the case would prove nothing.
      if (rows.length !== 2 || done?.refused !== 'not_member' || undone?.reason !== 'too_late') {
        throw new Error(`industry.finish did not end A's commands: ${JSON.stringify(rows)}`);
      }
      return rows;
    },
  },
};
