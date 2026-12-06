// The settings of the text block: a language map of Markdown texts.
import { z } from 'zod';

export const textSettings = z.object({
  text: z.record(z.string(), z.string().max(20000)).meta({
    title: 'Text',
    'x-label': 'records:text.settings.text',
    'x-widget': 'markdown',
  }),
});
export type TextSettings = z.infer<typeof textSettings>;
