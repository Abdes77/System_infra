// What a start sends, by LinkedIn's own words for the group and its LinkedIn campaign (Q41.1588,
// Q41.1589; money). Every word that is not named here, and a word that is null (the object is gone),
// is `changed_outside`: nothing is started on a doubt.
import type { WireStatus } from '@erp/ads-wire-linkedin';

interface Refused {
  refused: 'end_day_over' | 'changed_outside';
}

const CHANGED: Refused = { refused: 'changed_outside' };
const OVER: Refused = { refused: 'end_day_over' };

/** The start of a group: the requests after the three reads, once `underRefusal` is null. */
export function startOf(
  group: string | null,
  adGroup: string | null,
): { steps: readonly ('open_group' | 'start' | 'resume')[] } | Refused {
  if (group !== 'DRAFT' && group !== 'PAUSED' && group !== 'ACTIVE') return CHANGED;
  const runs = group === 'ACTIVE';
  switch (adGroup) {
    // It was never started: with only a draft below it, the open group cannot spend yet.
    case 'DRAFT':
      return { steps: runs ? ['start'] : ['open_group', 'start'] };
    // Only the group is switched on, so a LinkedIn campaign that somebody paused stays paused.
    case 'ACTIVE':
    case 'PAUSED':
    case 'ARCHIVED':
      return { steps: runs ? [] : ['resume'] };
    case 'COMPLETED':
      return OVER;
    default:
      return CHANGED;
  }
}

/** The start of a LinkedIn campaign alone, whose group must run already. */
export function startAlone(
  group: string | null,
  adGroup: string | null,
): { steps: readonly 'set_status'[] } | Refused {
  if (group !== 'ACTIVE') return CHANGED;
  switch (adGroup) {
    case 'DRAFT':
    case 'PAUSED':
      return { steps: ['set_status'] };
    case 'ACTIVE':
      return { steps: [] };
    case 'COMPLETED':
      return OVER;
    default:
      return CHANGED;
  }
}

/**
 * Points 1 to 3 of Q41.1588, asked before every start: the group holds exactly one LinkedIn campaign
 * that is not removed, the one of our row, with our budget and our end day, which is not over.
 * `today` is the day in UTC. `endDay: false` is for an end day that starts again: the end is what
 * changes, so it is not compared.
 */
export function underRefusal(
  under: {
    complete: boolean;
    rows: readonly {
      id: string;
      status: WireStatus;
      dailyMinor: number | null;
      endDay: string | null;
    }[];
  },
  row: { id: string; ours: boolean; dailyMinor: number | null; endDay: string | null },
  { today, endDay }: { today: string; endDay: boolean },
): Refused['refused'] | null {
  if (!under.complete || !row.ours) return 'changed_outside';
  const [one, ...more] = under.rows.filter(({ status }) => status !== 'removed');
  if (one === undefined || more.length > 0 || one.id !== row.id) return 'changed_outside';
  // What cannot be read is different, also when it is null on both sides. So is 0: we never make a
  // LinkedIn campaign without a daily budget, and the guard would count its start as free.
  if (row.dailyMinor === null || row.dailyMinor <= 0) return 'changed_outside';
  if (one.dailyMinor !== row.dailyMinor) return 'changed_outside';
  if (!endDay) return null;
  if (row.endDay === null || one.endDay !== row.endDay) return 'changed_outside';
  // The last day runs in full.
  return row.endDay < today ? 'end_day_over' : null;
}
