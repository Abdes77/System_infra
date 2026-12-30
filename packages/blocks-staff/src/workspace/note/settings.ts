// The settings of the team note: one Markdown text and its tone. Both are required and have no
// default in the schema, so the builder offers no empty choice for the tone.
import { z } from 'zod';

export const noteSettings = z.object({
  markdown: z.string().max(5000).meta({
    title: 'Text',
    'x-label': 'staffws:note.settings.markdown',
    'x-widget': 'markdown',
  }),
  tone: z.enum(['info', 'warning']).meta({
    title: 'Tone',
    'x-label': 'staffws:note.settings.tone',
  }),
});
export type NoteSettings = z.infer<typeof noteSettings>;
