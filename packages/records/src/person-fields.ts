// The fields an erasure of a person proposes (docs/design/part-12-t12i.md, section 5). Pure; safe
// for the browser.
import type { FieldTypeKey, RecordTypeDef } from './contract.ts';

/** The tag that proposes a field of any type. */
const PERSONAL_TAG = 'personal';

/**
 * Whether a field is proposed by its type alone: `type` for what people write in words, `tag` for
 * what needs the tag `personal` first, `fixed` for what is proposed and cannot be taken away. A new
 * field type does not compile until it has its answer here, and its test asks for it too.
 */
const PROPOSED_BY: Readonly<Record<FieldTypeKey, 'fixed' | 'type' | 'tag'>> = {
  text: 'type',
  longText: 'type',
  number: 'tag',
  money: 'tag',
  date: 'tag',
  dateTime: 'tag',
  boolean: 'tag',
  choice: 'tag',
  multiChoice: 'tag',
  reference: 'tag',
  user: 'tag',
  email: 'fixed',
  phone: 'fixed',
  // The address of a profile page names its person.
  url: 'type',
  multiReference: 'tag',
  attachment: 'type',
  orgUnit: 'tag',
  legalEntity: 'tag',
};

export interface ProposedField {
  id: string;
  /** The tag `personal`, which comes first, or the type of the field. */
  why: 'tag' | 'type';
  /** An e-mail or phone field: the admin cannot take it away. */
  fixed: boolean;
}

/**
 * The fields of `type` that an erasure proposes to empty, in the order of the type: each with the
 * tag `personal`, and each of type text, longText, email, phone, url or attachment that is neither
 * computed nor numbered by the store. Take `type` from a schema of the configuration: only there a
 * computed field carries the tags of what it reads (`withComputedTags`), so one that reads a
 * personal field is proposed with it.
 */
export function proposedFields(type: RecordTypeDef): ProposedField[] {
  const out: ProposedField[] = [];
  for (const field of type.fields) {
    const by = PROPOSED_BY[field.type];
    const fixed = by === 'fixed';
    if (field.tags?.includes(PERSONAL_TAG)) out.push({ id: field.id, why: 'tag', fixed });
    else if (by !== 'tag' && field.computed === undefined && field.autoNumber === undefined) {
      out.push({ id: field.id, why: 'type', fixed });
    }
  }
  return out;
}
