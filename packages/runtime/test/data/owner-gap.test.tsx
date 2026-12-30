// Who is signed in, between the drawing of a component and the task in which React attaches the
// listener of `useSyncExternalStore`: another user who comes in between is drawn when the task ends.
import type { QueryClient } from '@tanstack/react-query';
import { StrictMode, useLayoutEffect, useState } from 'react';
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
const { followOwner } = await import('../../src/data/cache.ts');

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

function Name({ children }: { children?: React.ReactNode }) {
  useOwnerOf(client);
  drawn += 1;
  return (
    <p>
      {client.getQueryData<{ user: { id: string } }>(['me'])?.user.id}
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
  expect(heard.most).toBe(2);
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
