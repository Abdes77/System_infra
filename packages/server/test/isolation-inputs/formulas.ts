// Isolation inputs of `formulas.*` (K1, docs/design/part-07.md section 5, T07D; step T07DS12).
// `check` reads only the caller's own draft: a formula on A's own record type naming A's own field
// is checked against A's draft, and B's type in its place is no type of A's draft (NOT_FOUND,
// naming nothing of B). `status` reads only A's state rows: B's type gives an empty list. `retry`
// changes only A's state rows: A's own field has none in the world (it is a plain field), so the
// valid call is NOT_FOUND, and B's field in its place is no field of A's either; nothing of B
// changes. `functions` and `plans` take no input: the valid call holds nothing of B. The attack
// cases without the grant and on hidden inputs are `T07D attack 2` and `T07D attack 4` in
// `../isolation/formulas.test.ts`; a `failed` field restarted is in
// `../procedures/formulas.test.ts`.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'formulas.check': {
    input: (t) => ({ typeId: t.typeId, formula: 'x_own_field = "a"', purpose: 'showWhen' }),
    swap: { typeId: 'typeId' },
  },
  'formulas.functions': { input: () => undefined, swap: {} },
  'formulas.plans': { input: () => undefined, swap: {} },
  'formulas.status': {
    input: (t) => ({ typeId: t.typeId }),
    swap: { typeId: 'typeId' },
  },
  'formulas.retry': {
    input: (t) => ({ fieldId: t.fieldId }),
    swap: { fieldId: 'fieldId' },
    valid: [404],
  },
};
