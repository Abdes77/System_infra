// The handlers of `views` of the staff contract (packages/api-contract-admin/src/views.ts): one file
// per module beside this one and one line each here, inside `viewRouter`, which gives a refused input
// its answer.
import { viewRouter } from '../../module-views/index.ts';
import { plans } from './plans.ts';
import { tenants } from './tenants.ts';

export const views = viewRouter({ plans, tenants });
