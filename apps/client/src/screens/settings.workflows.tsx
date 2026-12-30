import { chunkPending } from '../page-chunk';

export { loadData, SettingsPage as default } from '../views/workflows/SettingsPage';

/** The entry that says who may open it: the module is sold apart, and its locked entry leads away. */
export const entry = 'workflows';

/** The loading text of the page while its data is slow. */
export const Pending = chunkPending('workflows', 'settings.loading');
