// The set-up of a file whose cases publish nothing: every job of theirs reads the published
// configuration and the stored bindings and checks them anew, several times in one run, which is not
// what such a file tests.
type ByKeys = typeof import('../../src/binding/by-keys.ts');
type Read = ByKeys['readByKeys'];

/**
 * For `vi.mock` of `binding/by-keys.ts`: the published configuration of a tenant is read once.
 * `bindings`: each binding it has too, in a file no case of which takes one away.
 */
export function publishedOnce(real: ByKeys, { bindings = false } = {}): ByKeys {
  const schemas = new Map<string, ReturnType<ByKeys['publishedSchema']>>();
  const publishedSchema: ByKeys['publishedSchema'] = (tenantId) => {
    const schema = schemas.get(tenantId) ?? real.publishedSchema(tenantId);
    schemas.set(tenantId, schema);
    return schema;
  };
  const bound = new Map<string, unknown>();
  const readByKeys = (async (spec, settings, db, schema) => {
    const key = `${db.tenantId} ${spec.prefix}`;
    const known = bound.get(key);
    if (known !== undefined) return known;
    const view = schema ?? (await publishedSchema(db.tenantId));
    const state = await real.readByKeys(spec, settings, db, view);
    if (bindings && state.bindings !== null) bound.set(key, state);
    return state;
  }) as Read;
  return { ...real, publishedSchema, readByKeys };
}
