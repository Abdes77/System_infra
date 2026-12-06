// The settings of the button block: a label and a style.
import { z } from 'zod';

export const BUTTON_STYLES = ['primary', 'secondary', 'outline', 'ghost', 'destructive'] as const;

export const buttonSettings = z.object({
  label: z
    .record(z.string(), z.string().max(200))
    .meta({ title: 'Label', 'x-label': 'records:button.settings.label' }),
  style: z
    .enum(BUTTON_STYLES)
    .default('primary')
    .meta({ title: 'Style', 'x-label': 'records:button.settings.style' }),
});
export type ButtonSettings = z.infer<typeof buttonSettings>;
