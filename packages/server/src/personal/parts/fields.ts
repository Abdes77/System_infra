// The part `fields` of the personal layer (track TUP2; autobuild/SPEC.md Q47.205): a user's own
// fields and their values. `config.resolved` names the fields the user can use now, never a value;
// `../fields.ts` holds the statements, and `../fields-sweep.ts` those of the sweep.
import type { PersonalAnswer } from '@erp/api-contract';
import { forgetFields, ownFields, readableTypes } from '../fields.ts';
import { sweepFields } from '../fields-sweep.ts';
import type { PersonalPartEntry } from '../parts.ts';

type Loaded = PersonalAnswer['fields'];

export const fieldsPart: PersonalPartEntry = {
  key: 'fields',
  feature: 'personal.fields',
  /** Without a field whose type is gone or taken from the user: `personal.fields.list` tells of it. */
  async load(tx, who, ctx): Promise<Loaded> {
    const fields = await ownFields(tx, who);
    const readable = await readableTypes(ctx.store, fields);
    return fields
      .filter((field) => readable.has(field.typeId))
      .map(({ removedAt: _, ...field }) => field);
  },
  own: (loaded) => ({ fields: (loaded as Loaded).map(({ id, typeId }) => ({ id, typeId })) }),
  forget: forgetFields,
  sweep: (input) => sweepFields(input),
};
