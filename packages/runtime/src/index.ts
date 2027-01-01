// @erp/runtime: what runs the pages (docs/ARCHITECTURE.md section 9): the data layer, the page
// runtime (`AppRuntime`, `PageView`, `DrawerHost`, `ModalHost`), the navigation and the six actions.
import { lazy } from 'react';

export { AppRuntime, type AppRuntimeProps } from './AppRuntime.tsx';
export {
  type ActionEnv,
  createActionRunner,
  resolveOperand,
  runAction,
} from './actions.ts';
export type { AssistantApi, AssistantRunnerOptions } from './assistant/client.ts';
export type {
  AssistantFilesClient,
  FileNotPreparedError,
  PreparedFile,
} from './assistant/files.ts';
export type {
  Recorded,
  RecorderError,
  RecorderErrorCode,
  Recording,
} from './assistant/recorder.ts';
export * from './data/index.ts';
// Named here as well: the change feed's listeners for other parts (docs/design/part-06.md 4.1).
export { onFeed, useFeedSubject } from './data/index.ts';
export * from './device/index.ts';
/** Files for the assistant (`prepareFile`, `sendFile`); their code is loaded only when used. */
export const loadAssistantFiles = () => import('./assistant/files.ts');
/**
 * The turns with the assistant (`createAssistantRunner`, `speakable`, `createTypedParts`); their
 * code is loaded only when used. Whoever uses the runner offers `goOn` or `cancel` for a turn that
 * stays `working` after an error (see `createAssistantRunner`).
 */
export const loadAssistantRunner = () => import('./assistant/client.ts');
export { navIcon } from './nav/icons.ts';
export {
  type LandingOptions,
  landingPageOf,
  lockedPagesOf,
  TODAY_PAGE_KEY,
} from './nav/landing.ts';
export { type MenuOptions, menuOf, type OwnOrder } from './nav/menu.ts';
export {
  loadPage,
  type PageSource,
  PREFETCH_STALE_MS,
  type PrefetchMe,
  prefetchPage,
} from './nav/prefetch.ts';
export { RuntimeShell, type RuntimeShellProps } from './nav/RuntimeShell.tsx';
export { detailHref } from './nav/record-href.ts';
export { type ShellText, type ShellTexts, useShellTexts } from './nav/texts.ts';
export { OWN_PAGE_SUFFIX, toNavItems } from './nav/toNav.ts';
export { WARM_IDLE_FALLBACK_MS, WARM_SETTLE_MS, warmApp } from './nav/warm.ts';
export * from './offline/index.ts';
export * from './offline-app/index.ts';
export { type OwnPageEntry, ownPageHref, ownPageIdOf, withOwnPages } from './personal/pages.ts';
export {
  loadPersonalCode,
  ownPagesOf,
  type PersonalLayer,
  personalLayer,
  personalOf,
  withPersonalLayout,
} from './personal/usePersonal.ts';
export * from './print/index.ts';
/** Draws a screen of the assistant, showing only; its code is loaded with the first one drawn. */
export const AnswerScreen = lazy(() => import('./render/AnswerScreen.tsx'));
export { BlockTree, isVisible } from './render/BlockTree.tsx';
export { useOpenPage, useRuntime } from './render/context.tsx';
export { DrawerHost } from './render/DrawerHost.tsx';
export {
  coerceParam,
  DRAWER_PARAM,
  DRAWER_PARAM_PREFIX,
  drawerHref,
  MODAL_PARAM,
  MODAL_PARAM_PREFIX,
  modalHref,
  pageHref,
  pageIdOf,
  parseHref,
  type RuntimeLocation,
  readParams,
} from './render/location.ts';
export { ModalHost } from './render/ModalHost.tsx';
export { initialVars } from './render/OpenPageProvider.tsx';
export { PageNotFound, PageView, type PageViewProps } from './render/PageView.tsx';
export { actionTargets, openablePages } from './render/reach.ts';
export { type RecordPage, type RecordPageSource, recordPageOf } from './render/record-page.ts';
/** "Share" beside a screen of the assistant, with its form; loaded with the first one drawn. */
export const ShareScreen = lazy(() => import('./share/ShareScreen.tsx'));

/** The recorder (Q46.78), fetched when it is first used: the start of the app stays without it. */
export const loadRecorder = () => import('./assistant/recorder.ts');
