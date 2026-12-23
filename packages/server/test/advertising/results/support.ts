// Test support of advertising results: record types and roles in the short form of the attack cases
// (`attacks/shape.json`, "Form"), the CRM template as a published configuration, and a record store
// that counts its calls.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type EffectiveConfig, effectiveConfig, type LiveObject, toSchemaView } from '@erp/config';
import type { RoleDef } from '@erp/permissions';
import type { FieldDef, RecordStore, RecordTypeDef, SchemaView } from '@erp/records';
import { templatesDir } from '../../../../../tools/seed/templates.mjs';
import type { LeadShape, ResultBinding } from '../../../src/advertising/results/binding.ts';
import { crm } from '../../schedule/support.ts';

export { crm };

// ---------- record types ----------

export interface ShortField {
  id: string;
  type: FieldDef['type'];
  live: boolean;
  options?: string[];
  targetTypeId?: string;
}
export interface ShortType {
  id: string;
  live: boolean;
  fields: ShortField[];
}

/** The types as `toSchemaView` gives them: what is not live is not there. */
export function schemaOf(types: ShortType[]): SchemaView {
  return {
    types: types
      .filter((t) => t.live)
      .map(
        (t): RecordTypeDef => ({
          id: t.id,
          key: t.id.replaceAll('-', '_'),
          storage: 'json',
          fields: t.fields
            .filter((f) => f.live)
            .map((f) => ({
              id: f.id,
              key: f.id.replaceAll('-', '_'),
              type: f.type,
              ...(f.options ? { options: f.options.map((id) => ({ id })) } : {}),
              ...(f.targetTypeId ? { targetTypeId: f.targetTypeId } : {}),
            })),
        }),
      ),
  };
}

const field = (id: string, type: FieldDef['type'], more: Partial<ShortField> = {}): ShortField => ({
  id,
  type,
  live: true,
  ...more,
});
export const email = (id: string) => field(id, 'email');
export const phone = (id: string) => field(id, 'phone');
export const money = (id: string) => field(id, 'money');
export const choice = (id: string, ...options: string[]) => field(id, 'choice', { options });
export const ref = (id: string, targetTypeId: string) => field(id, 'reference', { targetTypeId });
export const refs = (id: string, targetTypeId: string) =>
  field(id, 'multiReference', { targetTypeId });
export const type = (id: string, ...fields: ShortField[]): ShortType => ({
  id,
  live: true,
  fields,
});

export const LEAD: LeadShape = {
  typeId: 't-lead',
  emailFieldId: 'l-email',
  phoneFieldId: 'l-phone',
};
export const leadType = (...more: ShortField[]) =>
  type('t-lead', email('l-email'), phone('l-phone'), ...more);

// ---------- roles ----------

export interface ShortRole {
  id: string;
  live: boolean;
  /** Names of grants, each held. */
  grants: string[];
  /** Per type the condition of `read`: `{}` for none, `when`, or `via` with the id of a reference. */
  read: Record<string, { when?: unknown; via?: string }>;
  /** Fields the role does not see, whatever type they are of. */
  hidden: string[];
  order?: number;
}

/** A published configuration with these roles: what is not live is not there. */
export function configOf(roles: ShortRole[]): EffectiveConfig {
  const objects = roles
    .filter((r) => r.live)
    .map((r) => {
      const fields = Object.fromEntries(r.hidden.map((id) => [id, 'hidden']));
      const rules = Object.fromEntries(
        Object.entries(r.read).map(([typeId, { when, via }]) => [
          typeId,
          {
            read: {
              allow: true,
              ...(when === undefined ? {} : { when }),
              ...(via === undefined ? {} : { via: [{ field: via }] }),
            },
            fields,
          },
        ]),
      ) as RoleDef['rules'];
      const grants = Object.fromEntries(r.grants.map((g) => [g, true]));
      return {
        id: r.id,
        kind: 'role',
        key: r.id.replaceAll('-', '_'),
        rev: 1,
        body: {
          name: { en: r.id },
          grants,
          rules,
          ...(r.order === undefined ? {} : { order: r.order }),
        },
      } as LiveObject;
    });
  return { objects };
}

// ---------- the CRM template ----------

/** What `templates/crm/ads/results.json` says the rule finds, in keys. */
interface Expected {
  type: string;
  field: string;
  won: string;
  qualified: string[];
  value: string;
  way: ResultBinding['way'];
  reference: string;
  person: { type: string; email: string; phone: string };
  role: string;
}

/** The CRM template as a tenant has it published, its lead shape, and the expected binding in ids. */
export function crmTemplate() {
  const config = effectiveConfig({
    layers: [{ templateId: crm.id, version: 1, doc: crm.doc }],
    doc: { schemaVersion: crm.doc.schemaVersion, objects: [] },
  });
  const schema = toSchemaView(config);
  const typeBy = (key: string) => schema.types.find((t) => t.key === key) as RecordTypeDef;
  const idBy = (typeKey: string, key: string) =>
    (typeBy(typeKey).fields.find((f) => f.key === key) as FieldDef).id;
  const lead: LeadShape = {
    typeId: typeBy('lead').id,
    emailFieldId: idBy('lead', 'email'),
    phoneFieldId: idBy('lead', 'phone'),
  };
  const want = JSON.parse(
    readFileSync(join(templatesDir, 'crm/ads/results.json'), 'utf8'),
  ) as Expected;
  const binding: ResultBinding = {
    typeId: typeBy(want.type).id,
    fieldId: idBy(want.type, want.field),
    wonOptionId: want.won,
    qualified: { fieldId: idBy(want.type, want.field), optionIds: want.qualified },
    valueFieldId: idBy(want.type, want.value),
    way: want.way,
    referenceFieldId: idBy(want.type, want.reference),
    personTypeId: typeBy(want.person.type).id,
    emailFieldId: idBy(want.person.type, want.person.email),
    phoneFieldId: idBy(want.person.type, want.person.phone),
  };
  const roleId = config.objects.find((o) => o.kind === 'role' && o.key === want.role)?.id;
  return { config, schema, lead, binding, roleId, firmTypeId: typeBy('company').id };
}

// ---------- a record store that counts its calls ----------

/** Every method of a record store; a new one fails the type check until it stands here. */
const METHODS: Record<keyof RecordStore, true> = {
  list: true,
  get: true,
  totals: true,
  labels: true,
  getMany: true,
  create: true,
  update: true,
  remove: true,
  history: true,
  computed: true,
  recompute: true,
};
export const STORE_METHODS = Object.keys(METHODS) as (keyof RecordStore)[];

/** A store that answers its method's name and notes each call as `<method> <type id>`. */
export function countingStore(): { store: RecordStore; calls: string[] } {
  const calls: string[] = [];
  const store = Object.fromEntries(
    STORE_METHODS.map((name) => [
      name,
      async (first: string | { typeId: string }) => {
        calls.push(`${name} ${typeof first === 'string' ? first : first.typeId}`);
        return name;
      },
    ]),
  ) as unknown as RecordStore;
  return { store, calls };
}
