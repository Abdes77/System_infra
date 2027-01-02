import { withTickReach } from '@erp/db';

export const run = (work: () => Promise<void>) => withTickReach(work);
