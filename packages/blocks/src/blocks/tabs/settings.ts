// The settings of the tabs block: the tabs, and the page variable that holds the active tab.
import { z } from 'zod';
import { SLOT_NAME_PATTERN } from '../../contract.ts';

export const tabSettings = z.object({
  id: z
    .string()
    .regex(SLOT_NAME_PATTERN)
    .meta({ title: 'Tab id', 'x-label': 'records:tabs.settings.tabId' }),
  label: z
    .record(z.string(), z.string().max(200))
    .meta({ title: 'Label', 'x-label': 'records:tabs.settings.label' }),
  feature: z
    .string()
    .max(100)
    .optional()
    .meta({ title: 'Feature', 'x-label': 'records:tabs.settings.feature' }),
});

export const tabsSettings = z
  .object({
    tabs: z
      .array(tabSettings)
      .min(1)
      .max(20)
      .meta({ title: 'Tabs', 'x-label': 'records:tabs.settings.tabs' }),
    variable: z
      .string()
      .regex(/^[a-z][A-Za-z0-9_]{0,39}$/)
      .meta({ title: 'Variable', 'x-label': 'records:tabs.settings.variable' }),
  })
  .refine((s) => new Set(s.tabs.map((t) => t.id)).size === s.tabs.length, {
    message: 'tab ids must be unique',
    path: ['tabs'],
  });
export type TabsSettings = z.infer<typeof tabsSettings>;
