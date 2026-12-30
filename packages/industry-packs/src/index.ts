// @erp/industry-packs: the industry-pack format (design part 48). A pack is data that gives a
// workspace its industry's words, classes and fields. The package is pure: no Node built-in, no
// input or output, no clock, no randomness; a file under `src` imports only a relative path inside
// `src` and `zod` (`test/imports.test.ts` names the two exceptions), so it runs the same in the
// browser, on the server and in a tool. Plain `node` loads this file by type stripping, so use only
// erasable TypeScript: no `enum`, no `namespace`, no constructor parameter properties, no
// decorators; `import type` / `export type` for types; relative imports name the file with its
// extension. An industry's own words stand only in `packs/` and `fixtures/`, never in `src`.
// Add each new name here by name, never as a star export.

export { checkPack, packRefs } from './check/index.ts';
export { ICON_NAMES } from './icons.ts';
export type {
  CheckName,
  ModuleKey,
  PackFieldType,
  PackIssueCode,
  PublicUnitColumn,
  Purpose,
  UnitFieldKey,
  UnitStateKey,
} from './lists.ts';
export {
  CHECK_NAMES,
  FIXED_STATES,
  MODULE_KEYS,
  MODULE_RANKS,
  MODULES_BY_CONSENT,
  PACK_FIELD_TYPES,
  PACK_ISSUE_CODES,
  PACK_LIMITS,
  PUBLIC_UNIT_COLUMNS,
  PURPOSES,
  RESERVED_PREFIXES,
  UNIT_FIELDS,
  UNIT_STATES,
} from './lists.ts';
export { packObjects, publicUnitFields } from './objects.ts';
export { PACKS } from './packs.ts';
export type { CompiledPattern } from './pattern.ts';
export { isCheckName, matchesPattern, parsePattern } from './pattern.ts';
export type { PackRegistry, PackRegistryIssue } from './registry.ts';
export { createPackRegistry, PackRegistryError, shippedPacks } from './registry.ts';
export { looksLikeAddress } from './sections/address.ts';
export { defineSection } from './sections/define.ts';
export { checkedBy, outsideLink, startingAmount, startingPercent } from './sections/helpers.ts';
export { SECTION_KEYS, SECTIONS } from './sections/index.ts';
export { classRef, fieldRef, identifierRef } from './sections/refs.ts';
export type {
  CapName,
  FormName,
  IconName,
  IndustryPack,
  LanguageMap,
  Measure,
  ModuleRef,
  PackAi,
  PackClass,
  PackEquipment,
  PackField,
  PackFieldBody,
  PackIdentifier,
  PackIssue,
  PackObject,
  PackOption,
  PackRefs,
  PackRoleSet,
  PackStates,
  PackUnit,
  Section,
  WordForms,
  Words,
  WordView,
} from './types.ts';
export type { WordDefinition, WordFormFault } from './words/define.ts';
export { defineWord, wordFormFault } from './words/define.ts';
export { WORD_FORMS, WORD_KEYS, WORDS } from './words/index.ts';
export type { WordUse } from './words/resolve.ts';
export { resolveWords, wordsFor, wordsIn } from './words/resolve.ts';
