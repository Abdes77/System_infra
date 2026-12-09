import { createEgress } from '../../../egress/src/request.ts';

export const open = () => createEgress({ allowAddresses: ['127.0.0.1'] });
