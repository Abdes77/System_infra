// The portal's API as the client the page runtime takes (QU23.15): what a customer has no part in is
// refused here, without a call. A later group of the runtime (offers, requests) is one line in the
// object below. It is typed as the runtime's client without a cast, so a procedure the runtime comes
// to need fails the typecheck until somebody decides what the portal answers.
import type { TypePlans } from '@erp/blocks';
import type { ResolvedConfig } from '@erp/config';
import type { RuntimeApi } from '@erp/runtime';
import { ORPCError } from '@orpc/client';
import { errorCode, type PortalClient } from './api';

type PortalMe = Awaited<ReturnType<PortalClient['portal']['me']>>;
export type MemberMe = Awaited<ReturnType<RuntimeApi['me']['get']>>;
type Plans = Awaited<ReturnType<NonNullable<RuntimeApi['formulas']>['plans']>>;
type Plan = TypePlans['computed'][string]['plan'];

/** The feature of a record's files: `portal.me` never names it, and `portal.files.*` ask it themselves. */
const FILES_FEATURE = 'files.attachments';

const NO_GRANTS: MemberMe['grants'] = {
  customize: false,
  manageMembers: false,
  'config.edit.pages': false,
  'config.edit.data': false,
  'config.edit.workflows': false,
  'config.edit.roles': false,
  'config.publish': false,
};

/** `portal.me` in the form of a member's `me.get`: a person without a role or a right of a member. */
export function memberOf({ portalUser, link, tenant, features, ...me }: PortalMe): MemberMe {
  return {
    user: portalUser ?? { id: link?.id ?? '', email: '', name: '' },
    tenant: { ...tenant, subdomain: '' },
    roles: [],
    grants: NO_GRANTS,
    features: [...features, FILES_FEATURE],
    permissionsVersion: me.permissionsVersion,
    configVersion: me.configVersion,
    billingAlert: null,
    locked: me.locked,
    support: null,
  };
}

/** A plan nothing evaluates: no field of the portal is worked out in the browser (mode `save`). */
const NO_PLAN: Plan = {
  v: 1,
  ast: { k: 'blank' },
  type: 'text',
  deps: [],
  needs: [],
  volatile: false,
  cross: false,
  nodes: 0,
};

/**
 * Where the value of each calculated field is: in the record (`job`) or only in the answer of
 * `portal.records.computed` (`read`). A type without one has no entry.
 */
function plansOf({ recordTypes }: ResolvedConfig): Plans {
  const types: Plans['types'] = {};
  for (const type of recordTypes) {
    const computed: Plans['types'][string]['computed'] = {};
    for (const field of type.fields) {
      if (field.computed)
        computed[field.id] = { plan: NO_PLAN, mode: field.computed.stored ? 'job' : 'read' };
    }
    if (Object.keys(computed).length > 0)
      types[type.id] = { computed, defaults: {}, showWhen: {}, rules: [] };
  }
  return { types };
}

const refused = async (): Promise<never> => {
  throw new ORPCError('NOT_FOUND', { message: 'not part of the portal' });
};

/**
 * The client of the page runtime over the portal's API. `config` is the configuration the pages are
 * drawn from. `me` answers who is there; by default the client is asked each time.
 */
export function portalRuntimeApi(
  client: PortalClient,
  config: () => ResolvedConfig,
  me: () => Promise<PortalMe> = () => client.portal.me(),
): RuntimeApi {
  const { records, files } = client.portal;
  return {
    me: { get: async () => memberOf(await me()) },
    records: {
      list: records.list,
      get: records.get,
      totals: records.totals,
      // A type the customer reads nothing of is refused here, where a member is answered no name.
      labels: async (...asked) => {
        try {
          return await records.labels(...asked);
        } catch (error) {
          if (errorCode(error) === 'NOT_FOUND') return {};
          throw error;
        }
      },
      computed: records.computed,
      create: records.create,
      update: records.update,
      remove: records.remove,
      exportCsv: refused,
      importCsv: refused,
      importStart: refused,
      importStatus: refused,
      importCancel: refused,
      search: refused,
      history: refused,
      uniqueStatus: refused,
      uniqueRecheck: refused,
    },
    files: { info: files.info, download: files.download },
    formulas: { plans: async () => plansOf(config()) },
  };
}
