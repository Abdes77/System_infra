// Pages with an address of their own that are found by file: `screens/<address>.tsx`, dots for
// slashes, a part that begins with `$` for a parameter (`settings.posts.$id.tsx` is
// `/settings/posts/$id`, read with `useParams({ strict: false })`). A file exports:
// - `default`: the page;
// - `loadData?`: as `pageChunk` takes it;
// - `entry?`: the key of the entry whose right it follows, needed for a page under another one and
//   for one whose module is sold apart;
// - `access?: 'member'`: every signed-in member may open it (his own account);
// - `Pending?`: the loading text while its data is slow.
// Without `entry` and `access` the entry is the one whose `to` is this address. A file with neither,
// whose address no registered entry has, opens for nobody. Each file is a chunk of its own.
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { type AnyRoute, createRoute } from '@tanstack/react-router';
import { type ComponentType, useEffect, useState } from 'react';
import { meQuery, queryClient } from './api';
import { askAnew, type GateInput, gateOf } from './gate';
import { isAppHost } from './host';
import { pageChunk } from './page-chunk';
import { cachedMe } from './page-data';
import { NotFound } from './views/not-found';

/** The page of a module the workspace does not have (`/module/<key>`, a locked screen or page). */
export const ModuleView = pageChunk(
  () => import('./views/module'),
  (m) => m.ModulePage,
);

/** What a screen file may export beside `default` and `loadData`. */
interface ScreenModule {
  default: ComponentType;
  entry?: string;
  access?: 'member';
  Pending?: ComponentType;
}

/** The address a file of `screens/` stands for. */
export function screenPath(file: string): string {
  const name = file.slice(file.lastIndexOf('/') + 1).replace(/\.tsx$/, '');
  return `/${name.split('.').join('/')}`;
}

function Loading() {
  const { t } = useTranslation('common');
  return <p className="text-sm text-muted-foreground">{t('loading')}</p>;
}

/**
 * Where the answer is not known: `me` is read anew, and only that fresh answer may lead to the
 * not-found page: one that still cannot say. A fresh answer that can is in the cache before the
 * screen is told of it (the query tells its readers a tick later), so what is said here is read
 * from the cache, never from "the read is over" alone.
 */
function Unknown({ input }: { input: () => GateInput }) {
  const { t } = useTranslation('shell');
  const [state, setState] = useState<'asking' | 'answered' | 'failed'>('asking');
  useEffect(() => {
    if (state !== 'asking') return;
    let gone = false;
    void askAnew().then((read) => {
      if (!gone) setState(read ? 'answered' : 'failed');
    });
    return () => {
      gone = true;
    };
  }, [state]);
  if (state === 'answered') {
    return gateOf(cachedMe(), input()) === 'unknown' ? <NotFound /> : <Loading />;
  }
  if (state === 'asking') return <Loading />;
  return (
    <div role="alert" className="flex flex-col items-start gap-2">
      <p>{t('modules.loadFailed')}</p>
      <Button type="button" variant="outline" onClick={() => setState('asking')}>
        {t('modules.retry')}
      </Button>
    </div>
  );
}

function screen(importer: () => Promise<unknown>, path: string) {
  let mod: ScreenModule | undefined;
  const chunk = pageChunk(
    async () => {
      mod = (await importer()) as ScreenModule;
      return mod;
    },
    (m) => m.default,
  );
  const gateInput = (): GateInput => ({ path, entry: mod?.entry, access: mod?.access });

  /** The route's loader: the chunk, then the gate, then the data of a page that is open. */
  const load = async (): Promise<void> => {
    if (isAppHost()) return;
    await chunk.load(undefined, async () => {
      let verdict = gateOf(cachedMe(), gateInput());
      if (verdict === 'unknown' && (await askAnew())) verdict = gateOf(cachedMe(), gateInput());
      if (typeof verdict === 'object') await ModuleView.load();
      return verdict === 'open';
    });
  };

  function Screen() {
    chunk.ready();
    // The app's client, where the loader and the sign-in check put `me`; a new answer asks again.
    const me = useQuery(meQuery(), queryClient).data;
    const verdict = gateOf(me, gateInput());
    if (verdict === 'unknown') return <Unknown input={gateInput} />;
    if (verdict === 'closed') return <NotFound />;
    if (verdict !== 'open') return <ModuleView moduleKey={verdict.locked} />;
    const Page = chunk as ComponentType;
    return <Page />;
  }

  function Pending() {
    const Own = mod?.Pending;
    return Own ? <Own /> : <Loading />;
  }

  return { load, Screen, Pending };
}

/** One lazy route under `parent` for each file of `import.meta.glob('./screens/*.tsx')`. */
export function screenRoutes<P extends AnyRoute>(
  modules: Record<string, () => Promise<unknown>>,
  parent: P,
) {
  return Object.entries(modules).map(([file, importer]) => {
    const path = screenPath(file);
    const { load, Screen, Pending } = screen(importer, path);
    return createRoute({
      getParentRoute: () => parent,
      path,
      // Every visit waits for the chunk and fresh data (QNAV2.1).
      gcTime: 0,
      loader: load,
      pendingComponent: Pending,
      component: () => (isAppHost() ? <NotFound /> : <Screen />),
    });
  });
}
