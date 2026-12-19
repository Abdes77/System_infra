import type { Json, ScriptContext } from '@erp/script-sdk';

// A data source: returns `{ rows }` built from the input (`{ count }`, at most 100 rows).
export default async (ctx: ScriptContext): Promise<Json> => {
  const asked =
    ctx.input !== null && typeof ctx.input === 'object' && !Array.isArray(ctx.input)
      ? ctx.input.count
      : undefined;
  const count = typeof asked === 'number' ? Math.max(0, Math.min(100, Math.floor(asked))) : 3;
  const rows: Json[] = [];
  for (let i = 1; i <= count; i++) rows.push({ n: i, label: `Row ${i}` });
  return { rows };
};
