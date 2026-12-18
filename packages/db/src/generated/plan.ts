// Plans and names of generated tables (design docs/design/part-33.md 2.2 to 2.4, 4.1).
// A plan holds ids and enumerated kinds only; every name derives from ids, so no tenant text can
// become an identifier. `parseTypeTablePlan` is the input gate of the path from data to SQL.
import { createHash } from 'node:crypto';
import { z } from 'zod';

/** The typed-column kinds of docs/contracts/records.md 2.1 (`@erp/db` does not import records). */
export const COLUMN_KINDS = [
  'text',
  'numeric',
  'money',
  'date',
  'timestamptz',
  'boolean',
  'jsonb',
  'uuid',
] as const;
export type ColumnKind = (typeof COLUMN_KINDS)[number];

/** A generated table's name in schema `tenant`: `rt_m_` and 40 lower-case hex digits. */
export const GENERATED_TABLE_PATTERN = /^rt_m_[0-9a-f]{40}$/;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type GeneratedPlanErrorCode = 'generated_plan_invalid' | 'generated_id_invalid';

/** A refusal of a plan or an id; its message never holds a value of the input. */
export class GeneratedPlanError extends Error {
  readonly code: GeneratedPlanErrorCode;
  constructor(code: GeneratedPlanErrorCode, message: string) {
    super(message);
    this.name = 'GeneratedPlanError';
    this.code = code;
  }
}

const uuid = z.string().regex(UUID);

const columnSchema = z
  .strictObject({
    fieldId: uuid,
    kind: z.enum(COLUMN_KINDS),
    text: z.boolean(),
    indexed: z.boolean(),
  })
  .refine((column) => !column.text || column.kind === 'text', {
    message: 'text index only on a text column',
    path: ['text'],
  });

export const MAX_PLAN_COLUMNS = 400;

export const typeTablePlanSchema = z
  .strictObject({
    v: z.literal(1),
    typeId: uuid,
    columns: z.array(columnSchema).max(MAX_PLAN_COLUMNS),
  })
  .refine(
    (plan) => new Set(plan.columns.map((column) => column.fieldId)).size === plan.columns.length,
    {
      message: 'field ids must be distinct',
      path: ['columns'],
    },
  );

export type TypeTablePlan = z.infer<typeof typeTablePlanSchema>;

/** Validates a plan; throws `GeneratedPlanError` (no input value in the message) on a refusal. */
export function parseTypeTablePlan(input: unknown): TypeTablePlan {
  const result = typeTablePlanSchema.safeParse(input);
  if (result.success) return result.data;
  // Only the zod issue code and the path of known members and indexes are named, never a value.
  const issue = result.error.issues[0];
  const where = (issue?.path ?? [])
    .map((part) => (typeof part === 'number' ? `[${part}]` : String(part)))
    .join('.');
  throw new GeneratedPlanError(
    'generated_plan_invalid',
    `plan refused (${issue?.code ?? 'invalid'}${where ? ` at ${where}` : ''})`,
  );
}

function checkedId(id: unknown, what: string): string {
  if (typeof id !== 'string' || !UUID.test(id)) {
    throw new GeneratedPlanError('generated_id_invalid', `${what} is not a lower-case uuid`);
  }
  return id;
}

/** `rt_m_` and the first 40 hex digits of sha256 of `<tenant id>:<type id>` (45 characters). */
export function generatedTableName(tenantId: string, typeId: string): string {
  const tenant = checkedId(tenantId, 'tenant id');
  const type = checkedId(typeId, 'type id');
  const digest = createHash('sha256').update(`${tenant}:${type}`).digest('hex');
  return `rt_m_${digest.slice(0, 40)}`;
}

/** `f_` and the 32 hex digits of a field id (34 characters). */
export function fieldColumn(fieldId: string): string {
  return `f_${checkedId(fieldId, 'field id').replaceAll('-', '')}`;
}

/** sha256 hex of the plan's canonical JSON (fixed key order), for the table comment (2.5). */
export function planHash(plan: TypeTablePlan): string {
  const checked = parseTypeTablePlan(plan);
  const canonical = JSON.stringify({
    v: checked.v,
    typeId: checked.typeId,
    columns: checked.columns.map((column) => ({
      fieldId: column.fieldId,
      kind: column.kind,
      text: column.text,
      indexed: column.indexed,
    })),
  });
  return createHash('sha256').update(canonical).digest('hex');
}
