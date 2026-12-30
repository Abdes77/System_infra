// What the other packages may use of managed advertising accounts (track TADM); `@erp/server` gives it on.
export { accountName } from './account-name.ts';
export { type PlatformLink, platformLink } from './links.ts';
export {
  DETAIL_MEMBERS,
  type DetailMember,
  REQUIRED_MEMBERS,
} from './members.ts';
export { REQUEST_REASONS, type RequestReason } from './reasons.ts';
export { REQUEST_STATES, type RequestState } from './request.ts';
export {
  MANAGED_PLATFORMS,
  type ManagedPlatform,
  PLATFORM_RULES,
} from './rules.ts';
export {
  type ManagedSettings,
  type SettingKey,
  settingOf,
  settingSchemas,
} from './settings.ts';
export {
  type AdsTaskCode,
  putAdsTask,
  TASKS,
  taskRule,
  taskText,
} from './tasks.ts';
export { managedText } from './text.ts';
export { tradeOf, trades } from './trades.ts';
