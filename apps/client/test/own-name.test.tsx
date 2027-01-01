// The line that asks a member for their own name once (TUI04; docs/DECISIONS.md, "KEEPER own
// name"): what it sends, what it says to a refusal, and where the focus goes when it leaves.
import { readFileSync } from 'node:fs';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { toast } from '@erp/ui';
import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { meQuery, queryClient } from '../src/api';
import OwnName from '../src/views/own-name.tsx';
import { accessProblems } from './access-problems';

const link = vi.hoisted(() => ({
  calls: [] as [string, unknown][],
  answer: (_path: string): Promise<unknown> => Promise.resolve({ ok: true }),
}));
vi.mock('@orpc/client/fetch', () => ({
  RPCLink: class {
    async call(path: readonly string[], input: unknown) {
      link.calls.push([path.join('.'), input]);
      return link.answer(path.join('.'));
    }
  },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });

const USER = 'u1';
const meOf = (more: object = {}, user: object = {}) => ({
  user: { id: USER, email: 'a@example.test', name: '', ...user },
  tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
  features: [],
  askName: true,
  ...more,
});
/** What the server holds: `me.get` answers it. */
let me: Record<string, unknown>;
const refusal = (code: string, data: object) => Object.assign(new Error(code), { code, data });

let host: HTMLElement;
let root: Root;
beforeEach(async () => {
  link.calls.length = 0;
  me = meOf();
  link.answer = async (path) => (path === 'me.get' ? me : { ok: true });
  vi.spyOn(toast, 'success');
  vi.spyOn(toast, 'error');
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  queryClient.setQueryData(meQuery().queryKey, me as never);
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={queryClient}>
          <Page />
        </QueryClientProvider>
      </I18nextProvider>,
    );
  });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  queryClient.clear();
  vi.restoreAllMocks();
});

/** As the shell has it: the line while `me` asks, above the page. */
function Page() {
  const asked = useQuery({ ...meQuery(), staleTime: Number.POSITIVE_INFINITY }).data;
  return (
    <main>
      {asked?.askName ? <OwnName userId={USER} /> : null}
      <h1>Today</h1>
    </main>
  );
}

const line = () => host.querySelector<HTMLFormElement>('[data-slot="own-name"]');
const input = () => host.querySelector('input') as HTMLInputElement;
const button = (text: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent === text) as HTMLButtonElement;
const sent = () => link.calls.filter(([path]) => path !== 'me.get');
async function press(text: string): Promise<void> {
  await act(async () => {
    button(text).focus();
    button(text).click();
    for (let i = 0; i < 8; i += 1) await new Promise((r) => setTimeout(r, 0));
  });
}

describe('the line for one’s own name', () => {
  it('has one named field with its help, Save and Later, and no problem for a screen reader', () => {
    expect(line()?.querySelectorAll('input')).toHaveLength(1);
    expect(input().labels?.[0]?.textContent).toBe('What is your name?');
    const help = document.getElementById(input().getAttribute('aria-describedby') ?? '');
    expect(help?.textContent).toContain('in all your workspaces');
    expect([button('Save').type, button('Later').type]).toEqual(['submit', 'button']);
    expect(accessProblems(host)).toEqual([]);
  });

  it('Save sends the name without spare space; the line goes and the page’s title has the focus', async () => {
    input().value = '  Ana   Lopez ';
    link.answer = async (path) => {
      if (path === 'me.setName') me = meOf({ askName: undefined }, { name: 'Ana Lopez' });
      return path === 'me.get' ? me : { ok: true };
    };
    await press('Save');
    expect(sent()).toEqual([['me.setName', { userId: USER, name: 'Ana Lopez' }]]);
    expect(line()).toBeNull();
    expect(document.activeElement).toBe(host.querySelector('h1'));
    expect(toast.success).toHaveBeenCalledWith('Your name is saved.');
    expect(queryClient.getQueryData(meQuery().queryKey)?.user.name).toBe('Ana Lopez');
  });

  it('Later is sent once and the line goes', async () => {
    link.answer = async (path) => {
      if (path === 'me.nameLater') me = meOf({ askName: undefined });
      return path === 'me.get' ? me : { ok: true };
    };
    await press('Later');
    expect(sent()).toEqual([['me.nameLater', { userId: USER }]]);
    expect(line()).toBeNull();
    expect(document.activeElement).toBe(host.querySelector('h1'));
  });

  it('nothing typed: said at the field, nothing sent', async () => {
    input().value = '   ';
    await press('Save');
    expect(sent()).toEqual([]);
    expect(host.querySelector('[role="alert"]')?.textContent).toBe('Enter your name.');
    expect(input().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(input());
    expect(accessProblems(host)).toEqual([]);
  });

  it.each([
    ['too_long', 'The name is too long: it takes at most 80 characters.'],
    ['characters', 'The name holds characters that cannot be shown. Type it again.'],
    ['address', 'Enter your name, not an email or web address.'],
    ['other', 'This could not be saved. Try again.'],
  ])('a refusal %s is said and what was typed stays', async (code, text) => {
    input().value = 'Ana';
    link.answer = async (path) => {
      if (path === 'me.get') return me;
      throw refusal('VALIDATION', { issues: [{ path: 'name', code }] });
    };
    await press('Save');
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(text);
    expect([input().value, document.activeElement]).toEqual(['Ana', input()]);
    expect(button('Save').disabled).toBe(false);
  });

  it('a name given meanwhile stands: said, and the line goes', async () => {
    input().value = 'Ana';
    link.answer = async (path) => {
      if (path === 'me.get') return me;
      me = meOf({ askName: undefined }, { name: 'Bea' });
      throw refusal('CONFLICT', { reason: 'named' });
    };
    await press('Save');
    expect(toast.error).toHaveBeenCalledWith('Your account has a name already.');
    expect(line()).toBeNull();
    expect(queryClient.getQueryData(meQuery().queryKey)?.user.name).toBe('Bea');
  });

  it('somebody else signed in in another tab: refused by the server, and the page learns who it is', async () => {
    input().value = 'Ana';
    link.answer = async (path) => {
      if (path === 'me.get') return meOf({ askName: undefined }, { id: 'u2', name: 'Bea' });
      throw refusal('FORBIDDEN', {});
    };
    await press('Save');
    expect(sent()).toEqual([['me.setName', { userId: USER, name: 'Ana' }]]);
    expect(toast.success).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(meQuery().queryKey)?.user.id).toBe('u2');
    expect(line()).toBeNull();
  });
});
