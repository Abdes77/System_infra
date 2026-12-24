// The page runtime (docs/ARCHITECTURE.md §9): takes the resolved configuration, a block registry
// and the API client, and provides the data (`RuntimeDataProvider`), the scope of each open page
// and the actions. Navigation and pages are drawn from the configuration alone, so a new block
// type needs no change here, and the builder's preview passes another configuration to the same
// component.
import type { BlockRegistry } from '@erp/blocks';
import type { ResolvedConfig } from '@erp/config';
import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import {
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  dependentsFromTypes,
  type RuntimeApi,
  RuntimeDataProvider,
  type RuntimeExtension,
} from './data/index.ts';
import { withoutUnpublished } from './data/unpublished.ts';
import type { DeviceBoot } from './device/boot.ts';
import { warmApp } from './nav/warm.ts';
import type { OfflineRuntime } from './offline-app/runtime.ts';
import { PageCtx, RuntimeCtx, type RuntimeShared } from './render/context.tsx';
import { DrawerHost } from './render/DrawerHost.tsx';
import { parseHref } from './render/location.ts';
import { ModalHost } from './render/ModalHost.tsx';
import { PageView } from './render/PageView.tsx';
import { openablePages } from './render/reach.ts';

export interface AppRuntimeProps {
  config: ResolvedConfig;
  registry: BlockRegistry;
  api: RuntimeApi;
  /**
   * The current path with its query string (`/p/<id>?…`), from the app's router. Without it the
   * runtime follows the browser's address itself (`history.pushState`, `popstate`).
   */
  location?: string;
  /** Goes to a path with its query string; required together with `location`. */
  navigate?: (href: string) => void;
  /** What is shown inside the runtime; by default the `PageView` of the address. */
  children?: ReactNode;
  /** Shown until the runtime knows the user (`me.get`). */
  fallback?: ReactNode;
  /** A query client to use instead of a fresh one. */
  queryClient?: QueryClient;
  /** A start from the device copy (`bootDevice`); passed to `RuntimeDataProvider`. */
  device?: DeviceBoot;
  /** The builder's preview as oneself (`BlockRuntime.building`); off everywhere else. */
  building?: boolean;
  /** Offline use of this device (`startOffline`); passed to `RuntimeDataProvider`. */
  offline?: OfflineRuntime;
}

const currentHref = () =>
  typeof window === 'undefined' ? '/' : window.location.pathname + window.location.search;

/** The browser's address as state, for an app that passes no `location`. */
function useBrowserLocation(): [string, (href: string) => void] {
  const [href, setHref] = useState(currentHref);
  useEffect(() => {
    const onPop = () => setHref(currentHref());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const navigate = useCallback((to: string) => {
    window.history.pushState(null, '', to);
    setHref(currentHref());
  }, []);
  return [href, navigate];
}

/**
 * Blocks reach the open page's actions and scope through these (`useAction`, `usePageScope`;
 * `useScope` binds a view's filter to the open page).
 */
const extension: RuntimeExtension = {
  useAction(changes) {
    const page = useContext(PageCtx);
    return useMemo(
      () =>
        page?.runner ?? {
          ...changes,
          run: async (action) => {
            console.warn('action ignored: no page is open', action);
          },
        },
      [page, changes],
    );
  },
  usePageScope() {
    const page = useContext(PageCtx);
    if (!page) throw new Error('usePageScope must be used inside an open page');
    return page.pageScope;
  },
  useScope() {
    // Outside a page (a block of the builder's tray, the runtime's own parts) there is no scope.
    return useContext(PageCtx)?.pageScope.scope ?? null;
  },
};

/**
 * Warms the app once per start (`warmApp`); rendered only for a start with a device copy, so the
 * builder's preview, which passes no `device`, warms nothing.
 */
function Warm() {
  const client = useQueryClient();
  const rt = useContext(RuntimeCtx);
  // The warm-up starts once per mount, with the address and configuration of that moment.
  const first = useRef(rt);
  useEffect(() => (first.current ? warmApp(first.current, client) : undefined), [client]);
  return null;
}

export function AppRuntime({
  config,
  registry,
  api: given,
  location,
  navigate,
  children,
  fallback = null,
  queryClient,
  device,
  building = false,
  offline,
}: AppRuntimeProps) {
  const [browserHref, browserNavigate] = useBrowserLocation();
  const href = location ?? browserHref;
  const go = location !== undefined && navigate ? navigate : browserNavigate;
  const parsed = useMemo(() => parseHref(href), [href]);
  const openable = useMemo(() => openablePages(config), [config]);
  // What the change feed re-reads with a type: the types whose fields reference it.
  const recordTypes = config.recordTypes;
  // A preview: no record call names a field only the draft has. Otherwise the client as given.
  const api = useMemo(() => withoutUnpublished(given, recordTypes), [given, recordTypes]);
  const dependentsOf = useMemo(() => dependentsFromTypes(recordTypes), [recordTypes]);
  const shared = useMemo<RuntimeShared>(
    () => ({ config, registry, api, location: parsed, navigate: go, openable }),
    [config, registry, api, parsed, go, openable],
  );
  return (
    <RuntimeCtx.Provider value={shared}>
      <RuntimeDataProvider
        api={api}
        fallback={fallback}
        extension={extension}
        dependentsOf={dependentsOf}
        building={building}
        {...(config.views ? { views: config.views } : {})}
        {...(config.dataSources ? { dataSources: config.dataSources } : {})}
        {...(queryClient ? { queryClient } : {})}
        {...(device ? { device } : {})}
        {...(offline ? { offline } : {})}
      >
        {device ? <Warm /> : null}
        {children ?? <PageView />}
        <DrawerHost />
        <ModalHost />
      </RuntimeDataProvider>
    </RuntimeCtx.Provider>
  );
}
