// `offline`: offline use (docs/design/part-21.md §4.2, track T21B). The request path has checked
// the feature `offline.use` and the grant `customize` before a handler runs. The three writes are
// refused with `FORBIDDEN` in a support session (the consent is the tenant's own, as
// `push.subscribe` refuses staff) and in a preview (`previewAsked`: the context's schema and
// configuration are then the draft's), before any input is checked. `../offline/settings.ts`
// checks the input and writes.
//
// The member's procedures (T21BS03) need no grant but `devicesAll` (`manageMembers`, checked by
// the request path); `deviceRevoke` reads the same grant through `holdsGrant` to revoke another
// member's device. Eligibility comes from `../offline/eligibility.ts`, the devices from
// `../offline/devices.ts`; a refused enrolment answers `FORBIDDEN` with `data.reason`.
//
// T21C: `check`, the re-check of the caller's enrolled device (`../offline/check.ts`); its answer
// is never cached (`cache-control: no-store` comes from the request path, `app.ts`).
import { filterIssue } from '@erp/records';
import { holdsGrant } from '../context.ts';
import { deviceMode, previewAsked } from '../device/mode.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { checkDevice } from '../offline/check.ts';
import { enroll, listAll, listMine, NotEligibleError, revoke } from '../offline/devices.ts';
import { eligibilityOf } from '../offline/eligibility.ts';
import {
  type OfflineSettings,
  readSettings,
  removeWorkingSet,
  setWorkingSet,
  writeSettings,
} from '../offline/settings.ts';
import { impl } from './base.ts';
import { readablePolicy } from './device.ts';
import { mapped } from './records.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** A support session or a preview may not change the tenant's offline settings. */
function refuseWrite(t: TenantContext, errors: unknown): void {
  if (t.session.supportStaffId || previewAsked(t.headers)) {
    throw (errors as Raise).FORBIDDEN?.();
  }
}

/**
 * The working sets whose type is in the schema and readable for the caller, and whose stored
 * filter still checks against the type as the caller sees it (`filterIssue` with the caller's
 * hidden fields, as `records.list` checks it). A filter stored before one of its fields became
 * hidden from the caller, or was removed, is left out (T21BS05): it would name that field to the
 * caller, and `records.list` refuses it to their device anyway. `ctx.policy` is the policy as the
 * store applies it (`effectivePolicy`), so a computed field over a hidden input counts as hidden,
 * and `filterIssue` answers a field computed on read as `records.list` does (T07D merge of main).
 */
function readableWorkingSets(t: TenantContext, settings: OfflineSettings) {
  const types = new Map(t.schema.types.map((type) => [type.id, type]));
  return settings.workingSets.filter((ws) => {
    const type = types.get(ws.typeId);
    const policy = type ? readablePolicy(t, ws.typeId) : null;
    if (!type || !policy) return false;
    return (
      ws.filter === null || filterIssue(t.schema, type, ws.filter, new Set(policy.hidden)) === null
    );
  });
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

  policy: impl.offline.policy.handler(async ({ context }) => {
    const t = tenantContext(context);
    const settings = await readSettings(t);
    return {
      ...eligibilityOf(t, settings, await deviceMode(t)),
      maxDays: settings.maxDays,
      workingSets: readableWorkingSets(t, settings),
    };
  }),

  enroll: impl.offline.enroll.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return mapped(errors, async () => {
      try {
        return await enroll(t, input.label);
      } catch (error) {
        if (error instanceof NotEligibleError) {
          throw (errors as Raise).FORBIDDEN?.({ data: { reason: error.reason } });
        }
        throw error;
      }
    });
  }),

  devices: impl.offline.devices.handler(async ({ context }) => {
    const t = tenantContext(context);
    return { devices: await listMine(t) };
  }),

  devicesAll: impl.offline.devicesAll.handler(async ({ context }) => {
    const t = tenantContext(context);
    return { devices: await listAll(t) };
  }),

  check: impl.offline.check.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return mapped(errors, () => checkDevice(t, input.deviceId, input.items));
  }),

  deviceRevoke: impl.offline.deviceRevoke.handler(async ({ input, context, errors }) => {
    const t = tenantContext(context);
    const revoked = await revoke(t, input.deviceId, await holdsGrant(t, 'manageMembers'));
    if (!revoked) throw (errors as Raise).NOT_FOUND?.();
    return revoked;
  }),
};
