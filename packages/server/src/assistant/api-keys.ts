// A program with an API key reads saved records from outside the workspace on its next call
// (`/api/v1`). It starts nothing by itself, but what was saved has left the workspace by then, as with
// an outgoing webhook; so nothing is saved unasked that a working key can read
// (docs/DECISIONS.md, TAS8S11r). A key counts by its role alone, also while the API is switched off.
import { rolesOfWorkingKeys } from '../api-keys/store.ts';
import { roleAccess } from '../role-access.ts';
import { registerRecordReaction } from './reactions.ts';

registerRecordReaction('api.keys', async (ctx, typeId) => {
  for (const roleId of await rolesOfWorkingKeys(ctx.db)) {
    // Null: the role is gone, and its keys are refused.
    const access = await roleAccess(ctx.db, roleId, ctx.requestId);
    const rules = access && (access.policy.types[typeId] ?? access.policy.all);
    if (rules?.read.allow === true) return true;
  }
  return false;
});
