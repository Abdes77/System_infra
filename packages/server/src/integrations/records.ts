// Reading a record as a sync rule's role (docs/design/part-37.md section 3; autobuild/SPEC.md
// Q37.74). A rule has no member behind it: it reads with the record store of its role, built by
// `principalOf` of `../workflows/principal.ts` exactly as a workflow that runs as a role reads
// (the published configuration's live role, `buildServicePolicy([role])`, an actor with no user).
// The record store itself enforces the role's rights: hidden fields are never in a row
// (permissions.md §3.4), the read rule applies (§3.2), a type the role cannot read is nothing. A
// role the published configuration no longer holds throws `RunFailure('role_gone')`.
//
// Reuse decision (docs/DECISIONS.md, TINTS08): no system store on `systemPolicy()`; nothing here
// imports the system store of the records package.
//
// The record is found by id (`store.get`), never by a filtered `list`, which the large-list guard
// (records.md §6.13) can refuse on a big type. The rule's conditions are then evaluated in memory
// (`evaluate`, records.md §4.7) on the rule's type as the role sees it (`visibleSchema` of the
// published schema without the role's hidden fields), so a condition on a field the role hides is
// `unknown_field`: the record is not pushed.
import { type EffectiveConfig, toSchemaView } from '@erp/config';
import { ForbiddenError, type TenantDb } from '@erp/db';
import { NotFoundError, type RecordRow } from '@erp/records';
import { ExprError, evaluate } from '@erp/records/expr';
import type { SchemaView } from '@erp/records/model';
import { visibleSchema } from '../procedures/workflows.ts';
import { principalOf, publishedConfig, type RunPrincipal } from '../workflows/principal.ts';
import { hiddenFor } from '../workflows/publish-check.ts';
import type { SyncRule } from './rules.ts';

/** What of a rule the reading needs (a rule being saved has no row yet). */
export type ReadingRule = Pick<SyncRule, 'id' | 'roleId' | 'typeId' | 'conditions'>;

/** The schema view of a published configuration, computed once per configuration object. */
const schemas = new WeakMap<EffectiveConfig, SchemaView>();

/** The schema view of the tenant's published configuration; null when there is none. */
export async function publishedSchema(tenantId: string): Promise<SchemaView | null> {
  const published = await publishedConfig(tenantId);
  if (!published) return null;
  let schema = schemas.get(published.effective);
  if (!schema) {
    schema = toSchemaView(published.effective);
    schemas.set(published.effective, schema);
  }
  return schema;
}

/**
 * The principal of the rule's role, whose `store` is the record store the rule reads with and
 * whose `policy` is the role's (`buildServicePolicy`). Its actor has no user and no staff id and
 * the request id `requestId`. Throws `RunFailure('role_gone')` when the published configuration
 * holds no such role.
 */
export function ruleStore(
  db: TenantDb,
  rule: Pick<SyncRule, 'roleId'>,
  requestId: string,
): Promise<RunPrincipal> {
  return principalOf(db, { kind: 'role', userId: null, roleId: rule.roleId }, requestId);
}

/**
 * The record `recordId` of the rule's type as the rule's role reads it, when the rule's
 * conditions hold on it. Null when the record is gone, the role cannot read it (its type or its
 * read rule) or the conditions are false; null too when the conditions cannot be evaluated on
 * the type as the role sees it (a field hidden or removed since the save), logged by code only.
 * Throws `RunFailure('role_gone')` for a role that is gone.
 */
export async function readForRule(
  db: TenantDb,
  rule: ReadingRule,
  recordId: string,
  requestId: string,
): Promise<RecordRow | null> {
  const principal = await ruleStore(db, rule, requestId);
  let row: RecordRow | null;
  try {
    row = await principal.store.get(rule.typeId, recordId);
  } catch (error) {
    // A type the role cannot read (permissions.md §3.1) or a type that is gone (records.md §6.1).
    if (error instanceof ForbiddenError || error instanceof NotFoundError) return null;
    throw error;
  }
  if (!row) return null;
  if (rule.conditions === null) return row;
  const schema = await publishedSchema(db.tenantId);
  const type = schema
    ? visibleSchema(schema, hiddenFor({ policy: principal.policy })).types.find(
        (t) => t.id === rule.typeId,
      )
    : undefined;
  if (!type) return null;
  try {
    const scope = { user: { id: null }, now: new Date().toISOString() };
    return evaluate(rule.conditions, { type, row }, scope) ? row : null;
  } catch (error) {
    if (error instanceof ExprError) {
      console.warn('integrations.conditions_unusable', { ruleId: rule.id, reason: error.reason });
      return null;
    }
    throw error;
  }
}
