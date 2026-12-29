import { chunkPending } from '../page-chunk';

export { loadData, UsagePage as default } from '../views/settings/usage';

/** The loading text of the page while its data is slow. */
export const Pending = chunkPending('limits', 'usage.loading');
