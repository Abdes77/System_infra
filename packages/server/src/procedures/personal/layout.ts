// `personal.layout.*` (docs/design/part-47.md, section 5; autobuild/SPEC.md Q47.108). Who calls is
// decided by `personalCaller`; what is written is `../../personal/layout-change.ts`.
import { tenantContext } from '../../middleware/context.ts';
import { changeLayout, resetLayout, undoLayout } from '../../personal/layout-change.ts';
import { personalCaller } from '../../personal/makers.ts';
import { mapped } from '../../store-errors.ts';
import { impl } from '../base.ts';

export const layout = {
  change: impl.personal.layout.change.handler(async ({ input, context, errors }) => {
    const who = await personalCaller(context, 'change', 'layout');
    const ctx = tenantContext(context);
    return mapped(errors, async () => ({
      layout: await changeLayout(ctx, who, input.target, input.ops),
    }));
  }),

  undo: impl.personal.layout.undo.handler(async ({ input, context, errors }) => {
    const who = await personalCaller(context, 'change', 'layout');
    const ctx = tenantContext(context);
    return mapped(errors, async () => ({ layout: await undoLayout(ctx, who, input.target) }));
  }),

  reset: impl.personal.layout.reset.handler(async ({ input, context }) => {
    const who = await personalCaller(context, 'change', 'layout');
    await resetLayout(tenantContext(context), who, input.target);
    return { layout: {} };
  }),
};
