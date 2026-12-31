import { chunkPending } from '../page-chunk';

export { loadData, SharedListPage as default } from '../views/settings/shared';

/** The loading text of the page while its data is slow. */
export const Pending = chunkPending('sharing', 'own.loading');
