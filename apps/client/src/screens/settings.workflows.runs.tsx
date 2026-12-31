import { chunkPending } from '../page-chunk';

export { loadData, RunsPage as default } from '../views/workflows/RunsPage';

/** The runs stand under Settings, Workflows and follow its right. */
export const entry = 'workflows';

/** The loading text of the page while its data is slow. */
export const Pending = chunkPending('workflows', 'runs.loading');
