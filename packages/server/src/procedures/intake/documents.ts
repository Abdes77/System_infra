// `intake.documents.*` (docs/design/part-40-documents.md section 4; autobuild/SPEC.md Q40.471). The
// request path has checked `intake.documents`; `documentsOf` asks for `intake.core` too, before the
// input is looked at, so that every procedure of the group has it. The checks, the row and the bytes
// are `../../intake/uploads.ts`.
import { ERRORS } from '@erp/api-contract';
import { ORPCError } from '@orpc/server';
import { intakeText } from '../../intake/text.ts';
import { addText } from '../../intake/uploads.ts';
import { tenantContext } from '../../middleware/context.ts';
import { readUserSettings } from '../../notifications/prefs.ts';
import { impl } from '../base.ts';
import { changing } from './projects.ts';

/** The group with its check: without the core it answers what a feature that is off answers. */
const documentsOf = impl.intake.documents.use(({ context, next }) => {
  if (!context.features.includes('intake.core')) {
    throw new ORPCError('NOT_FOUND', { ...ERRORS.NOT_FOUND, defined: true });
  }
  return next();
});

export const documents = {
  addText: documentsOf.addText.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return changing(t, errors, () =>
      addText(t.db, t.actor, t.user.id, input, {
        limits: t.limits,
        usage: t.usage,
        unnamed: async () => {
          const { locale } = await t.db.read((tx) => readUserSettings(tx, t.user.id));
          return intakeText('documents.pastedText', locale ?? 'en');
        },
      }),
    );
  }),
};
