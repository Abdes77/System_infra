// @erp/site: a website of a tenant as data, and the parts it is made of. Pure: no database,
// network, clock, randomness, `process` or `node:` module. Add each new name here by name, never
// as a star export. The example sites are at `@erp/site/examples` and never exported here.

export { dirOf } from '@erp/i18n/text';
export { readAddress, type SiteAddress } from './address.ts';
export { canonicalSite } from './canonical.ts';
export {
  applySiteChanges,
  diffSites,
  type SiteChange,
  type SiteChangeCode,
  SiteChangeError,
  siteChangeSchema,
} from './changes.ts';
export {
  checkSite,
  SITE_PROBLEM_CODES,
  type SiteCheckOptions,
  type SiteCheckResult,
  type SiteProblem,
} from './check/index.ts';
export { contrast, designFrom, SITE_COLOR_PAIRS, weakPairs } from './colors.ts';
export { SITE_FONTS, siteCss } from './css.ts';
export type {
  SiteColorRole,
  SiteColors,
  SiteDesign,
  SiteDoc,
  SiteLegal,
  SitePage,
  SiteSection,
  Text,
} from './doc.ts';
export { SITE_COLOR_ROLES, siteColorsSchema, siteDocSchema } from './doc.ts';
export type {
  FoundField,
  SiteAction,
  SiteFieldKind,
  SiteFieldMeta,
  SiteImage,
} from './fields.ts';
export {
  actionField,
  addressField,
  emailField,
  fieldsOf,
  imageField,
  keyField,
  markdownField,
  phoneField,
  plainField,
  siteFields,
  textField,
  timeField,
} from './fields.ts';
export {
  COLOR_PATTERN,
  ID_PATTERN,
  isCleanText,
  KEY_PATTERN,
  LANGUAGE_PATTERN,
  PHONE_PATTERN,
  SITE_LIMITS,
  TIME_PATTERN,
} from './limits.ts';
export type { PartDef, PartRenderInput, PartSite, SiteBase, TextSlot } from './part.ts';
export { definePart } from './part.ts';
export { PARTS } from './parts/index.ts';
export { type PlansCurrent, plansCurrentSchema } from './parts/plans/current.ts';
export { pictureWidths, SITE_IMAGE_WIDTHS } from './pictures.ts';
export { ConsentForm, type ConsentState, type DoorAsks } from './render/consent.tsx';
export {
  type ConsentPageInput,
  renderConsentPage,
  renderPage,
  type SiteData,
} from './render/page.tsx';
export { siteText } from './text.ts';
export {
  ANSWER_COOKIE,
  ANSWER_SECTION,
  type Answer,
  BEACON,
  type Channel,
  type EventKind,
  eventOf,
  readAnswer,
  type SiteEvent,
  type Standing,
  standing,
  VISITOR_COOKIE,
  WORDING,
  writeAnswer,
  YES_DAYS,
} from './words.ts';
