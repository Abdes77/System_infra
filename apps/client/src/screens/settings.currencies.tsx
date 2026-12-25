import { chunkPending } from '../page-chunk';

export { CurrenciesPage as default, loadData } from '../views/settings/currencies';

/** The loading text of the page while its data is slow. */
export const Pending = chunkPending('money', 'currencies.loading');
