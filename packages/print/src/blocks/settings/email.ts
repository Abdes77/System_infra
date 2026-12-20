// Settings of `email.document`, the root of an e-mail template (design part 10, section 4.2): the
// record type it is about (none for an e-mail about no record), the subject with segments
// `{= <formula> }` and the preheader, the short text a mail program shows after the subject.
import { z } from 'zod';
import { labeller, localizedText, type PrintSettingsDef, parseWith, uuid } from './common.ts';
import { TEXT_SEGMENTS_MAX, textFormulas } from './segments.ts';

const label = labeller('email.document');

export const emailSettings = z.object({
  typeId: uuid()
    .optional()
    .meta(label('typeId', 'Record type', { 'x-widget': 'recordType' })),
  subject: localizedText()
    .refine(
      (t) => Object.values(t).every((text) => textFormulas(text).length <= TEXT_SEGMENTS_MAX),
      `a subject holds more than ${TEXT_SEGMENTS_MAX} formulas`,
    )
    .meta(label('subject', 'Subject', { 'x-widget': 'printText' })),
  preheader: localizedText().optional().meta(label('preheader', 'Preheader')),
});
export type EmailSettings = z.output<typeof emailSettings>;

export const emailSettingsDef = {
  type: 'email.document',
  version: 1,
  feature: 'print.emails',
  settings: emailSettings,
  migrate: parseWith(emailSettings),
  slots: ['body'] as const,
} satisfies PrintSettingsDef<EmailSettings>;
