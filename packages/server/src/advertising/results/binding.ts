// Which record type is a sale, which of its options means good and which won, and how its person is
// found (autobuild/SPEC.md Q41.1703), said from the tenant's published record types alone. Pure.
//
// The type is found by its shape: no type is known here by its name or key. Only the words of the
// wire (`won`, `qualified`, `lost`) are, as ids of options. Where two answers fit nothing is guessed:
// `findSale` says why and staff name the binding. A binding holds ids only, so a new label or key
// changes nothing, and `bindingFits` says before a run whether each id is still what it was.
import type { FieldDef, FieldTypeKey, RecordTypeDef, SchemaView } from '@erp/records';

/**
 * How the person of a sale is found: the sale is a lead itself, refers to one, refers to a record
 * with an e-mail field, or has an e-mail field of its own. The first that fits is taken.
 */
export type PersonWay = 'self' | 'lead' | 'person' | 'own';

/** The tenant's lead type with the fields a lead's e-mail and phone stand in. */
export interface LeadShape {
  typeId: string;
  emailFieldId: string | null;
  phoneFieldId: string | null;
}

/** The rule of one tenant. Ids only. */
export interface ResultBinding {
  /** The type whose records are sales. */
  typeId: string;
  /** Its choice field, and the option of it that means won. */
  fieldId: string;
  wonOptionId: string;
  /** The options that mean a good lead; null: this tenant has no rule for `qualified`. */
  qualified: { fieldId: string; optionIds: string[] } | null;
  valueFieldId: string | null;
  way: PersonWay;
  /** The reference to the person; null for `self` and `own`. */
  referenceFieldId: string | null;
  /** The type of the person for the way `person`; null for the others (the lead or the sale type). */
  personTypeId: string | null;
  /** Fields of the record the way leads to. For `self` and `lead` those of the `LeadShape`. */
  emailFieldId: string | null;
  phoneFieldId: string | null;
}

/** Why `findSale` names no binding. */
export type SaleIssue =
  | 'lead_type_gone'
  | 'no_sale_type'
  | 'two_sale_types'
  | 'two_won_fields'
  | 'two_value_fields'
  | 'two_references'
  | 'two_email_fields';

const WON = 'won';
const QUALIFIED = 'qualified';
const LOST = 'lost';

/** What a way gives the binding. */
type Person = Pick<
  ResultBinding,
  'way' | 'referenceFieldId' | 'personTypeId' | 'emailFieldId' | 'phoneFieldId'
>;

const typeOf = (schema: SchemaView, id: string | null) => schema.types.find((t) => t.id === id);
const fieldsOf = (type: RecordTypeDef, kind: FieldTypeKey) =>
  type.fields.filter((f) => f.type === kind);
const hasOption = (field: FieldDef, id: string) => (field.options ?? []).some((o) => o.id === id);

/** `id` is null, or a field of `type` with the field type `kind`. */
const isFieldOrNull = (type: RecordTypeDef, id: string | null, kind: FieldTypeKey) =>
  id === null || type.fields.some((f) => f.id === id && f.type === kind);

/** The lead type is live and has the fields the shape names. */
function leadFits(schema: SchemaView, lead: LeadShape): boolean {
  const type = typeOf(schema, lead.typeId);
  return (
    type !== undefined &&
    isFieldOrNull(type, lead.emailFieldId, 'email') &&
    isFieldOrNull(type, lead.phoneFieldId, 'phone')
  );
}

/**
 * The one of two types that itself refers to the other (a person belongs to a firm, not the firm to
 * a person); null when neither does, when it is one type twice, or when the other refers back,
 * also with a field of many references.
 */
function belonging(a: RecordTypeDef, b: RecordTypeDef): RecordTypeDef | null {
  const refers = (from: RecordTypeDef, to: RecordTypeDef) =>
    fieldsOf(from, 'reference').some((f) => f.targetTypeId === to.id);
  const refersAtAll = (from: RecordTypeDef, to: RecordTypeDef) =>
    refers(from, to) || fieldsOf(from, 'multiReference').some((f) => f.targetTypeId === to.id);
  if (a.id === b.id) return null;
  if (refers(a, b) && !refersAtAll(b, a)) return a;
  if (refers(b, a) && !refersAtAll(a, b)) return b;
  return null;
}

/** The e-mail and phone field of a type that is known to have an e-mail field. */
function reachOf(
  type: RecordTypeDef,
): Pick<Person, 'emailFieldId' | 'phoneFieldId'> | 'two_email_fields' {
  const [email, ...others] = fieldsOf(type, 'email');
  if (email === undefined || others.length > 0) return 'two_email_fields';
  // A phone is only an extra: with two of them none is taken, and the e-mail still finds the person.
  const phones = fieldsOf(type, 'phone');
  const phoneFieldId = phones.length === 1 ? (phones[0] as FieldDef).id : null;
  return { emailFieldId: email.id, phoneFieldId };
}

