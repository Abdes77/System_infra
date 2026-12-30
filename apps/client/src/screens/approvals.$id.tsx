import { chunkPending } from '../page-chunk';

export { ApprovalPage as default } from '../views/workflows/ApprovalPage';

/** The page of one approval stands under the list and follows its right. */
export const entry = 'approvals';

/** The loading text of the page while its code is slow. */
export const Pending = chunkPending('workflows', 'approvals.loading');
