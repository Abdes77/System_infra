// The part `automations` of the fleet tick (track TSI1): the bases of the code become versions and
// the pointer follows the code (`register.ts`). It takes no lease: every move is a compare-and-set
// on a locked row, so two ticks at once write one version and move once.
import type { AutomationDef } from '@erp/automations';
import { type AuthDb, authDb } from '@erp/db';
import { AUTOMATION_DEFINITIONS } from '@erp/server';
import type { CursorDbOption } from '../fleet/cursors.ts';
import { type FleetPart, STOPPED_FOR_BUDGET } from '../fleet/tick.ts';
import { registerBases } from './register.ts';

/** The most of a tick this part takes. */
export const AUTOMATIONS_PART_MS = 2_000;

function transactionsOf(db: CursorDbOption['db']): AuthDb {
  if (db === undefined) return authDb('admin');
  if (!('transaction' in db)) throw new TypeError('automationsPart: `db` needs transactions');
  return db;
}

export function automationsPart(
  deps: { definitions?: readonly AutomationDef[] } & CursorDbOption = {},
): FleetPart {
  const definitions = deps.definitions ?? AUTOMATION_DEFINITIONS;
  return {
    name: 'automations',
    async run(ctx) {
      if (definitions.length === 0) return { ran: false, units: 0 };
      const atStart = ctx.left();
      const most = Math.min(atStart, AUTOMATIONS_PART_MS);
      let stopped = false;
      const { added, moved } = await registerBases(definitions, {
        now: ctx.now,
        db: transactionsOf(deps.db),
        // Asked before each definition only, so 0 says that some are left.
        left() {
          const left = most - (atStart - ctx.left());
          if (left <= 0) stopped = true;
          return left;
        },
      });
      return {
        ran: true,
        units: added + moved,
        detail: { added, moved, ...(stopped ? { stopped: STOPPED_FOR_BUDGET } : {}) },
      };
    },
  };
}
