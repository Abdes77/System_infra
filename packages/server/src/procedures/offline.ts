// `offline`: offline use (docs/design/part-21.md §4.2, track T21B). The request path has checked
// the feature `offline.use` and the grant `customize` before a handler runs. The three writes are
// refused with `FORBIDDEN` in a support session (the consent is the tenant's own, as
// `push.subscribe` refuses staff) and in a preview (`previewAsked`: the context's schema and
// configuration are then the draft's), before any input is checked. `../offline/settings.ts`
// checks the input and writes.
import { previewAsked } from '../device/mode.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import {
  readSettings,
  removeWorkingSet,
  setWorkingSet,
  writeSettings,
} from '../offline/settings.ts';
import { impl } from './base.ts';
import { mapped } from './records.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** A support session or a preview may not change the tenant's offline settings. */
function refuseWrite(t: TenantContext, errors: unknown): void {
  if (t.session.supportStaffId || previewAsked(t.headers)) {
    throw (errors as Raise).FORBIDDEN?.();
  }
}

export const offline = {
  settingsGet: impl.offline.settingsGet.handler(async ({ context }) => {
    const t = tenantContext(context);
    return readSettings(t);
  }),

  settingsSet: impl.offline.settingsSet.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    refuseWrite(t, errors);
    return mapped(errors, () => writeSettings(t, input));
  }),

  workingSetSet: impl.offline.workingSetSet.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    refuseWrite(t, errors);
    return mapped(errors, async () => ({ workingSets: await setWorkingSet(t, input) }));
  }),

  workingSetRemove: impl.offline.workingSetRemove.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    refuseWrite(t, errors);
    return mapped(errors, async () => ({
      workingSets: await removeWorkingSet(t, input.typeId),
    }));
  }),
};
