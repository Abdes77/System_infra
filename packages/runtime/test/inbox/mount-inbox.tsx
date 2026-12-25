// The hooks of `useInbox()` in a component of a page, over the client of `stand-in.ts`, for the
// tests of the data layer: no block, no markup. Fake timers must be on.
import { type InboxAccess, type PageScope, useInbox } from '@erp/blocks';
import { focusManager, type QueryClient } from '@tanstack/react-query';
import { act, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
// The layer is a chunk of its own: loaded here, so that no test waits for the transform.
import '../../src/data/inbox/access.ts';
import {
  createRuntimeQueryClient,
  RuntimeDataProvider,
  type RuntimeExtension,
} from '../../src/index.ts';
import { flush } from '../data/helpers.tsx';
import { type Access, templateRecordTypes } from '../mount-block.tsx';
import type { StandIn } from './stand-in.ts';

export interface MountedInbox<R> {
  client: QueryClient;
  /** What the hooks gave in the last render. */
  now(): R;
  /** How often the component was drawn. */
  renders(): number;
  /** The configuration gives the member other rights while the page stands. */
  setAccess(access: Access): Promise<void>;
  unmount(): Promise<void>;
}

export async function mountInbox<R>(
  standIn: StandIn,
  use: (inbox: InboxAccess) => R,
  options: {
    access?: Access;
    client?: QueryClient;
    /** Hooks of a second component beside the first, which `renders` does not count. */
    beside?: (inbox: InboxAccess) => void;
  } = {},
): Promise<MountedInbox<R>> {
  const pageWith = (access?: Access): PageScope => ({
    pageId: 'page',
    scope: { user: { id: null }, now: '', page: {}, vars: {} },
    recordTypes: templateRecordTypes(access),
    setVariable() {},
  });
  let page = pageWith(options.access);
  const extension: RuntimeExtension = { usePageScope: () => page };
  let last: { value: R } | undefined;
  let renders = 0;
  function Probe() {
    const inbox = useInbox();
    if (!inbox) throw new Error('the runtime offers no inbox');
    last = { value: use(inbox) };
    renders += 1;
    return null;
  }
  function Beside() {
    const inbox = useInbox();
    if (inbox) options.beside?.(inbox);
    return null;
  }
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const client = options.client ?? createRuntimeQueryClient();
  const draw = () =>
    act(async () => {
      root.render(
        <RuntimeDataProvider api={standIn.api} queryClient={client} extension={extension}>
          <Suspense>
            <Probe />
            {options.beside ? <Beside /> : null}
          </Suspense>
        </RuntimeDataProvider>,
      );
    });
  await draw();
  for (let i = 0; i < 200 && !last; i += 1) await flush();
  if (!last) throw new Error('the inbox was not drawn');
  await flush();
  return {
    client,
    now: () => (last as { value: R }).value,
    renders: () => renders,
    setAccess: async (access) => {
      page = pageWith(access);
      await draw();
    },
    unmount: async () => {
      await act(async () => root.unmount());
      host.remove();
    },
  };
}

/** The tab is hidden, or back on the screen. */
export const setVisible = (visible: boolean): Promise<void> =>
  act(async () => focusManager.setFocused(visible));
