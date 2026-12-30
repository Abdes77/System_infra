import { chunkPending } from '../page-chunk';

export { DataImportsPage as default, loadData } from '../views/settings/data-imports';

/** The loading text of the page while its data is slow. */
export const Pending = chunkPending('dataImports', 'loading');
