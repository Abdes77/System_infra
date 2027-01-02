import { chunkPending } from '../page-chunk';

export { loadData, VisitorsPage as default } from '../views/websites/visitors';

/** Of `common`: the page's own namespace is not in the start, and a loading text cannot wait. */
export const Pending = chunkPending('common', 'loading');
