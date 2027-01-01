// `siteDomains`: the names of the tenant's own for one of its websites (track TWS1, step S09,
// docs/design/part-45.md; autobuild/SPEC.md Q45.105, Q45.111). Inputs, outputs and errors are those of
// `portalDomains.*`, each with the site; the site's free address is none of them. A site of another
// tenant is `NOT_FOUND`. Needs the feature `sites.domains` and the grant `customize`; `list` and
// `remove` need the grant only, so that a workspace that lost the feature can still see and give back
// the names it has.
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { domainSchema, hostnameInput } from './domains.ts';
import { siteRowId } from './sites.ts';

const always = { feature: 'core', scope: 'tenant', grant: 'customize' } as const;
const manage = { feature: 'sites.domains', scope: 'tenant', grant: 'customize' } as const;

const siteInput = z.object({ siteId: siteRowId });
const nameInput = siteInput.extend(hostnameInput.shape);

export const siteDomains = {
  /** The site's own names; each pending one has the hosting asked for the record to create. */
  list: procedure({ ...always, effect: 'read' })
    .input(siteInput)
    .output(z.object({ domains: z.array(domainSchema) })),
  /**
   * Adds a pending name, at most 3 a site. `VALIDATION` (path `hostname`, code `invalid`, `reserved`
   * or `too_many`); `CONFLICT` (reason `hostname_taken`) when any tenant has it as any kind of name
   * or the hosting already holds it, or reason `hostname_proof` with the `record` to create first
   * when another workspace held it before (`domains.request`); `NOT_FOUND` while the websites'
   * hosting project is not configured.
   */
  request: procedure({ ...manage, effect: 'change' })
    .input(nameInput)
    .output(domainSchema),
  /** Checks the DNS record and activates the name when it verifies; `NOT_FOUND` for an unknown one. */
  verify: procedure({ ...manage, effect: 'change' })
    .input(nameInput)
    .output(domainSchema),
  /** Removes the name, active or not; the website stops answering on it. */
  remove: procedure({ ...always, effect: 'change' })
    .input(nameInput)
    .output(hostnameInput),
};
