import { onEvent as subscribe, onEvent } from '@erp/jobs';

onEvent(`${prefix}.saved`, job);
export const give = [onEvent];
export const deliver = () => processOutbox({ handlers });