/** The first way from `type` to its person, an issue when that way is a tie, null without a way. */
function personOf(
  schema: SchemaView,
  lead: LeadShape,
  type: RecordTypeDef,
): Person | SaleIssue | null {
  const { emailFieldId, phoneFieldId } = lead;
  if (type.id === lead.typeId) {
    return { way: 'self', referenceFieldId: null, personTypeId: null, emailFieldId, phoneFieldId };
  }

  const references = fieldsOf(type, 'reference');
  const [toLead, ...moreToLead] = references.filter((f) => f.targetTypeId === lead.typeId);
  if (toLead !== undefined) {
    if (moreToLead.length > 0) return 'two_references';
    const referenceFieldId = toLead.id;
    return { way: 'lead', referenceFieldId, personTypeId: null, emailFieldId, phoneFieldId };
  }

  const toPersons = references.flatMap((field) => {
    // A sale that refers to another sale (a renewal, a part of a larger one) names no person by it.
    const target =
      field.targetTypeId === type.id ? undefined : typeOf(schema, field.targetTypeId ?? null);
    return target && fieldsOf(target, 'email').length > 0 ? [{ field, target }] : [];
  });
  const [first, second, ...rest] = toPersons;
  if (first !== undefined) {
    let taken = first;
    if (second !== undefined) {
      const owner = rest.length === 0 ? belonging(first.target, second.target) : null;
      if (owner === null) return 'two_references';
      taken = owner === first.target ? first : second;
    }
    const reach = reachOf(taken.target);
    if (typeof reach === 'string') return reach;
    return {
      way: 'person',
      referenceFieldId: taken.field.id,
      personTypeId: taken.target.id,
      ...reach,
    };
  }

  if (fieldsOf(type, 'email').length === 0) return null;
  const reach = reachOf(type);
  if (typeof reach === 'string') return reach;
  return { way: 'own', referenceFieldId: null, personTypeId: null, ...reach };
}

/**
 * The options from `qualified` up to `won`, without `lost`. What stands after `won` can mean
 * anything, so without `qualified` before it there is no rule.
 */
function qualifiedOf(field: FieldDef): ResultBinding['qualified'] {
  const ids = (field.options ?? []).map((o) => o.id);
  const from = ids.indexOf(QUALIFIED);
  const to = ids.indexOf(WON);
  if (from < 0 || from > to) return null;
  return { fieldId: field.id, optionIds: ids.slice(from, to).filter((id) => id !== LOST) };
}

/**
 * The one type with a choice field that has the option `won` and with a way to the person, as a
 * binding. A type whose way is a tie counts as one too, so it never makes another type the only one.
 */
export function findSale(
  schema: SchemaView,
  lead: LeadShape,
): { ok: true; binding: ResultBinding } | { ok: false; issue: SaleIssue } {
  if (!leadFits(schema, lead)) return { ok: false, issue: 'lead_type_gone' };
  const found = schema.types.flatMap((type) => {
    const wonFields = fieldsOf(type, 'choice').filter((f) => hasOption(f, WON));
    const person = wonFields.length > 0 ? personOf(schema, lead, type) : null;
    return person === null ? [] : [{ type, wonFields, person }];
  });
  const [sale, ...others] = found;
  if (sale === undefined) return { ok: false, issue: 'no_sale_type' };
  if (others.length > 0) return { ok: false, issue: 'two_sale_types' };

  const { type, wonFields, person } = sale;
  const field = wonFields[0] as FieldDef;
  const values = fieldsOf(type, 'money');
  if (wonFields.length > 1) return { ok: false, issue: 'two_won_fields' };
  if (typeof person === 'string') return { ok: false, issue: person };
  if (values.length > 1) return { ok: false, issue: 'two_value_fields' };
  return {
    ok: true,
    binding: {
      typeId: type.id,
      fieldId: field.id,
      wonOptionId: WON,
      qualified: qualifiedOf(field),
      valueFieldId: values[0]?.id ?? null,
      ...person,
    },
  };
}

/** The way of the binding still leads from the sale type to the bound person. */
function wayFits(
  schema: SchemaView,
  lead: LeadShape,
  binding: ResultBinding,
  sale: RecordTypeDef,
): boolean {
  const { way, referenceFieldId, personTypeId, emailFieldId, phoneFieldId } = binding;
  const refersTo = (typeId: string) =>
    fieldsOf(sale, 'reference').some((f) => f.id === referenceFieldId && f.targetTypeId === typeId);
  // The e-mail and phone of a lead are the lead binding's to name: once it names others, ours is old.
  const ofLead = emailFieldId === lead.emailFieldId && phoneFieldId === lead.phoneFieldId;
  const standOn = (type: RecordTypeDef | undefined) =>
    type !== undefined &&
    (emailFieldId !== null || phoneFieldId !== null) &&
    isFieldOrNull(type, emailFieldId, 'email') &&
    isFieldOrNull(type, phoneFieldId, 'phone');
  // An id the way has no use for would still be read as bound (`role.ts`), so there may be none.
  if (way !== 'person' && personTypeId !== null) return false;
  if ((way === 'self' || way === 'own') && referenceFieldId !== null) return false;
  switch (way) {
    case 'self':
      return sale.id === lead.typeId && ofLead;
    case 'lead':
      return refersTo(lead.typeId) && ofLead;
    case 'person':
      return (
        personTypeId !== null && refersTo(personTypeId) && standOn(typeOf(schema, personTypeId))
      );
    case 'own':
      return standOn(sale);
    default:
      return false;
  }
}

/**
 * Whether a stored binding may still be used: every id is live and of its type, the options are
 * there and the reference still leads to the bound type. False: nothing is read, `findSale` runs again.
 */
export function bindingFits(schema: SchemaView, lead: LeadShape, binding: ResultBinding): boolean {
  const sale = typeOf(schema, binding.typeId);
  if (sale === undefined || !leadFits(schema, lead)) return false;
  const offers = (fieldId: string, optionIds: string[]) =>
    fieldsOf(sale, 'choice').some(
      (f) => f.id === fieldId && optionIds.every((id) => hasOption(f, id)),
    );
  const { qualified } = binding;
  return (
    offers(binding.fieldId, [binding.wonOptionId]) &&
    (qualified === null || offers(qualified.fieldId, qualified.optionIds)) &&
    isFieldOrNull(sale, binding.valueFieldId, 'money') &&
    wayFits(schema, lead, binding, sale)
  );
}
