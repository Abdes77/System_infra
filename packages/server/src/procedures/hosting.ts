// `hosting.notice` (docs/design/part-30.md 2.22, 4.4): the announced move of the caller's workspace.
// The tenant is the request's and nothing else can name one. It reads the platform database only,
// so it answers during the window too.
import { platformApi } from '@erp/db';
import { tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';

/** The states `platform_api.tenant_move_notice` answers a move in: all before the switch. */
const SHOWN = ['scheduled', 'copying', 'ready', 'read_only', 'verifying', 'switching'] as const;

export const hosting = {
  notice: impl.hosting.notice.handler(async ({ context }) => {
    const notice = await platformApi().tenant_move_notice(tenantContext(context).tenant.id);
    const state = SHOWN.find((s) => s === notice?.state);
    if (!notice || !state) return null;
    return {
      windowAt: notice.windowAt.toISOString(),
      expectedMinutes: notice.expectedMinutes,
      state,
    };
  }),
};
