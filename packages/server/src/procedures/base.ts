// The oRPC implementer every handler starts from: the contract of @erp/api-contract with the
// base context of the request path.
import { contract } from '@erp/api-contract';
import { implement } from '@orpc/server';
import type { RequestContext } from '../middleware/context.ts';

export const impl = implement(contract).$context<RequestContext>();
