import { dispatchDatabaseIds, localDispatchIds } from '@erp/db/queue';

export const served = () => localDispatchIds();
export const lanes = () => dispatchDatabaseIds();
