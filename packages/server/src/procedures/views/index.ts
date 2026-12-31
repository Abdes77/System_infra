// The handlers of `views` (packages/api-contract/src/contract/views.ts): one file per module beside
// this one and one line each here, inside `viewRouter`, which gives a refused input its answer.
import { viewRouter } from '../../module-views/input.ts';
import { audit } from './audit.ts';

export const views = viewRouter({ audit });
