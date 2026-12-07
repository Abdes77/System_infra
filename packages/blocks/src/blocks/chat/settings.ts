// The settings of the chat block: a heading and the placeholder of the input, both optional
// language maps (the catalog texts apply when a language has none).
import { z } from 'zod';

const textMap = z.record(z.string(), z.string().max(200));

export const chatSettings = z.strictObject({
  title: textMap.optional().meta({ title: 'Title', 'x-label': 'records:chat.settings.title' }),
  placeholder: textMap
    .optional()
    .meta({ title: 'Input hint', 'x-label': 'records:chat.settings.placeholder' }),
});
export type ChatSettings = z.infer<typeof chatSettings>;
