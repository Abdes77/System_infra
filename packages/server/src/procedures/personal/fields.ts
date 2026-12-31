// `personal.fields` and `personal.values` (track TUP2; autobuild/SPEC.md Q47.204, docs/design/
// part-47.md sections 4 and 9): own fields and own values over the tenant API. The request path has
// checked the feature `personal.fields`; the first line of each handler asks `personalCaller` whose
// things these are and whether they may be used, and no input names a user. The rules stand in
// `../../personal/fields.ts` and in `createPersonalValues` of `@erp/records`; here their refusals
// become NOT_FOUND and VALIDATION, which hold no id, label or value of anybody else.
import type { OwnFieldOutput } from '@erp/api-contract';
import { PERSONAL_LIMITS } from '@erp/config';
import type { PersonalUser } from '@erp/db';
import { createAttributeCache, createRoleCache } from '@erp/permissions/server';
import { createPersonalValues, type RecordStore } from '@erp/records';
import { accessFor } from '../../context.ts';
import { type TenantContext, tenantContext } from '../../middleware/context.ts';
import {
  createField,
  type OwnField,
  ownFields,
  readableTypes,
  removeField,
  restoreField,
  updateField,
} from '../../personal/fields.ts';
import { personalCaller } from '../../personal/makers.ts';
import { mapped } from '../../store-errors.ts';
import { impl } from '../base.ts';

/** The fields as their owner is answered them. */
async function answered(
  store: RecordStore,
  fields: readonly OwnField[],
): Promise<OwnFieldOutput[]> {
  const readable = await readableTypes(store, fields);
  return fields.map((field) => ({
    ...field,
    usable: readable.has(field.typeId),
    removedAt: field.removedAt?.toISOString() ?? null,
  }));
}
async function one(store: RecordStore, field: OwnField): Promise<{ field: OwnFieldOutput }> {
  const [answer] = await answered(store, [field]);
  return { field: answer as OwnFieldOutput };
}

/**
 * The caller's record store with the rights of this moment. The caches are of this question alone:
 * the shared ones keep roles and attributes for up to 30 seconds.
 */
async function storeNow(t: TenantContext): Promise<RecordStore> {
  const { store } = await accessFor(
    {
      tenantId: t.tenant.id,
      user: { id: t.user.id },
      features: t.features,
      db: t.db,
      actor: t.actor,
    },
    { roles: createRoleCache(), attributes: createAttributeCache() },
  );
  return store;
}

const valuesOf = (t: TenantContext, who: PersonalUser) =>
  createPersonalValues({
    db: t.db,
    store: t.store,
    storeNow: () => storeNow(t),
    who,
    actor: t.actor,
    limits: PERSONAL_LIMITS,
  });

export const ownFieldProcedures = {
  list: impl.personal.fields.list.handler(async ({ input, context, errors }) => {
    const who = await personalCaller(context, 'read', 'fields');
    return mapped(errors, async () => {
      const { db, store } = tenantContext(context);
      return { fields: await answered(store, await db.read((tx) => ownFields(tx, who, input))) };
    });
  }),

  create: impl.personal.fields.create.handler(async ({ input, context, errors }) => {
    const who = await personalCaller(context, 'change', 'fields');
    return mapped(errors, async () => {
      const { db, store, actor } = tenantContext(context);
      const readable = (await readableTypes(store, [input])).has(input.typeId);
      return one(store, await createField(db, actor, who, input, readable));
    });
  }),

  update: impl.personal.fields.update.handler(async ({ input, context, errors }) => {
    const who = await personalCaller(context, 'change', 'fields');
    return mapped(errors, async () => {
      const { db, store, actor } = tenantContext(context);
      return one(store, await updateField(db, actor, who, input));
    });
  }),

  remove: impl.personal.fields.remove.handler(async ({ input, context, errors }) => {
    const who = await personalCaller(context, 'change', 'fields');
    return mapped(errors, async () => {
      const { db, actor } = tenantContext(context);
      await removeField(db, actor, who, input);
      return { ok: true as const };
    });
  }),

  restore: impl.personal.fields.restore.handler(async ({ input, context, errors }) => {
    const who = await personalCaller(context, 'change', 'fields');
    return mapped(errors, async () => {
      const { db, store, actor } = tenantContext(context);
      return one(store, await restoreField(db, actor, who, input));
    });
  }),
};

export const ownValueProcedures = {
  get: impl.personal.values.get.handler(async ({ input, context, errors }) => {
    const who = await personalCaller(context, 'read', 'fields');
    return mapped(errors, async () => ({
      values: await valuesOf(tenantContext(context), who).get(input.typeId, input.recordIds),
    }));
  }),

  set: impl.personal.values.set.handler(async ({ input, context, errors }) => {
    const who = await personalCaller(context, 'change', 'fields');
    return mapped(errors, async () => {
      const { typeId, recordId, values } = input;
      await valuesOf(tenantContext(context), who).set(typeId, recordId, values);
      return { ok: true as const };
    });
  }),
};
