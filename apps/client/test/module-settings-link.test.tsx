// The module settings form through the real API client (TUI08): only oRPC's link is faked, so
// "Saved." is shown only when a request was sent, under the procedure's own name.
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const link = vi.hoisted(() => ({
  calls: [] as [string, unknown][],
  /** Holds the answer of `settings.module.set` until the test gives it. */
  set: Promise.resolve() as Promise<unknown>,
}));

vi.mock('@orpc/client/fetch', () => ({
  RPCLink: class {
    async call(path: readonly string[], input: unknown) {
      const name = path.join('.');
      link.calls.push([name, input]);
      if (name === 'me.get') {
        return {
          user: { id: 'u1' },
          tenant: { id: 't1' },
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
      if (name === 'settings.module.set') {
        await link.set;
        return { version: 1, changed: true };
      }
      throw new Error(`no answer for ${name}`);
    }
  },
}));

import { queryClient } from '../src/api';
import { ModulePage } from '../src/views/settings/module-settings/list';
import { mount, settle } from './plan-page';

let page: Awaited<ReturnType<typeof mount>> | undefined;
afterEach(() => {
  page?.unmount();
  page = undefined;
  queryClient.clear();
  link.calls = [];
  link.set = Promise.resolve();
});

/** Types a value and presses "Save". */
async function write(value: string): Promise<void> {
  const input = page?.host.querySelector('#module-setting-greeting') as HTMLInputElement;
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () =>
    page?.host.querySelector<HTMLButtonElement>('[aria-label^="Save:"]')?.click(),
  );
  await settle();
}

describe('the module settings form on the real client', () => {
  it('sends settings.module.set and only then says "Saved."', async () => {
    page = await mount(<ModulePage module="shell" />, queryClient);
    await settle();
    await write('Welcome');
    expect(link.calls).toContainEqual([
      'settings.module.set',
      { module: 'shell', key: 'greeting', value: 'Welcome', expectedVersion: null },
    ]);
    expect(page.text()).toContain('Saved.');
  });

  it('a late answer changes nothing of the next person, and what was typed is gone', async () => {
    let answer: (value?: unknown) => void = () => {};
    link.set = new Promise((resolve) => {
      answer = resolve;
    });
    page = await mount(<ModulePage module="shell" />, queryClient);
    await settle();
    await write('Mine');
    // Somebody else signs in in another tab, and this one reads who it is.
    const me = queryClient.getQueryData(['me']) as object;
    await act(async () => void queryClient.setQueryData(['me'], { ...me, user: { id: 'u2' } }));
    await settle();
    const before = link.calls.length;
    await act(async () => answer());
    await settle();
    expect(page.host.querySelector<HTMLInputElement>('#module-setting-greeting')?.value).toBe(
      'Hello',
    );
    expect(page.text()).not.toContain('Saved.');
    expect(link.calls).toHaveLength(before);
  });
});
