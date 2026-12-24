// One row of `tenant.import_schedules` as the server reads it (docs/design/part-09.md 3.4).
import type { ImportDefinition, ImportScheduleDefinition } from '@erp/api-contract';
import type { TenantDb, TenantReadTx } from '@erp/db';
import type { ImportSchedule } from './definition.ts';

/** What a schedule does and when: what `definitionIssues` judges, with its name. */
export type ScheduledDefinition = ImportDefinition & { name: string; schedule: ImportSchedule };

export interface ImportScheduleRow extends ScheduledDefinition {
  id: string;
  version: number;
  status: 'active' | 'paused';
  /** Whose rights the imports write with. */
  ownerUserId: string;
  /** `connectionPin` of the connection the owner agreed to. */
  connectionPin: string;
  nextAt: Date | null;
  /** The queued firing of `nextAt`. */
  outboxId: string | null;
  lastFiredAt: Date | null;
  lastImportId: string | null;
  lastCode: string | null;
  /** The start of the running hour of `runNow`, and its count. */
  manualFrom: Date | null;
  manualCount: number;
}

type Time = Date | string;
export type ScheduleSqlRow = {
  id: string;
  name: string;
  connection_id: string;
  connection_pin: string;
  operation: string;
  input: ImportDefinition['input'];
  rows: ImportDefinition['rows'];
  mapping: ImportDefinition['mapping'];
  type_id: string;
  match_field_id: string | null;
  schedule: ImportScheduleDefinition['schedule'];
  owner_user_id: string;
  status: 'active' | 'paused';
  next_at: Time | null;
  outbox_id: string | null;
  last_fired_at: Time | null;
  last_import_id: string | null;
  last_code: string | null;
  manual_from: Time | null;
  manual_count: number;
  version: number;
};

/** The columns of a `ScheduleSqlRow`, of the table under the alias `s`. */
export const SCHEDULE_COLUMNS = `s.id::text, s.name, s.connection_id::text, s.connection_pin,
  s.operation, s.input, s.rows, s.mapping, s.type_id::text, s.match_field_id::text, s.schedule,
  s.owner_user_id::text, s.status, s.next_at, s.outbox_id::text, s.last_fired_at,
  s.last_import_id::text, s.last_code, s.manual_from, s.manual_count, s.version`;

const timeOf = (value: Time | null): Date | null => (value === null ? null : new Date(value));

export function toSchedule(r: ScheduleSqlRow): ImportScheduleRow {
  return {
    id: r.id,
    name: r.name,
    connectionId: r.connection_id,
    connectionPin: r.connection_pin,
    operation: r.operation,
    input: r.input,
    rows: r.rows,
    mapping: r.mapping,
    typeId: r.type_id,
    ...(r.match_field_id === null ? {} : { matchFieldId: r.match_field_id }),
    schedule: r.schedule as ImportSchedule,
    ownerUserId: r.owner_user_id,
    status: r.status,
    nextAt: timeOf(r.next_at),
    outboxId: r.outbox_id,
    lastFiredAt: timeOf(r.last_fired_at),
    lastImportId: r.last_import_id,
    lastCode: r.last_code,
    manualFrom: timeOf(r.manual_from),
    manualCount: Number(r.manual_count),
    version: Number(r.version),
  };
}

const BY_ID = `select ${SCHEDULE_COLUMNS} from tenant.import_schedules s
  where s.tenant_id = $1::uuid and s.id = $2::uuid`;

/** One schedule of the tenant, or null. */
export async function readSchedule(db: TenantDb, id: string): Promise<ImportScheduleRow | null> {
  const [row] = await db.read((tx) => tx.query<ScheduleSqlRow>(BY_ID, [tx.tenantId, id]));
  return row ? toSchedule(row) : null;
}

/**
 * The schedule with its row locked for the transaction, or null. Only for a transaction that holds
 * its firing's event already or takes no job away; every other one uses `lockSchedule` (`arm.ts`).
 */
export async function lockScheduleRow(
  tx: Pick<TenantReadTx, 'query' | 'tenantId'>,
  id: string,
): Promise<ImportScheduleRow | null> {
  const [row] = await tx.query<ScheduleSqlRow>(`${BY_ID} for update`, [tx.tenantId, id]);
  return row ? toSchedule(row) : null;
}
