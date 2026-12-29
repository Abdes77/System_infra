// The expected answers of KAS2, read from docs/design/part-46.md (D4, D6 and the paragraph on
// `decide` in 4.1) and from nothing else: written before the code, importing none of it. A wrong row
// here makes a wrong decision look right, so change one only together with the design.
import type { KasCase, Variant } from './decide-cases.ts';

export type Decision = 'run' | 'ask' | 'refuse';

/**
 * The index of the permit's entry that covers the change, or null. D6, 3 and 4: "The save has exactly
 * the type, the record and a value for each field that the piece gives after parsing. A field more, a
 * value that differs, a value that cannot be compared: ask." "Each listed change is used once."
 */
export const coveredBy: Record<Variant, number | null> = {
  same: 0,
  same_second_entry: 1,
  first_used_second_same: 1,
  other_order: 0,
  no_permit: null,
  empty_permit: null,
  used: null,
  other_kind: null,
  other_type: null,
  other_record: null,
  no_record: null,
  field_more: null,
  field_less: null,
  value_differs: null,
  value_type_differs: null,
  currency_differs: null,
  list_order_differs: null,
  value_uncomparable: null,
};

export interface Row {
  when: (c: KasCase) => boolean;
  decision: Decision;
  /** The sentence of the design the row stands for. */
  design: string;
}

/** The first row whose condition holds gives the answer. */
export const rows: readonly Row[] = [
  {
    when: (c) => c.class === 'never',
    decision: 'refuse',
    design: 'D4, `never`: not offered; switch on: refused, switch off: refused.',
  },
  {
    when: (c) => c.mode === 'off',
    decision: 'refuse',
    design: '4.1: Mode `off` refuses all.',
  },
  {
    when: (c) => c.class === 'read',
    decision: 'run',
    design: 'D4, `read`: only reads; switch on: runs, switch off: runs.',
  },
  {
    when: (c) => c.mode === 'read_only',
    decision: 'refuse',
    design: '4.1: `read_only` refuses all but `read`.',
  },
  {
    when: (c) => c.class === 'always',
    decision: 'ask',
    design:
      "D4, `always`: deletes, sends, publishes, speaks in the user's name, concerns access, money, or everybody; switch on: asks, switch off: asks.",
  },
  {
    when: (c) => c.mode === 'ask_always',
    decision: 'ask',
    design: '4.1: `ask_always` never runs a `write` unasked.',
  },
  {
    when: (c) => !c.autosave,
    decision: 'ask',
    design:
      '4.1: `decide` reads the feature `assistant.autosave`: without it the switch has no effect, and D4, `write`, switch on (default): asks.',
  },
  {
    when: (c) => c.askBeforeSaving,
    decision: 'ask',
    design: 'D4, `write`, switch on (default): asks.',
  },
  {
    when: (c) => coveredBy[c.variant] === null,
    decision: 'ask',
    design: 'D4, `write`, switch off: runs only with a permit, else asks.',
  },
  {
    when: (c) => c.reacts,
    decision: 'ask',
    design: 'D6, 5: Nothing reacts to the save. If anything reacts to this type and event: ask.',
  },
  {
    when: (c) => c.savesInTurn >= 20,
    decision: 'ask',
    design: '4.1: `decide` reads the saves so far in the turn (20): the 21st asks.',
  },
  {
    when: (c) => !c.dayAllowed,
    decision: 'ask',
    design: '4.1: `decide` reads the saves so far today (200): then it asks.',
  },
  {
    when: (c) => c.class === 'write' && c.mode === 'on',
    decision: 'run',
    design:
      'D4, `write`, switch off: runs only with a permit and when nothing reacts to the save (D6).',
  },
];

export function expectedOf(c: KasCase): { covered: number | null; decision: Decision } {
  const row = rows.find(({ when }) => when(c));
  if (!row) throw new Error(`case ${c.n}: no row of the table fits`);
  return { covered: coveredBy[c.variant], decision: row.decision };
}
