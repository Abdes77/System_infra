// The unit dialog of `/settings/organisation` says why a save was refused: a warehouse that is set
// up keeps its kind (`warehouse_in_use`, step T16CS05b), in words of the catalog and not with the
// general "was not saved".
import { readFileSync } from 'node:fs';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { OrganisationPage } from '../src/views/settings/organisation.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as {
  shell: { organisation: { errors: Record<string, string> } };
};
const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });

const UNIT = {
  id: '018f3c00-0000-7000-8000-000000000001',
  parentId: null,
  kind: 'warehouse' as const,
  code: null,
  name: { en: 'North' },
  archived: false,
  version: 1,
};

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const button = (label: string): HTMLButtonElement => {
  const found = [...document.querySelectorAll('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent) === label,
  );
  if (!found) throw new Error(`no button "${label}"`);
  return found;
};

it('names the refusal of another kind for a warehouse that is set up', async () => {
  const save = () =>
    Promise.reject(
      Object.assign(new Error('refused'), {
        code: 'VALIDATION',
        data: { issues: [{ path: 'kind', code: 'warehouse_in_use' }] },
      }),
    );
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <OrganisationPage units={[UNIT]} failed={false} save={save} />
      </I18nextProvider>,
    );
  });
  await act(async () => button('Edit North').click());
  await act(async () => button('Save').click());
  const text = en.shell.organisation.errors.warehouse_in_use;
  expect(text).toBeTruthy();
  expect(document.querySelector('[role="dialog"] [role="alert"]')?.textContent).toBe(text);
});
