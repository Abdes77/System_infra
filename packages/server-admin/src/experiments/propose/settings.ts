// Whether the AI may ask at all and for how much in one month (track TAB4): the one row of
// `platform.experiment_ai_settings`. It is also the row that every reservation of money locks.
import type { SqlRunner } from '@erp/db';
import { ExperimentError } from '@erp/server/experiments';
import { ownErrors, proposalClock } from './home.ts';

export interface AiSettings {
  on: boolean;
  monthMostMicroUsd: number;
  /** Every save adds 1. */
  rev: number;
}

const COLUMNS = `"on", month_most_micro_usd::float8 as "monthMostMicroUsd", rev`;

/** `lock`: for a caller's transaction, which then holds the row until it ends. */
export async function readAiSettings(
  conn: SqlRunner,
  lock: '' | 'for update' = '',
): Promise<AiSettings> {
  const [row] = await conn.query<AiSettings & Record<string, unknown>>(
    `select ${COLUMNS} from platform.experiment_ai_settings where id = 'one' ${lock}`,
  );
  if (!row) throw new ExperimentError('not_found');
  return row;
}

/** Saves both settings; `changed_since` when `rev` is not the stored one, `invalid` out of range. */
export function saveAiSettings(tx: SqlRunner, next: AiSettings): Promise<AiSettings> {
  return ownErrors(async () => {
    const now = await proposalClock(tx);
    const [row] = await tx.query<AiSettings & Record<string, unknown>>(
      `update platform.experiment_ai_settings
          set "on" = $2::boolean, month_most_micro_usd = $3::bigint, rev = rev + 1,
              updated_at = $4::timestamptz
        where id = 'one' and rev = $1::int
        returning ${COLUMNS}`,
      [next.rev, next.on, next.monthMostMicroUsd, now.toISOString()],
    );
    if (!row) throw new ExperimentError('changed_since');
    return row;
  });
}
