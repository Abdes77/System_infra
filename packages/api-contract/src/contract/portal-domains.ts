// `portalDomains`: the portal on names of the tenant's own (docs/design/part-20.md 2.23 and 4.4,
// T20E). A tenant admin enters a name, sees the DNS record to create, and after verification the
// portal answers on that name; removing it ends the portal sessions made on it. Inputs, outputs
// and errors are those of `domains.*`. Needs the feature `portal.domains` and the grant
// `customize`; `list` and `remove` need the grant only, so that a workspace that lost the feature can
// still see and give back the names it has.
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { domainSchema, hostnameInput } from './domains.ts';

const always = { feature: 'core', scope: 'tenant', grant: 'customize' } as const;
const manage = { feature: 'portal.domains', scope: 'tenant', grant: 'customize' } as const;

export const portalDomains = {
  list: procedure({ ...always, effect: 'read' }).output(
    z.object({ domains: z.array(domainSchema) }),
  ),
  /**
   * Adds a pending portal name. `VALIDATION` (path `hostname`, code `invalid`, `reserved` or
   * `too_many`) for a name that is not allowed; `CONFLICT` (reason `hostname_taken`) when any
   * tenant has it as a portal or a workspace name or the hosting already holds it, or reason
   * `hostname_proof` with the `record` to create first (`domains.request`); `NOT_FOUND`
   * while the portal hosting project is not configured.
   */
  request: procedure({ ...manage, effect: 'change' })
    .input(hostnameInput)
    .output(domainSchema),
  /** Checks the DNS record and activates the name when it verifies; `NOT_FOUND` for an unknown one. */
  verify: procedure({ ...manage, effect: 'change' })
    .input(hostnameInput)
    .output(domainSchema),
  /** Removes the name, active or not; the portal stops answering on it and its sessions end. */
  remove: procedure({ ...always, effect: 'change' })
    .input(hostnameInput)
    .output(hostnameInput),
};
