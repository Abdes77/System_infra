import { chunkPending } from '../page-chunk';

export { EntitiesPage as default, loadData } from '../views/settings/legal-entities';

/** The loading text of the page while its data is slow. */
export const Pending = chunkPending('money', 'entities.loading');
