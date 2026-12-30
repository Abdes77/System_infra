// What track T17O brought to the CRM template (step T17OS04), by exact key, and the template as it
// was without it. The upgrade tests that build an earlier CRM out of the present one take it from
// here, so that nothing of purchasing is in either of their versions; `crm-purchasing-upgrade.test.ts`
// upgrades from the one to the other. A key the template does not have is an error, so this list
// cannot go stale unseen.
import type { ConfigDoc, ConfigObject } from '@erp/config';

export const PURCHASING_TYPES = [
  'purchase_order',
  'purchase_order_line',
  'purchase_receipt',
  'purchase_receipt_line',
] as const;
export const PURCHASING_ROLE = 'purchasing';
/** The new fields of the types that were there, as `[type, field]`. */
export const PURCHASING_FIELDS = [
  ['company', 'is_supplier'],
  ['company', 'supplier_currency'],
  ['product', 'purchase_price'],
  ['product', 'default_supplier'],
] as const;

const typeIdOf = (o: ConfigObject): string | undefined => (o.body as { typeId?: string }).typeId;

/** The ids of those objects in `doc`, fields of the four types left to their type. */
export function purchasingIds(doc: ConfigDoc) {
  const idOf = (kind: ConfigObject['kind'], key: string, typeId?: string): string => {
    const found = doc.objects.filter(
      (o) => o.kind === kind && o.key === key && (typeId === undefined || typeIdOf(o) === typeId),
    );
    if (found.length !== 1) throw new Error(`the CRM template has ${found.length} ${kind} ${key}`);
    return (found[0] as ConfigObject).id;
  };
  return {
    types: PURCHASING_TYPES.map((key) => idOf('record_type', key)),
    fields: PURCHASING_FIELDS.map(([type, key]) => idOf('field', key, idOf('record_type', type))),
    role: idOf('role', PURCHASING_ROLE),
  };
}

/**
 * `doc` without the four types and their fields, the role, the four fields, the rule of a type on
 * one of those fields, and what a role says of any of them.
 */
export function withoutPurchasing(doc: ConfigDoc): ConfigDoc {
  const { types, fields, role } = purchasingIds(doc);
  const gone = new Set([...types, ...fields, role]);
  const kept = <T>(map: Record<string, T>) =>
    Object.fromEntries(Object.entries(map).filter(([id]) => !gone.has(id)));
  const objects = doc.objects
    .filter((o) => !gone.has(o.id) && !gone.has(typeIdOf(o) ?? ''))
    .map((o): ConfigObject => {
      if (o.kind === 'record_type') {
        const { rules } = o.body as { rules?: { fieldId?: string }[] };
        if (!rules?.some((r) => gone.has(r.fieldId ?? ''))) return o;
        const left = rules.filter((r) => !gone.has(r.fieldId ?? ''));
        return { ...o, body: { ...o.body, rules: left } } as ConfigObject;
      }
      if (o.kind !== 'role') return o;
      const body = o.body as { rules: Record<string, { fields?: Record<string, string> }> };
      const rules = Object.fromEntries(
        Object.entries(kept(body.rules)).map(([id, rule]) => [
          id,
          rule.fields === undefined ? rule : { ...rule, fields: kept(rule.fields) },
        ]),
      );
      return { ...o, body: { ...o.body, rules } } as ConfigObject;
    });
  return { ...doc, objects };
}
