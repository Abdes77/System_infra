// The drawer's code cannot be loaded: it is said, and the next press asks for it anew.
import { I18nextProvider } from '@erp/i18n';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { allGrants, type BuilderApi, type DraftSource, type DraftState } from '../../src';
import { useAssist } from '../../src/assist/entry.tsx';
import { i18n } from '../forms/helpers.tsx';

const loads = vi.hoisted(() => ({ count: 0 }));
vi.mock('../../src/assist/AssistPanel.tsx', () => {
  loads.count += 1;
  if (loads.count === 1) throw new TypeError('Failed to fetch dynamically imported module');
  return { default: () => <p data-slot="assist-panel">drawer</p> };
});

const api = { me: { get: async () => ({ user: { id: 'user-a' } }) } } as unknown as BuilderApi;
const source = { propose: async () => ({}) } as unknown as DraftSource;
const state = { grants: allGrants() } as unknown as DraftState;

function Host() {
  const assist = useAssist({
    api,
    source,
    state,
    features: [],
    userId: 'user-a',
    saving: false,
    openPageId: null,
  });
  return (
    <main>
      {assist.button}
      {assist.drawer}
    </main>
  );
}

it('says that the drawer could not be loaded, keeps the builder, and loads it at the next press', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <Host />
      </I18nextProvider>,
    ),
  );
  const press = async () => {
    await act(async () => host.querySelector('button')?.click());
  };
  const slot = (name: string) => host.querySelector(`[data-slot="${name}"]`);
  await press();
  await vi.waitFor(() => expect(slot('assist-not-loaded')).not.toBeNull());
  expect(slot('assist-not-loaded')?.getAttribute('role')).toBe('alert');
  expect(slot('assist-not-loaded')?.textContent).toBe(
    String(i18n.getFixedT(null, 'common')('serviceUnavailable')),
  );
  expect(slot('assist-open')).not.toBeNull();

  await press();
  await vi.waitFor(() => expect(slot('assist-panel')).not.toBeNull());
  expect(slot('assist-not-loaded')).toBeNull();
  expect(loads.count).toBe(2);
  await act(async () => root.unmount());
  host.remove();
});
