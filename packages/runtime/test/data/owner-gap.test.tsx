// Who is signed in, between the drawing of a component and the task in which React attaches the
// listener of `useSyncExternalStore`: another user who comes in between is drawn when the task ends.
import type { QueryClient } from '@tanstack/react-query';
import { Activity, StrictMode, Suspense, use, useLayoutEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;

const heard = vi.hoisted(() => ({ live: 0, most: 0 }));
vi.mock('../../src/data/cache.ts', async (original) => {
  const real = await original<typeof import('../../src/data/cache.ts')>();
  return {
    ...real,
    onOwner: (client: QueryClient, listener: () => void) => {
      const stop = real.onOwner(client, listener);
      let on = true;
      heard.live += 1;
      heard.most = Math.max(heard.most, heard.live);
      return () => {
        if (on) heard.live -= 1;
        on = false;
        stop();
      };
    },
  };
});

const { createRuntimeQueryClient } = await import('../../src/data/index.ts');
const { RuntimeDataProvider, useOwnerOf } = await import('../../src/data/RuntimeDataProvider.tsx');
const { followOwner, offlineOf } = await import('../../src/data/cache.ts');

const meOf = (id: string) => ({ user: { id }, tenant: { id: 't1' } });
let client: QueryClient;
let host: HTMLElement;
let root: Root;
let drawn = 0;

beforeEach(() => {
  client = createRuntimeQueryClient({ owner: meOf('first') as never });
  followOwner(client);
  client.setQueryData(['me'], meOf('first'));
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  drawn = 0;
  heard.live = 0;
  heard.most = 0;
});
afterEach(() => {
  root.unmount();
  host.remove();
});

function Name({ children, of = client }: { children?: React.ReactNode; of?: QueryClient }) {
  useOwnerOf(of);
  drawn += 1;
  return (
    <p>
      {of.getQueryData<{ user: { id: string } }>(['me'])?.user.id}
      {children}
    </p>
  );
}
/** Resolves in the microtasks behind the first drawing, before React's effects have run. */
const firstDrawing = () =>
  new Promise<void>((resolve) => {
    const observer = new MutationObserver(() => {
      observer.disconnect();
      resolve();
    });
    observer.observe(host, { childList: true, subtree: true });
  });
/** The same for a drawing after it, also one that only changes a text or a style. */
const nextDrawing = () =>
  new Promise<void>((resolve) => {
    const observer = new MutationObserver(() => {
      observer.disconnect();
      resolve();
    });
    const all = { childList: true, subtree: true, characterData: true, attributes: true };
    observer.observe(host, all);
  });
const endOfTask = async () => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};
const laterTasks = () => new Promise((resolve) => setTimeout(resolve, 50));

it.each(['plain', 'strict'])('draws the second when the task ends (%s)', async (mode) => {
  const drawing = firstDrawing();
  root.render(mode === 'strict' ? <StrictMode children={<Name />} /> : <Name />);
  await drawing;
  expect(host.textContent).toBe('first');
  client.setQueryData(['me'], meOf('second'));
  await endOfTask();
  expect(host.textContent).toBe('second');
});

it('sees a change made after it was read and before it listened', async () => {
  function Changes() {
    useLayoutEffect(() => {
      client.setQueryData(['me'], meOf('second'));
    }, []);
    return null;
  }
  const drawing = firstDrawing();
  root.render(
    <Name>
      <Changes />
    </Name>,
  );
  await drawing;
  expect(host.textContent).toBe('second');
});

it.each(['plain', 'strict'])('keeps one listener, and none after it is gone (%s)', async (mode) => {
  root.render(mode === 'strict' ? <StrictMode children={<Name />} /> : <Name />);
  await vi.waitFor(() => expect(host.textContent).toBe('first'));
  await laterTasks();
  expect(heard.most).toBe(1);
  expect(heard.live).toBe(1);
  root.render(null);
  await vi.waitFor(() => expect(host.textContent).toBe(''));
  await laterTasks();
  expect(heard.live).toBe(0);
  const before = drawn;
  client.setQueryData(['me'], meOf('second'));
  await laterTasks();
  expect(drawn).toBe(before);
});

it('stops listening when it goes before React has listened', async () => {
  const drawing = firstDrawing();
  root.render(<Name />);
  await drawing;
  root.unmount();
  await laterTasks();
  expect(heard.live).toBe(0);
  root = createRoot(host);
});

it('draws a later change once', async () => {
  root.render(<Name />);
  await vi.waitFor(() => expect(host.textContent).toBe('first'));
  await laterTasks();
  const before = drawn;
  client.setQueryData(['me'], meOf('second'));
  await endOfTask();
  expect(host.textContent).toBe('second');
  expect(drawn).toBe(before + 1);
});

it.each(['its own client', 'another client'])(
  'the runtime draws nothing of the first when the task ends (%s)',
  async (learns) => {
    const full = (id: string) => ({
      user: { id, email: `${id}@b.c`, name: id },
      tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
      roles: [],
      grants: {},
      features: [],
      permissionsVersion: 1,
      configVersion: 1,
    });
    client.setQueryData(['me'], full('first'));
    const other = createRuntimeQueryClient({ owner: full('first') as never });
    followOwner(other);
    const api = { me: { get: () => new Promise(() => {}) } };
    const Draft = () => {
      const [text] = useState(() => `half-written by ${ownerNow}`);
      return <p>{text}</p>;
    };
    let ownerNow = 'first';
    const drawing = firstDrawing();
    root.render(
      <RuntimeDataProvider api={api as never} queryClient={client}>
        <Draft />
      </RuntimeDataProvider>,
    );
    await drawing;
    expect(host.textContent).toBe('half-written by first');
    ownerNow = 'second';
    (learns === 'its own client' ? client : other).setQueryData(['me'], full('second'));
    await endOfTask();
    expect(host.textContent).not.toContain('first');
  },
);

