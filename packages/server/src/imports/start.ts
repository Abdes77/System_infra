// The start and the cancel of an import as functions of server code (docs/design/part-09.md 2.43,
// 2.44, track T09F; moved out of `records.importStart` and `importCancel`, which call them). A
// caller with parsed rows prepares the import with a person's rights (`prepareImport`: every
// refusal, nothing written), asks the quota `records.count` for `creates` itself, and then writes
// it in its own commit (`writeImport`) together with the event of the job `records.import`
// (`jobEvent(RECORDS_IMPORT_JOB, { importId })`), which writes the rows as that person.
import { fairUseOf } from '@erp/config';
import { ForbiddenError, type TenantWriteTx, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { type FieldDef, NotFoundError, type RecordStore } from '@erp/records';
import type { AccessPolicy, SchemaView } from '@erp/records/model';
import { quotaLimit } from '../limits/quota.ts';
import {
  IMPORT_CHUNK_ROWS,
  IMPORT_MAX_ERRORS,
  type ImportMode,
  isBlankRow,
  matchFieldOf,
  mayImport,
  policyOf,
  readHeader,
  rowsToCreate,
} from '../procedures/csv-import.ts';

/** The rights an import is judged with: those of the person it will write as. */
export interface ImportRights {
  store: RecordStore;
  schema: SchemaView;
  policy: AccessPolicy;
}

export interface ImportRequest {
  typeId: string;
  mode: ImportMode;
  /** The field keys (`id` for the record id), as the header row of a file. */
  header: string[];
  /** The data rows, as the cells of a file. */
  body: string[][];
  /** Mode `upsert` only: the field a row's record is found by, instead of its id. */
  matchFieldId?: string;
}

/** An import that may start; `creates` is what it asks of the quota `records.count`. */
export interface PreparedImport {
  typeId: string;
  mode: ImportMode;
  header: string[];
  body: string[][];
  matchFieldId: string | null;
  creates: number;
}

const refuse = (path: string, code: string) => new ValidationError([{ path, code }]);

/**
 * Judges an import with the rights given: the type, the right to write it, the number of rows, the
 * header, the match field, in that order, with the errors of `records.importStart` (a refused
 * match field is `{ path: 'matchFieldId', code }`). Nothing is written. With a match field
 * `creates` is looked up only when the tenant has a quota of records; else it is the rows that are
 * not blank, as nothing asks.
 */
export async function prepareImport(
  rights: ImportRights,
  limits: Readonly<Record<string, number>>,
  r: ImportRequest,
): Promise<PreparedImport> {
  const { typeId, mode, header, body } = r;
  const type = rights.schema.types.find((t) => t.id === typeId);
  if (!type) throw new NotFoundError();
  const rule = policyOf(rights.policy, type.id);
  if (!mayImport(rule, mode)) throw new ForbiddenError();
  if (body.length > fairUseOf(limits).importRows) throw refuse('csv', 'too_many_rows');
  const { columns, errors } = readHeader(type, rule, header);
  if (errors.length > 0) {
    // At most the errors `importCsv` answers with: a header of millions of bad columns must not
    // become an answer of millions of issues.
    throw new ValidationError(
      errors
        .slice(0, IMPORT_MAX_ERRORS)
        .map((e) => ({ path: `csv.header.${e.field ?? ''}`, code: e.message })),
    );
  }
  let match: FieldDef | undefined;
  if (r.matchFieldId !== undefined) {
    const found =
      mode === 'upsert'
        ? matchFieldOf(type, rule, columns, r.matchFieldId)
        : { code: 'match_unusable' };
    if ('code' in found) throw refuse('matchFieldId', found.code);
    match = found.field;
  }
  const creates =
    match && quotaLimit(limits, 'records.count') === null
      ? body.filter((cells) => !isBlankRow(cells)).length
      : await rowsToCreate(rights.store, type.id, mode, columns, body, match);
  return { typeId: type.id, mode, header, body, matchFieldId: match?.id ?? null, creates };
}

/**
 * Writes the row of `tenant.imports` and its rows in chunks of `IMPORT_CHUNK_ROWS`, each row with
 * the command id its write will claim, so the job writes it exactly once. The caller queues
 * `RECORDS_IMPORT_JOB` with the import's id in the same commit. `createdBy` is the person whose
 * rights the job writes with; `staffId` the staff member of the support session that started it,
 * when one did, which the job writes beside the person as that session's requests do.
 */
export async function writeImport(
  tx: TenantWriteTx,
  p: PreparedImport,
  by: { importId: string; createdBy: string; staffId?: string | null; scheduleId?: string },
): Promise<void> {
  await tx.query(
    `insert into tenant.imports (tenant_id, id, type_id, mode, header, rows, created_by,
                                 match_field_id, schedule_id, started_by_staff)
     values ($1::uuid, $2::uuid, $3::uuid, $4, $5::jsonb, $6, $7::uuid, $8::uuid, $9::uuid,
             $10::uuid)`,
    [
      tx.tenantId,
      by.importId,
      p.typeId,
      p.mode,
      JSON.stringify(p.header),
      p.body.length,
      by.createdBy,
      p.matchFieldId,
      by.scheduleId ?? null,
      by.staffId ?? null,
    ],
  );
  const lines = p.body.map((cells) => ({ commandId: newId(), cells }));
  for (let seq = 0; seq * IMPORT_CHUNK_ROWS < lines.length; seq += 1) {
    const first = seq * IMPORT_CHUNK_ROWS;
    await tx.query(
      `insert into tenant.import_chunks (tenant_id, import_id, seq, first_row, lines)
       values ($1::uuid, $2::uuid, $3, $4, $5::jsonb)`,
      [
        tx.tenantId,
        by.importId,
        seq,
        first,
        JSON.stringify(lines.slice(first, first + IMPORT_CHUNK_ROWS)),
      ],
    );
  }
}

/**
 * Sets an unfinished import `cancelled` and deletes its chunks, which hold the file's cells
 * (personal data). False, and nothing changed, when it was finished or there is none. Whose import
 * it is, is for the caller to know.
 */
export async function cancelImport(tx: TenantWriteTx, importId: string): Promise<boolean> {
  const cancelled = await tx.query(
    `update tenant.imports set status = 'cancelled', finished_at = now()
      where tenant_id = $1::uuid and id = $2::uuid and status in ('queued', 'running')
      returning id`,
    [tx.tenantId, importId],
  );
  if (cancelled.length === 0) return false;
  await tx.query(
    'delete from tenant.import_chunks where tenant_id = $1::uuid and import_id = $2::uuid',
    [tx.tenantId, importId],
  );
  return true;
}
