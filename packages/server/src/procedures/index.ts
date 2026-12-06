// The handlers of the tenant API. A later step adds its procedures here, next to these.
import { branding } from './branding.ts';
import { me } from './me.ts';

export { impl } from './base.ts';
export const procedures = { me, branding };
