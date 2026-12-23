// What stands after each error of Meta: which state the core leaves behind, and whether a person must do
// something (Q41.1510, Q41.1551, Q41.1553). `errors.json` was written from the spec and the wire's tables
// before the binding, by somebody who does not write that code; whoever runs the cases changes none.
import { readFileSync } from 'node:fs';
import { z } from 'zod';

/** Every state an error can leave behind, in the words of the spec. */
export const LEAVES = {
  waits_as_told:
    "rate: made again after the time the answer names, else the door's default; until then the whole account waits, its pauses too",
  object_waits:
    'the limit of one object: only this change waits; a pause of the same object and lower budgets of the account still leave at once',
  next_hour: 'quota: the change is tried again at the next hour, and onError is never asked',
  open_by_hand:
    'the quota of our business: staff get the task open_by_hand, and it is asked again after 24 hours',
  account_needs_tenant:
    'auth or permission: the account needs the tenant, its change waits; twice within 10 minutes is lost_access',
  manager_access:
    'permission of our business: staff get the task manager_access and an alarm; no other account is tried until they answer',
  raising_held:
    'billing: the raising changes of the account are held; pauses and lower budgets still leave',
  rejected: 'policy: the change failed and is never sent again unchanged',
  looked_up:
    "notFound on a change: the list of the object's parent is read; what is gone fails as gone_at_platform",
  object_kept: '100/33: the object is kept, and getAccount decides about rights',
  read_by_marker: 'conflict on a create: read back by its marker, never made a second time',
  counts_as_asked:
    "conflict on asking for a Page: we have it or asked already; identityState is asked, not the Page's owner",
  to_staff:
    'conflict on a dataset: the one that stands there is never taken by itself; staff decide',
  our_mistake: 'invalid on a create: the change failed, alarm our_mistake',
  failed: 'invalid on a change of what exists: the change failed with this code',
  read_failed: 'invalid on a read: it ends with this code; what was stored before stays as it was',
  half_the_days:
    'too much at once: the same figures are asked for with half the days, down to one, then too_large',
  in_doubt:
    'transient or unknown on a change: it counts as in flight and its money too, until it is read back',
  read_again:
    'transient or unknown on a read or an upload: made again; nothing at Meta is in doubt',
  waits_for_person:
    "a person with 'wait': the change waits, tried again when the need ends, else once in 24 hours; no our_mistake, no step toward lost_access",
  failed_for_person:
    "a person with 'fail': the change failed and the need is shown; no our_mistake; staff or the next plan version set it back",
  need_shown:
    "a person, asked by a read or a call outside a change, for which 'wait' means nothing: the caller gets the error and the need is shown; no step toward lost_access",
} as const;
export type Leaves = keyof typeof LEAVES;

/** Who must do what; the table of Q41.1553, 4. */
export interface Person {
  who: 'tenant' | 'staff';
  need: 'legal_name' | 'our_name' | 'verify_advertiser' | 'page_access';
  /** 'wait': tried again. 'fail': the change has failed until somebody sets it back. */
  then: 'fail' | 'wait';
}

export interface ErrorCase {
  /** As the wire writes it: `<code>`, `<code>/<subcode>` or a word; or a refusal of our own. */
  code: string;
  /** The class the wire gives it; `invalid` for a refusal of our own. */
  class: (typeof CLASSES)[number];
  /** A name of the wire, `manager.<name>`, or the extra `setDsaDefaults`. */
  operation: string;
  origin: 'managed' | 'connected';
  given: string;
  leaves: Leaves;
  /** null: `onError` has no word on it, or is not asked. */
  person: Person | null;
}

const CLASSES = [
  ...(['auth', 'permission', 'rate', 'quota', 'policy', 'billing'] as const),
  ...(['invalid', 'notFound', 'conflict', 'transient', 'unknown'] as const),
] as const;

const person = z.strictObject({
  who: z.enum(['tenant', 'staff']),
  need: z.enum(['legal_name', 'our_name', 'verify_advertiser', 'page_access']),
  // biome-ignore lint/suspicious/noThenProperty: the spec's own name (Q41.1519, ErrorVerdict).
  then: z.enum(['fail', 'wait']),
});
const errorCase = z.strictObject({
  code: z.string().regex(/^(-?\d+(\/\d+)?|[a-z][a-z0-9_]*)$/),
  class: z.enum(CLASSES),
  operation: z.string().regex(/^(manager\.)?[a-z][A-Za-z]+$/),
  origin: z.enum(['managed', 'connected']),
  given: z.string().min(1),
  leaves: z.enum(Object.keys(LEAVES) as Leaves[]),
  person: person.nullable(),
});

/** Checks what `errors.json` holds. Throws with the code of the case and the member that is wrong. */
export function readErrorCases(json: unknown): ErrorCase[] {
  const { cases } = z.strictObject({ cases: z.array(z.unknown()).min(1) }).parse(json);
  return cases.map((value, index) => {
    const read = errorCase.safeParse(value);
    if (read.success) return read.data;
    const { code } = z
      .object({ code: z.string() })
      .catch({ code: `number ${index}` })
      .parse(value);
    const wrong = read.error.issues.map((i) => `${i.path.join('.') || 'case'}: ${i.message}`);
    throw new Error(`errors.json, ${code}: ${wrong.join('; ')}`);
  });
}

export function errorCases(): ErrorCase[] {
  const file = new URL('errors.json', import.meta.url);
  return readErrorCases(JSON.parse(readFileSync(file, 'utf8')));
}
