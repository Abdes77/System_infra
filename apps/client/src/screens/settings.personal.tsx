import { chunkPending } from '../page-chunk';

export { loadData, PersonalSettingsPage as default } from '../views/settings/personal';

/** The loading text of the page while its data is slow. */
export const Pending = chunkPending('shell', 'personal.loading');
