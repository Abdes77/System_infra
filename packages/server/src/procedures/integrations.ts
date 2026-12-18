// `integrations.rules.*`: a tenant's sync rules (autobuild/SPEC.md Q37.76, Q37.72; docs/design/
// part-37.md section 3). The request path has checked the feature `integrations.core` (else
// NOT_FOUND) and the grant `config.edit.workflows` (else FORBIDDEN; `customize` implies it) before
// a handler runs. Every read and write is of the request's tenant (`t.db`): a connection, a rule or
// a role of another tenant is simply not found.
//
// The save check (`saveCheck`) runs on every create and update, with the caller as the saver, so a
// rule can never push what its saver could not read nor run as a role wider than the saver:
//   1. the connection is the tenant's (`connection_missing`), its connector has an adapter
//      (`no_adapter`) with the rule's object (`unknown_object`), and the connector's own feature
//      key (`integrations.<vendor>`) is on (`feature_off`);
//   2. the type is in the published schema and the saver reads it (`unknown_type`, as a hidden
//      type is answered everywhere); the role is a live role of the published configuration
//      (`role_gone`) whose service policy (`buildServicePolicy`, permissions.md §2.11) reads the
//      type (`role_reads_nothing`);
//   3. the mapping (`parseMapping`, `mappingIssues`) names no field hidden from the saver or from
//      the role (`hiddenFor` over the saver's published policy and over the role's service policy):
//      such a field is `unknown_field`, exactly as one that does not exist;
//   4. the conditions are parsed (`parseExpr`) and evaluated once (`evaluate`, the record store's
//      own checker) on the type as both see it (`visibleSchema` with the same predicate), so a
//      hidden or unknown field, a type mismatch and an operator not allowed are refused with the
//      checker's reason;
//   5. the saver holds all of the role: `coverIssues` and `conditionIssues` empty, decided exactly
//      as a publish decides a workflow's service role (`run_as_exceeds`).
// The saver's rights are their own in the published configuration (`publishedHolder`, the roles
// they hold), never `ctx.policy`, which a preview header replaces; a staff actor is exempt from 5
// and sees every field, as `workflows.check` and a publish treat staff.
//
// Writes go through `commitChange` (audit actions `integrations.rule.create`, `.update`,
// `.remove`; events `integrations.rule.saved { id }` and `integrations.rule.removed { id }`),
// version checked. No answer, audit row or event holds a secret or a value of a record.
import { rolesOf } from '@erp/config';
import { holderAttributes, loadConfigInput } from '@erp/config/server';
import { commitChange, type Json, type TenantWriteTx, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { buildServicePolicy, coverIssues, grantsOf, type RoleDef } from '@erp/permissions';
import { getUserRoleIds } from '@erp/permissions/server';
import { type Expr, ExprError, evaluate, parseExpr } from '@erp/records/expr';
import { getConnector, readConnection } from '../connectors/index.ts';
import { adapterForConnector } from '../integrations/adapters/index.ts';
import {
  type MappingEntry,
  MappingError,
  mappingIssues,
  parseMapping,
} from '../integrations/mapping.ts';
import { publishedSchema } from '../integrations/records.ts';
import { readRule, type SyncEvent } from '../integrations/rules.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { publishedConfig } from '../workflows/principal.ts';
import {
  conditionIssues,
  hiddenFor,
  type PublishHolder,
  publishedHolder,
} from '../workflows/publish-check.ts';
import { impl } from './base.ts';
import { visibleSchema } from './workflows.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;
type Hidden = (typeId: string, fieldId: string) => boolean;

interface Issue {
  path: string;
  code: string;
}

/** A stale `version`, or an id that is taken on create: `CONFLICT`. */
class RuleConflictError extends Error {
  constructor(readonly reason: 'version' | 'id_taken') {
    super(`integration rule conflict: ${reason}`);
    this.name = 'RuleConflictError';
  }
}

/** No rule of this tenant has the id: `NOT_FOUND`. */
class RuleNotFoundError extends Error {
  constructor() {
    super('integration rule not found');
    this.name = 'RuleNotFoundError';
  }
}

/** The contract's error for a refusal; anything else is thrown as it is. */
function mapped(errors: unknown, error: unknown): unknown {
  const raise = errors as Raise;
  if (error instanceof ValidationError) {
    return raise.VALIDATION?.({ data: { issues: error.issues } }) ?? error;
  }
  if (error instanceof RuleConflictError) {
    return raise.CONFLICT?.({ data: { reason: error.reason } }) ?? error;
  }
  if (error instanceof RuleNotFoundError) return raise.NOT_FOUND?.() ?? error;
  return error;
}

async function guarded<T>(errors: unknown, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    throw mapped(errors, error);
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The rights of nobody: every type unreadable, every field hidden. */
const nobody = (): PublishHolder => ({ policy: { types: {} }, grants: grantsOf([]) });

/**
 * The saver's rights in the published configuration, built as `workflows.check` builds them:
 * null for a staff actor (exempt), nobody's for a request without a user.
 */
async function saverHolder(t: TenantContext): Promise<PublishHolder | null> {
  if (t.actor.staffId !== null && t.actor.staffId !== undefined) return null;
  const userId = t.actor.userId;
  if (userId === null || userId === undefined) return nobody();
  const published = await loadConfigInput(t.db.tenantId);
  const attributes = await holderAttributes(published, t.db, userId);
  return publishedHolder(
    { layers: published.layers, doc: published.doc },
    await getUserRoleIds(t.db, userId),
    userId,
    attributes,
  );
}

/** What a rule holds, as the saver gives it (create) or as it will be after an update. */
interface RuleDraft {
  connectionId: string;
  object: string;
  typeId: string;
  roleId: string;
  mapping: unknown;
  conditions: unknown;
}

/** What the save check passed: the ids as stored, the parsed mapping and conditions. */
interface CheckedRule {
  connectionId: string;
  typeId: string;
  roleId: string;
  mapping: MappingEntry[];
  conditions: Expr | null;
}

/** The save check of a rule (see the head of this file); throws `ValidationError` with every issue. */
async function saveCheck(t: TenantContext, draft: RuleDraft): Promise<CheckedRule> {
  const issues: Issue[] = [];

  // 1. The connection, its adapter and object, and the vendor's feature key.
  const connection = await readConnection(t.db, draft.connectionId);
  const adapter = connection === null ? undefined : adapterForConnector(connection.connector);
  if (connection === null) {
    issues.push({ path: 'connectionId', code: 'connection_missing' });
  } else {
    const connector = getConnector(connection.connector);
    if (adapter === undefined) issues.push({ path: 'connectionId', code: 'no_adapter' });
    else if (!adapter.objects.some((o) => o.key === draft.object)) {
      issues.push({ path: 'object', code: 'unknown_object' });
    }
    if (connector === undefined || !t.features.includes(connector.feature)) {
      issues.push({ path: 'connectionId', code: 'feature_off' });
    }
  }

  // 2. The type and the role, of the published configuration.
  const [published, schema, holder] = await Promise.all([
    publishedConfig(t.db.tenantId),
    publishedSchema(t.db.tenantId),
    saverHolder(t),
  ]);
  const saverHidden: Hidden = holder === null ? () => false : hiddenFor(holder);
  const type = schema?.types.find((ty) => ty.id === draft.typeId);
  const typeReadable = type !== undefined && !saverHidden(type.id, '');
  if (!typeReadable) issues.push({ path: 'typeId', code: 'unknown_type' });
  const role: RoleDef | undefined =
    published === null ? undefined : rolesOf(published.effective, [draft.roleId])[0];
  let roleHidden: Hidden = () => true;
  if (role === undefined) {
    issues.push({ path: 'roleId', code: 'role_gone' });
  } else {
    roleHidden = hiddenFor({ policy: buildServicePolicy([role]) });
    if (typeReadable && roleHidden(type.id, '')) {
      issues.push({ path: 'roleId', code: 'role_reads_nothing' });
    }
  }
  const hidden: Hidden = (typeId, fieldId) =>
    saverHidden(typeId, fieldId) || roleHidden(typeId, fieldId);
  // The fields of the mapping and the conditions are judged only on a type both read: else every
  // field would be refused for the reason already given.
  const fieldsJudged = typeReadable && !hidden(type.id, '');

  // 3. The mapping: its shape, then its fields as both the saver and the role see them.
  let mapping: MappingEntry[] = [];
  try {
    mapping = parseMapping(draft.mapping);
  } catch (error) {
    if (!(error instanceof MappingError)) throw error;
    issues.push(...error.issues.map((i) => ({ path: `mapping.${i.path}`, code: i.code })));
  }
  const objectKnown = adapter?.objects.some((o) => o.key === draft.object) === true;
  if (fieldsJudged && adapter !== undefined && objectKnown) {
    for (const i of mappingIssues({ type, adapter, object: draft.object, mapping, hidden })) {
      issues.push({ path: `mapping.${i.path}`, code: i.code });
    }
  }

  // 4. The conditions: the record store's own checker, on the type as both see it.
  let conditions: Expr | null = null;
  if (draft.conditions !== null && draft.conditions !== undefined) {
    try {
      conditions = parseExpr(draft.conditions);
      if (fieldsJudged && schema !== null) {
        const visibleType = visibleSchema(schema, hidden).types.find((ty) => ty.id === type.id);
        if (visibleType === undefined) throw new ExprError('unknown_field');
        const scope = { user: { id: null }, now: new Date().toISOString() };
        evaluate(conditions, { type: visibleType, row: { values: {} } }, scope);
      }
    } catch (error) {
      if (!(error instanceof ExprError)) throw error;
      issues.push({ path: 'conditions', code: error.reason });
    }
  }

  // 5. The saver holds all of the role, as a publish decides a workflow's service role.
  if (role !== undefined && holder !== null) {
    const exceeds = [...coverIssues(holder, role), ...conditionIssues(holder, role)];
    if (exceeds.length > 0) issues.push({ path: 'roleId', code: 'run_as_exceeds' });
  }

  if (issues.length > 0 || connection === null || type === undefined || role === undefined) {
    throw new ValidationError(issues);
  }
  return { connectionId: connection.id, typeId: type.id, roleId: role.id, mapping, conditions };
}

/** The events of a rule, each once, in the order `created`, `updated`. */
const eventsOf = (events: readonly SyncEvent[]): SyncEvent[] =>
  (['created', 'updated'] as const).filter((e) => events.includes(e));

/** The row of `id` locked for the write, at `version`; else `NOT_FOUND` or `CONFLICT`. */
async function lockAt(tx: TenantWriteTx, id: string, version: number): Promise<void> {
  const [row] = await tx.query<{ version: number }>(
    'select version from tenant.integration_sync_rules where id = $1::uuid for update',
    [id],
  );
  if (row === undefined) throw new RuleNotFoundError();
  if (row.version !== version) throw new RuleConflictError('version');
}

interface ListRow {
  [column: string]: unknown;
  id: string;
  name: string;
  connection_id: string;
  object: string;
  type_id: string;
  events: string[];
  role_id: string;
  mapping: unknown;
  min_conditions: unknown;
  active: boolean;
  version: number;
  updated_at: Date;
}

/** What an audit row keeps of a rule: ids, names of targets and flags; never a value. */
const auditOf = (rule: {
  connectionId: string;
  object: string;
  typeId: string;
  roleId: string;
  events: SyncEvent[];
  mapping: MappingEntry[];
  conditions: Expr | null;
  active: boolean;
}): Record<string, Json> => ({
  connectionId: rule.connectionId,
  object: rule.object,
  typeId: rule.typeId,
  roleId: rule.roleId,
  events: rule.events,
  targets: rule.mapping.map((m) => m.target),
  conditions: rule.conditions !== null,
  active: rule.active,
});

export const integrations = {
  rules: {
    list: impl.integrations.rules.list.handler(async ({ context }) => {
      const t = tenantContext(context);
      const rows = await t.db.read((tx) =>
        tx.query<ListRow>(
          `select id::text, name, connection_id::text, object, type_id::text, events,
                  role_id::text, mapping, min_conditions, active, version, updated_at
             from tenant.integration_sync_rules order by created_at, id`,
        ),
      );
      const items = [];
      for (const row of rows) {
        // A row the save check did not write and that no longer parses is no rule (rules.ts).
        let mapping: MappingEntry[];
        let conditions: Expr | null;
        try {
          mapping = parseMapping(row.mapping);
          conditions = row.min_conditions === null ? null : parseExpr(row.min_conditions);
        } catch {
          console.warn('integrations.rule_unreadable', { ruleId: row.id });
          continue;
        }
        items.push({
          id: row.id,
          name: row.name,
          connectionId: row.connection_id,
          object: row.object,
          typeId: row.type_id,
          events: eventsOf(row.events as SyncEvent[]),
          roleId: row.role_id,
          mapping: mapping.map((m) => ({ ...m })),
          conditions: conditions as unknown as Record<string, Json> | null,
          active: row.active,
          version: row.version,
          updatedAt: row.updated_at.toISOString(),
        });
      }
      return { items };
    }),

    create: impl.integrations.rules.create.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        const id = (input.id ?? newId()).toLowerCase();
        if (!UUID.test(id)) throw new ValidationError([{ path: 'id', code: 'invalid' }]);
        const checked = await saveCheck(t, {
          connectionId: input.connectionId,
          object: input.object,
          typeId: input.typeId,
          roleId: input.roleId,
          mapping: input.mapping,
          conditions: input.conditions ?? null,
        });
        const rule = {
          ...checked,
          object: input.object,
          events: eventsOf(input.events),
          active: input.active ?? true,
        };
        return commitChange(t.db, {
          actor: t.actor,
          action: 'integrations.rule.create',
          object: { kind: 'integration_rule', id },
          authorize: async () => {},
          validate: async (tx) => {
            const taken = await tx.query(
              'select 1 from tenant.integration_sync_rules where id = $1::uuid',
              [id],
            );
            if (taken.length > 0) throw new RuleConflictError('id_taken');
          },
          apply: async (tx) => {
            try {
              await tx.query(
                `insert into tenant.integration_sync_rules (tenant_id, id, name, connection_id,
                   object, type_id, events, role_id, mapping, min_conditions, active, created_by)
                 values ($1::uuid, $2::uuid, $3, $4::uuid, $5, $6::uuid, $7::text[], $8::uuid,
                   $9::jsonb, $10::jsonb, $11, $12::uuid)`,
                [
                  tx.tenantId,
                  id,
                  input.name,
                  rule.connectionId,
                  rule.object,
                  rule.typeId,
                  rule.events,
                  rule.roleId,
                  JSON.stringify(rule.mapping),
                  rule.conditions === null ? null : JSON.stringify(rule.conditions),
                  rule.active,
                  t.actor.userId ?? null,
                ],
              );
            } catch (error) {
              if ((error as { code?: unknown } | null)?.code === '23505') {
                throw new RuleConflictError('id_taken');
              }
              throw error;
            }
            return { id, version: 1 };
          },
          audit: () => auditOf(rule),
          events: () => [{ topic: 'integrations.rule.saved', payload: { id } }],
        });
      });
    }),

    update: impl.integrations.rules.update.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        const current = await readRule(t.db, input.id);
        if (current === null) throw new RuleNotFoundError();
        if (current.version !== input.version) throw new RuleConflictError('version');
        const id = current.id;
        // The connection, the object and the type stay the rule's own: they are not in the input.
        const checked = await saveCheck(t, {
          connectionId: current.connectionId,
          object: current.object,
          typeId: current.typeId,
          roleId: input.roleId ?? current.roleId,
          mapping: input.mapping ?? current.mapping,
          conditions: input.conditions === undefined ? current.conditions : input.conditions,
        });
        const rule = {
          ...checked,
          object: current.object,
          name: input.name ?? current.name,
          events: eventsOf(input.events ?? current.events),
          active: input.active ?? current.active,
        };
        return commitChange(t.db, {
          actor: t.actor,
          action: 'integrations.rule.update',
          object: { kind: 'integration_rule', id },
          authorize: async () => {},
          validate: (tx) => lockAt(tx, id, input.version),
          apply: async (tx) => {
            const [row] = await tx.query<{ version: number }>(
              `update tenant.integration_sync_rules
                  set name = $2, events = $3::text[], role_id = $4::uuid, mapping = $5::jsonb,
                      min_conditions = $6::jsonb, active = $7, created_by = $8::uuid,
                      version = version + 1, updated_at = now()
                where id = $1::uuid and version = $9
                returning version`,
              [
                id,
                rule.name,
                rule.events,
                rule.roleId,
                JSON.stringify(rule.mapping),
                rule.conditions === null ? null : JSON.stringify(rule.conditions),
                rule.active,
                t.actor.userId ?? null,
                input.version,
              ],
            );
            if (row === undefined) throw new RuleConflictError('version');
            return { version: row.version };
          },
          audit: () => auditOf(rule),
          events: () => [{ topic: 'integrations.rule.saved', payload: { id } }],
        });
      });
    }),

    remove: impl.integrations.rules.remove.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        if (!UUID.test(input.id)) throw new RuleNotFoundError();
        const id = input.id.toLowerCase();
        await commitChange(t.db, {
          actor: t.actor,
          action: 'integrations.rule.remove',
          object: { kind: 'integration_rule', id },
          authorize: async () => {},
          validate: (tx) => lockAt(tx, id, input.version),
          apply: async (tx) => {
            // The journal rows of the rule stay: they are its history.
            const [gone] = await tx.query<{ connection_id: string; type_id: string }>(
              `delete from tenant.integration_sync_rules where id = $1::uuid and version = $2
               returning connection_id::text, type_id::text`,
              [id, input.version],
            );
            if (gone === undefined) throw new RuleConflictError('version');
            return gone;
          },
          audit: (gone) => ({ connectionId: gone.connection_id, typeId: gone.type_id }),
          events: () => [{ topic: 'integrations.rule.removed', payload: { id } }],
        });
        return { ok: true as const };
      });
    }),
  },
};
