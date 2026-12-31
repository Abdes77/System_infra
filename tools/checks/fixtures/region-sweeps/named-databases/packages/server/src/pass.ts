import { queueDatabases } from '@erp/db/queue';
import { drainOnce } from '@erp/jobs';
import { namedDatabases } from '../../jobs/src/lane.ts';

export const served = () => queueDatabases();
export const named = () => namedDatabases(['na1'], 'pass');
export const pass = () => drainOnce({ databaseIds: ['na1'] });
