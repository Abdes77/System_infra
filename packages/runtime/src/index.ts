// @erp/runtime: what runs the pages (docs/ARCHITECTURE.md section 9): the data layer, the page
// runtime (`AppRuntime`, `PageView`, `DrawerHost`, `ModalHost`), the navigation and the six actions.

export { AppRuntime, type AppRuntimeProps } from './AppRuntime.tsx';
export {
  type ActionEnv,
  createActionRunner,
  resolveOperand,
  runAction,
} from './actions.ts';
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
export {
  loadPage,
  type PageSource,
  PREFETCH_STALE_MS,
  type PrefetchMe,
  prefetchPage,
} from './nav/prefetch.ts';
export { RuntimeShell, type RuntimeShellProps } from './nav/RuntimeShell.tsx';
export { OWN_PAGE_SUFFIX, toNavItems } from './nav/toNav.ts';
export { WARM_IDLE_FALLBACK_MS, WARM_SETTLE_MS, warmApp } from './nav/warm.ts';
export * from './offline/index.ts';
export * from './print/index.ts';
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

/** The recorder (Q46.78), fetched when it is first used: the start of the app stays without it. */
export const loadRecorder = () => import('./assistant/recorder.ts');
