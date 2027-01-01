// Which record type is a lead, for what strangers send to a website (track TWS8, autobuild/SPEC.md
// Q45.805). The workspace's own setting `sites` / `binding` holds the ids; without one the type is
// found by its keys in the published configuration, as every module of ours finds its types
// (`../../binding/by-keys.ts`), at every read: nothing is stored. Only ids leave this file.
import type { TenantDb } from '@erp/db';
import type { SchemaView } from '@erp/records';
import { resolveSetting } from '@erp/settings-registry';
import {
  type BindingSpec,
  type Bindings,
  resolveByKeys,
  staleKeysByKeys,
  withoutGoneOptionalByKeys,
} from '../../binding/by-keys.ts';
import { readTenantValues } from '../../settings-module/store.ts';
import { SITES_MODULE, type SiteBinding, siteBinding } from '../settings.ts';

/** The ids of the type and of its fields; `assignee` null: the type has no such field. */
export interface EntryBinding {
  typeId: string;
  name: string;
  email: string;
  phone: string;
  assignee: string | null;
}

const SPEC: BindingSpec<'lead', 'site_entries'> = {
  typeKeys: ['lead'],
  rules: {
    lead: {
      name: { type: 'text' },
      email: { type: 'email' },
      phone: { type: 'phone' },
      assignee: { type: 'user', optional: true },
    },
  },
  prefix: 'site_entries',
};

function bindingOf(bindings: Bindings<'lead'>): EntryBinding {
  const { typeId, fields } = bindings.lead;
  return {
    typeId,
    name: fields.name as string,
    email: fields.email as string,
    phone: fields.phone as string,
    assignee: fields.assignee ?? null,
  };
}

/** The set ids as the checks of `by-keys.ts` take them: a UUID stands in lower case in a schema. */
function setBindings({ lead }: NonNullable<SiteBinding>): Bindings<'lead'> {
  const fields: Record<string, string> = {
    name: lead.name.toLowerCase(),
    email: lead.email.toLowerCase(),
    phone: lead.phone.toLowerCase(),
  };
  if (lead.assignee !== null) fields.assignee = lead.assignee.toLowerCase();
  return { lead: { typeId: lead.typeId.toLowerCase(), fields } };
}

/**
 * The binding that holds in `schema`, the published one, or null: nothing is found by the keys, or
 * the ids the workspace set no longer fit. A set value that does not fit is never replaced by what
 * the keys would find: the workspace said where its leads go. A field for the responsible person
 * that is gone is left out.
 */
export async function readEntryBinding(
  db: TenantDb,
  schema: SchemaView,
): Promise<EntryBinding | null> {
  const rows = await readTenantValues(db, SITES_MODULE);
  const { setting, issues } = resolveSetting(siteBinding, {
    tenant: rows.filter(({ key }) => key === siteBinding.key),
  });
  if (issues.length > 0) return null;
  if (setting.value === null) {
    const { bindings } = resolveByKeys(SPEC, schema);
    return bindings === null ? null : bindingOf(bindings);
  }
  const bindings = setBindings(setting.value);
  if (staleKeysByKeys(SPEC, bindings, schema).length > 0) return null;
  return bindingOf(withoutGoneOptionalByKeys(SPEC, bindings, schema));
}
