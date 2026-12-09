import { createTestEgress } from '@erp/egress/testing';

// A folder named `test` inside `src` is source: `../call.ts` can import this file.
export const gate = createTestEgress({ resolve: {} });
