// The settings of the block `settings`: which module, which of its settings and in which order, and
// whether the form says where a value comes from.
import { z } from 'zod';
import { paramOperand } from '../datasource.table/settings.ts';

/** `title` and `x-label` of one setting: the catalog key is `modules:settings.settings.<key>`. */
const label = (key: string, title: string, extra: Record<string, unknown> = {}) => ({
  title,
  'x-label': `modules:settings.settings.${key}`,
  ...extra,
});

/** A module by its name, or by a parameter of the page. Empty: the builder's block before one is chosen. */
const moduleOperand = z.union([
  z.strictObject({ value: z.string().max(100).meta(label('moduleName', 'Name of the module')) }),
  z.strictObject({ var: z.string().min(1).max(100).meta(label('moduleVar', 'Page variable')) }),
]);

export const settingsSettings = z.object({
  module: moduleOperand.meta(label('module', 'Module', { 'x-widget': 'settingsModule' })),
  params: z
    .record(z.string().min(1).max(64), paramOperand)
    .optional()
    .meta(label('params', 'What the settings belong to')),
  // A key the module does not have (any more) is kept: the setting may come back.
  keys: z
    .array(z.string().min(1).max(100).meta(label('key', 'Setting')))
    .max(50)
    .refine((keys) => new Set(keys).size === keys.length, 'a setting is shown twice')
    .optional()
    .meta(label('keys', 'Settings shown', { 'x-widget': 'settingKeys' })),
  title: z
    .record(z.string().min(1).max(35), z.string().max(200))
    .optional()
    .meta(label('title', 'Title')),
  sources: z.boolean().default(true).meta(label('sources', 'Show where a value comes from')),
});

export type SettingsSettings = z.infer<typeof settingsSettings>;
