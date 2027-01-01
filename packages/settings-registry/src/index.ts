// @erp/settings-registry: a module declares each of its settings once, a typed value plus a form
// description from the same builder call (design part 37, M1, M6). Pure and browser-safe: no
// database, no network, no Node built-in, nothing of @erp/server; test/entry.test.ts proves it.
export {
  type BoundAnswer,
  type BoundModule,
  type BoundParam,
  type BoundSpec,
  defineBoundList,
  defineBoundModule,
} from './bound.ts';
export {
  createRegistry,
  defineModule,
  defineSetting,
  type ModuleSettings,
  SETTING_LAYERS,
  type SettingDeclaration,
  type SettingElsewhere,
  type SettingLayer,
  type SettingSpec,
  type SettingsRegistry,
  type StoredLayer,
} from './define.ts';
export { renderSettingsDocs } from './docs.ts';
export {
  type AnyField,
  blankValue,
  type ChoiceDescription,
  type ChoiceOption,
  describeField,
  type Field,
  type FieldDescription,
  type FieldKind,
  type FieldProblem,
  type FieldValue,
  f,
  type Money,
  TEXT_FORMATS,
  type TextFormat,
  walkField,
} from './fields.ts';
export { hashValue, sameValue } from './hash.ts';
export {
  KEY_PATTERN,
  LABEL_KEY_PATTERN,
  MODULE_PATTERN,
  SettingDeclarationError,
} from './names.ts';
export {
  moduleView,
  type ResolvedModule,
  type ResolvedSetting,
  resolveModule,
  resolveSetting,
  type SettingIssue,
  type SettingLayers,
  type SettingViewEntry,
  type StoredValue,
} from './resolve.ts';
export { settingsForTenants } from './shown.ts';
export {
  MAX_VALUE_BYTES,
  type SettingCheck,
  type SettingProblem,
  summarizeProblems,
  validateSetting,
} from './validate.ts';
