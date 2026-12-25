// `screens`: the screens of the assistant. `trimScreen` holds the rules of what a person may see
// in one; nothing of a screen is stored, logged or named in an error here.
import { trimScreen } from '../assistant/screens.ts';
import { tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';
import { mapped } from './records.ts';

export const screens = {
  check: impl.screens.check.handler(({ input, context, errors }) =>
    mapped(errors, () => trimScreen(tenantContext(context), input.screen)),
  ),
};
