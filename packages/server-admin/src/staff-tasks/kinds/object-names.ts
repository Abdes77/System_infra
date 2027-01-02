// The staff task `tenants.objectNames` (T12HS11): the names of the objects of a tenant's configuration that
// the staff pages show by their ids (a refused rollback, the notices of an upgrade, the report of a restore).
// They come from the draft over its template layers, or from the published version where no draft is open. An
// id that stands for no object there is left out, and so is one without a name; nothing else of the
// configuration is answered.
import { ConfigConflictError, effectiveConfig } from '@erp/config';
import { loadConfigInput } from '@erp/config/server';
import { registerStaffTaskKind } from '../kinds.ts';
import { knownTenant, loggedTenant } from './tenant.ts';

type Words = Record<string, string>;
export interface ObjectNames {
  names: Record<string, { name: Words; pluralName?: Words }>;
}

/** A text by language; undefined for anything else, and where no language has a word. */
function wordsOf(value: unknown): Words | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const words = Object.values(value);
  return words.every((word) => typeof word === 'string') && words.some((word) => word !== '')
    ? (value as Words)
    : undefined;
}

async function namesOf(tenantId: string, ids: readonly string[]): Promise<ObjectNames> {
  const names: ObjectNames['names'] = {};
  const asked = new Set(ids);
  try {
    const loaded = await loadConfigInput(tenantId, { preview: { stack: 'full', readOnly: true } });
    for (const { id, body } of effectiveConfig(loaded).objects) {
      if (!asked.has(id)) continue;
      const of = body as Partial<Record<'name' | 'pluralName' | 'title' | 'label', unknown>>;
      const name = wordsOf(of.name) ?? wordsOf(of.title) ?? wordsOf(of.label);
      const pluralName = wordsOf(of.pluralName);
      if (name) names[id] = { name, ...(pluralName ? { pluralName } : {}) };
    }
  } catch (error) {
    // A workspace that has no configuration yet has no object either.
    if (!(error instanceof ConfigConflictError)) throw error;
  }
  return { names };
}

registerStaffTaskKind<{ tenantId: string; ids: string[] }, ObjectNames>({
  name: 'tenants.objectNames',
  permission: 'config.edit',
  access: 'config_read',
  mode: 'read',
  tenantOf: knownTenant,
  run: async ({ ids }, context) => ({ output: await namesOf(loggedTenant(context), ids) }),
});
