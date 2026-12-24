// The module settings form through the real API client (TUI08): only oRPC's link is faked, so
// "Saved." is shown only when a request was sent, under the procedure's own name.
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const link = vi.hoisted(() => ({ calls: [] as [string, unknown][] }));

vi.mock('@orpc/client/fetch', () => ({
  RPCLink: class {
    async call(path: readonly string[], input: unknown) {
      const name = path.join('.');
      link.calls.push([name, input]);
      if (name === 'me.get') {
        return {
          features: ['core', 'settings.module'],
          grants: { customize: true },
          locked: false,
        };
      }
      if (name === 'settings.module.get') {
        return {
          module: 'shell',
          hash: 'h',
          issues: [],
          settings: [
            {
              key: 'greeting',
              labelKey: 'shell:navigation.desktop',
              helpKey: null,
              field: {
                kind: 'text',
                format: 'plain',
                multiline: false,
                minLength: 0,
                maxLength: 20,
              },
              default: 'Hello',
              scopes: ['tenant'],
              tenantEditable: true,
              value: 'Hello',
              source: 'default',
              inherited: { value: 'Hello', source: 'default' },
              tenant: null,
              tenantVersion: null,
            },
          ],
        };
      }
      if (name === 'settings.module.set') return { version: 1, changed: true };
      throw new Error(`no answer for ${name}`);
    }
  },
}));

import { queryClient } from '../src/api';
import { ModuleSettingsPage } from '../src/views/settings/module-settings/list';
import { mount, settle } from './plan-page';

let page: Awaited<ReturnType<typeof mount>> | undefined;
afterEach(() => {
  page?.unmount();
  page = undefined;
  queryClient.clear();
});

describe('the module settings form on the real client', () => {
  it('sends settings.module.set and only then says "Saved."', async () => {
    page = await mount(<ModuleSettingsPage module="shell" />, queryClient);
    await settle();
    const input = page.host.querySelector('#module-setting-greeting') as HTMLInputElement;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      set?.call(input, 'Welcome');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () =>
      (page?.host.querySelector('[aria-label^="Save:"]') as HTMLButtonElement).click(),
    );
    await settle();
    expect(link.calls).toContainEqual([
      'settings.module.set',
      { module: 'shell', key: 'greeting', value: 'Welcome', expectedVersion: null },
    ]);
    expect(page.text()).toContain('Saved.');
  });
});