it('keeps one listener when a Suspense hides it and shows it again', async () => {
  let ready = () => {};
  const wait = new Promise<void>((resolve) => (ready = resolve));
  let hide = (_: boolean) => {};
  const Waits = () => {
    const [waits, set] = useState(false);
    hide = set;
    if (waits) use(wait);
    return null;
  };
  root.render(
    <Suspense fallback="hidden">
      <Name />
      <Waits />
    </Suspense>,
  );
  await vi.waitFor(() => expect(host.textContent).toBe('first'));
  await laterTasks();
  hide(true);
  await vi.waitFor(() => expect(host.textContent).toContain('hidden'));
  await laterTasks();
  ready();
  await vi.waitFor(() => expect(host.textContent).toBe('first'));
  await laterTasks();
  expect(heard.live).toBe(1);
  expect(heard.most).toBe(1);
  const before = drawn;
  client.setQueryData(['me'], meOf('second'));
  await endOfTask();
  expect(host.textContent).toBe('second');
  expect(drawn).toBe(before + 1);
});

it('draws the last of several users who come in one tick in the gap', async () => {
  const drawing = firstDrawing();
  root.render(<Name />);
  await drawing;
  for (const id of ['second', 'third', 'fourth']) client.setQueryData(['me'], meOf(id));
  await endOfTask();
  expect(host.textContent).toBe('fourth');
});

// All clients of a page change at one moment, so the listener on the client before hears it as well.
it('guard: is told at once when it is given another client', async () => {
  const next = createRuntimeQueryClient({ owner: meOf('first') as never });
  followOwner(next);
  next.setQueryData(['me'], meOf('first'));
  root.render(<Name />);
  await vi.waitFor(() => expect(host.textContent).toBe('first'));
  await laterTasks();
  const drawing = nextDrawing();
  root.render(<Name of={next}> of the next client</Name>);
  await drawing;
  expect(host.textContent).toBe('first of the next client');
  next.setQueryData(['me'], meOf('second'));
  await endOfTask();
  expect(host.textContent).toBe('second of the next client');
  await laterTasks();
  expect(heard.live).toBe(1);
});

/** The offline use of the first user, as far as the provider asks for it. */
const offline = {
  owner: meOf('first'),
  connection: { state: () => 'online', subscribe: () => () => {} },
  pending: () => ({}),
  subscribe: () => () => {},
  source: { open: () => false },
};

it('takes the offline use of somebody else away in the gap, from a client of nobody', async () => {
  const nobodys = createRuntimeQueryClient();
  let atFirst: unknown;
  const Learns = () => {
    useLayoutEffect(() => {
      atFirst = offlineOf(nobodys);
      nobodys.setQueryData(['me'], meOf('second'));
    }, []);
    return <p>waiting</p>;
  };
  const drawing = firstDrawing();
  root.render(
    <RuntimeDataProvider
      api={{ me: { get: () => new Promise(() => {}) } } as never}
      queryClient={nobodys}
      offline={offline as never}
      fallback={<Learns />}
    >
      {null}
    </RuntimeDataProvider>,
  );
  await drawing;
  expect(atFirst).toBe(offline);
  expect(offlineOf(nobodys)).toBeUndefined();
});

it.each(['plain', 'strict'])('the same when the offline use came later (%s)', async (mode) => {
  const nobodys = createRuntimeQueryClient();
  const page = (given: typeof offline | undefined, text: string) => {
    const provider = (
      <RuntimeDataProvider
        api={{ me: { get: () => new Promise(() => {}) } } as never}
        queryClient={nobodys}
        {...(given ? { offline: given as never } : {})}
        fallback={<p>{text}</p>}
      >
        {null}
      </RuntimeDataProvider>
    );
    return mode === 'strict' ? <StrictMode>{provider}</StrictMode> : provider;
  };
  root.render(page(undefined, 'before'));
  await vi.waitFor(() => expect(host.textContent).toBe('before'));
  await laterTasks();
  const drawing = nextDrawing();
  root.render(page(offline, 'after'));
  await drawing;
  expect(offlineOf(nobodys)).toBe(offline);
  nobodys.setQueryData(['me'], meOf('second'));
  await endOfTask();
  expect(offlineOf(nobodys)).toBeUndefined();
});

it('covers the gap anew after a client of nobody, which hears of no other user', async () => {
  const nobodys = createRuntimeQueryClient();
  followOwner(nobodys);
  root.render(<Name of={nobodys}>nobody</Name>);
  await vi.waitFor(() => expect(host.textContent).toBe('nobody'));
  await laterTasks();
  const drawing = nextDrawing();
  root.render(<Name />);
  await drawing;
  expect(host.textContent).toBe('first');
  client.setQueryData(['me'], meOf('second'));
  await endOfTask();
  expect(host.textContent).toBe('second');
});

it('covers the gap anew when an Activity shows it again', async () => {
  const page = (mode: 'visible' | 'hidden') => (
    <Activity mode={mode}>
      <Name />
    </Activity>
  );
  const shown = () => host.querySelector('p')?.style.display !== 'none';
  root.render(page('visible'));
  await vi.waitFor(() => expect(host.textContent).toBe('first'));
  await laterTasks();
  root.render(page('hidden'));
  await vi.waitFor(() => expect(shown()).toBe(false));
  await laterTasks();
  expect(heard.live).toBe(0);
  const drawing = nextDrawing();
  root.render(page('visible'));
  await drawing;
  expect(shown()).toBe(true);
  client.setQueryData(['me'], meOf('second'));
  await endOfTask();
  expect(host.textContent).toBe('second');
});
