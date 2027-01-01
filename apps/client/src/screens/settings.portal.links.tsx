import { chunkPending } from '../page-chunk';

export { loadData, PortalLinksPage as default } from '../views/settings/portal-links';

/** Of `common`: the page's own namespace is not in the start, and a loading text cannot wait. */
export const Pending = chunkPending('common', 'loading');
