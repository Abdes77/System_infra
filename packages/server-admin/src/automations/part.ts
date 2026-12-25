// The part `automations` of the fleet tick (track TSI1): the bases of the code become versions and
// the pointer follows the code (`register.ts`). It takes no lease: every move is a compare-and-set
// on a locked row, so two ticks at once write one version and move once. In the time that is left,
// the results job is queued for tenants with a trial (`queue-results.ts`).
import type { AutomationDef } from '@erp/automations';
import { type AuthDb, authDb } from '@erp/db';
import { AUTOMATION_DEFINITIONS } from '@erp/server';
import { STOPPED_FOR_BUDGET } from '../fleet/budget.ts';
import type { CursorDbOption } from '../fleet/cursors.ts';
import type { FleetPart } from '../fleet/tick.ts';
import { type QueueResultsDeps, queueResults } from './queue-results.ts';
import { registerBases } from './register.ts';

/** The most of a tick this part takes. */
export const AUTOMATIONS_PART_MS = 2_000;

function transactionsOf(db: CursorDbOption['db']): AuthDb {
  if (db === undefined) return authDb('admin');
  if (!('transaction' in db)) throw new TypeError('automationsPart: `db` needs transactions');
  return db;
}

export function automationsPart(
  deps: { definitions?: readonly AutomationDef[] } & QueueResultsDeps = {},
): FleetPart {
  const definitions = deps.definitions ?? AUTOMATION_DEFINITIONS;
  return {
    name: 'automations',
    async run(ctx) {
      if (definitions.length === 0) return { ran: false, units: 0 };
      const atStart = ctx.left();
      const most = Math.min(atStart, AUTOMATIONS_PART_MS);
      const free = () => most - (atStart - ctx.left());
      let stopped = false;
      const { added, moved } = await registerBases(definitions, {
        now: ctx.now,
        db: transactionsOf(deps.db),
        // Asked before each definition only, so 0 says that some are left.
        left() {
          const left = free();
          if (left <= 0) stopped = true;
          return left;
        },
      });
      const { queued, failed } = await queueResults(ctx, free, deps);
      return {
        ran: true,
        units: added + moved + queued,
        detail: {
          added,
          moved,
          ...(queued > 0 ? { queued } : {}),
          ...(failed > 0 ? { failed } : {}),
          ...(stopped ? { stopped: STOPPED_FOR_BUDGET } : {}),
        },
      };
    },
  };
}
