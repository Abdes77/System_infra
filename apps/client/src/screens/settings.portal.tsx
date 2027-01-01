import { chunkPending } from '../page-chunk';

export { loadData, PortalPage as default } from '../views/settings/portal';

/** The module is sold apart: where it is locked, its entry leads to the page that says what it is. */
export const entry = 'portal';

/** Of `common`: the page's own namespace is not in the start, and a loading text cannot wait. */
export const Pending = chunkPending('common', 'loading');
