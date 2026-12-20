import type { Json, ScriptContext } from '@erp/script-sdk';

// Reads the first page of a record type and returns a summary of it.
export default async (ctx: ScriptContext): Promise<Json> => {
  const typeId = typeof ctx.input === 'string' ? ctx.input : 'invoice';
  const page = await ctx.records.list(typeId, { limit: 50 });
  const rows =
    page !== null && typeof page === 'object' && !Array.isArray(page) && Array.isArray(page.rows)
      ? page.rows
      : [];
  ctx.log('listed', typeId, rows.length);
  return { typeId, count: rows.length, tenant: ctx.tenant.id };
};
