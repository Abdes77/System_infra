import { chunkPending } from '../page-chunk';

export { ApprovalList as default } from '../views/workflows/ApprovalList';
export { loadData } from '../views/workflows/approvals-data';

/** The loading text of the page while its data is slow. */
export const Pending = chunkPending('workflows', 'approvals.loading');
