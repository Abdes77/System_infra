import type { Json, ScriptContext } from '@erp/script-sdk';

// Calls one operation of a connection and returns the answer's status and output.
export default async (ctx: ScriptContext): Promise<Json> => {
  const answer = await ctx.connectors.call('crm', 'contacts.find', { email: 'ada@example.com' });
  return { status: answer.status, output: answer.output };
};
