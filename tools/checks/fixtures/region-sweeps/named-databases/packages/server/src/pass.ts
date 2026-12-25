import { queueDatabases, namedQueueDatabases } from '@erp/db/queue';
import { drainOnce } from '@erp/jobs';

export const served = () => queueDatabases();
export const named = () => namedQueueDatabases(['na1']);
export const pass = () => drainOnce({ databaseIds: ['na1'] });
