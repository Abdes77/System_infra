import { chunkPending } from '../page-chunk';

export { loadData, PortalDomainPage as default } from '../views/settings/portal-domain';

/** Of `common`: the page's own namespace is not in the start, and a loading text cannot wait. */
export const Pending = chunkPending('common', 'loading');
