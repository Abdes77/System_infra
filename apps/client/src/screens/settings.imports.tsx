import { chunkPending } from '../page-chunk';

export { ImportsPage as default, loadData } from '../views/settings/imports';

/** The loading text of the page while its data is slow. */
export const Pending = chunkPending('imports', 'loading');
