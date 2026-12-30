// The code of a step's form cannot be loaded: the drawer says so in the form's place and stays, and
// opening the step again asks anew. A file of its own: the form must not have been loaded before.
import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { click } from '../forms/helpers.tsx';
import { button, dialog, openMenu, openWorkflows, press, settle } from './helpers.tsx';

const loads = vi.hoisted(() => ({ count: 0 }));
vi.mock('../../src/workflow-editor/steps/Wait.tsx', () => {
  loads.count += 1;
  if (loads.count === 1) throw new TypeError('Failed to fetch dynamically imported module');
  return { default: () => <p data-slot="wait-form">wait</p> };
});

it('says that the form of a step could not be loaded, and loads it when it is opened again', async () => {
  const { view, host } = await openWorkflows();
  await press((await openMenu(host, 'a_deal'))('Open'), 'Enter');
  const slot = (name: string) => dialog()?.querySelector(`[data-slot="${name}"]`);
  const openStep = async (shows: string) => {
    await press(host.querySelector<HTMLElement>('[data-slot="step-open"]'), 'Enter');
    await act(() => vi.waitFor(() => expect(slot(shows)).toBeTruthy()));
  };
  await openStep('section-not-loaded');
  expect(slot('section-not-loaded')?.getAttribute('role')).toBe('alert');
  // The rest of the drawer works: the name of the step is there.
  expect(slot('localized-row')).toBeTruthy();
  await click(button('Cancel', dialog() as HTMLElement));
  await settle();
  await openStep('wait-form');
  expect(slot('section-not-loaded')).toBeNull();
  view.unmount();
});
