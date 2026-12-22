import type { Json, ScriptContext } from '@erp/script-sdk';

// Creates one record, with an id made by the platform's own id function.
export default async (ctx: ScriptContext): Promise<Json> => {
  const id = ctx.newId();
  const created = await ctx.records.create(
    'note',
    { title: 'From a script', body: 'Hello' },
    { id },
  );
  return { id, created };
};
