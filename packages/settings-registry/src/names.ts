// Names a declaration is built from: module, key and catalog label keys (design part 37, M6;
// autobuild/SPEC.md Q37.120). Labels are catalog keys, never text (CLAUDE.md, "Text and layout").

/** A module name: lower-case letters, digits and underscores, starting with a letter, 1 to 40. */
export const MODULE_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;
/** A setting key: dotted lower-case segments, 1 to 64 characters in all. */
export const KEY_PATTERN = /^(?=.{1,64}$)[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/;
/** A catalog key: `<namespace>:<dotted.path>`. */
export const LABEL_KEY_PATTERN = /^[a-z][A-Za-z0-9_]*:[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*$/;

/** A declaration or a field that breaks a rule of this package. Thrown when a module loads. */
export class SettingDeclarationError extends Error {
  override name = 'SettingDeclarationError';
}

/** Throws unless `value` is a catalog key; `what` names the place for the message. */
export function assertLabelKey(value: unknown, what: string): asserts value is string {
  if (typeof value !== 'string' || !LABEL_KEY_PATTERN.test(value)) {
    throw new SettingDeclarationError(`${what} must be a catalog key (namespace:dotted.path).`);
  }
}
