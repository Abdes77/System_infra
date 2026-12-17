// @erp/settings-registry: a module declares each of its settings once, a typed value plus a form
// description from the same builder call (design part 37, M1, M6). Pure and browser-safe: no
// database, no network, no Node built-in, nothing of @erp/server; test/entry.test.ts proves it.
export {
  createRegistry,
  defineModule,
  defineSetting,
  type ModuleSettings,
  SETTING_LAYERS,
  type SettingDeclaration,
  type SettingLayer,
  type SettingSpec,
  type SettingsRegistry,
  type StoredLayer,
} from './define.ts';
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
  MAX_VALUE_BYTES,
  type SettingCheck,
  type SettingProblem,
  validateSetting,
} from './validate.ts';
