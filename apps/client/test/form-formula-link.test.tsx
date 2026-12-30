// A form with a default, a live value and rules under the real runtime and the real oRPC client of
// `src/api.ts`; only the link is a fake, so a save the client would not send is seen. The server
// refuses the first save by a rule the browser cannot decide, then takes the second.
import { readFileSync } from 'node:fs';
import {
  BlockBoundary,
  BlockRuntimeContext,
  createRegistry,
  registerStandardBlocks,
  useBlockRuntime,
} from '@erp/blocks';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { createRuntimeQueryClient, RuntimeDataProvider } from '@erp/runtime';
import { ORPCError } from '@orpc/client';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/api.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({
  /** Each call the link was given, by procedure path. */
  calls: [] as { path: string; input: unknown }[],
  answer: (_path: string, _input: unknown): unknown => undefined,
}));
vi.mock('@orpc/client/fetch', () => ({
  RPCLink: class {
    async call(path: readonly string[], input: unknown) {
      const name = path.join('.');
      fake.calls.push({ path: name, input });
      return fake.answer(name, input);
    }
  },
}));

const TYPE = '0190a2c4-0000-7000-8000-000000000001';
const TITLE = '0190a2c4-0000-7000-8000-000000000011';
const NOTE = '0190a2c4-0000-7000-8000-000000000012';
const TWICE = '0190a2c4-0000-7000-8000-000000000013';
const RULE = '0190a2c4-0000-7000-8000-000000000051';
const ID = '0190a2c4-0000-7000-8000-000000000101';
const at = '2030-01-01T00:00:00.000Z';

const field = (id: string, name: string, more: Record<string, unknown> = {}) => ({
  id,
  key: name.toLowerCase(),
  typeId: TYPE,
  type: 'text',
  name: { en: name },
  order: 1,
  readonly: false,
  ...more,
});
const allow = { allow: true };
const type = {
  id: TYPE,
  key: 'x_item',
  name: { en: 'Item' },
  pluralName: { en: 'Items' },
  storage: 'json',
  labelFieldId: TITLE,
  fields: [
    field(TITLE, 'Title'),
    field(NOTE, 'Note', { defaultValue: { formula: '"fixed"' } }),
    field(TWICE, 'Twice', { computed: { formula: 'title & title' }, readonly: true }),
  ],
  access: { read: allow, create: allow, update: allow, delete: allow },
};
const TITLE_NODE = { k: 'field', id: TITLE };
const plan = (ast: unknown, deps: string[]) => ({
  v: 1,
  type: 'text',
  ast,
  deps,
  needs: [],
  cross: false,
  volatile: false,
});

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
});

function WithScope({ children }: { children: React.ReactNode }) {
  const runtime = useBlockRuntime();
  const scope = {
    pageId: ID,
    scope: { user: { id: 'u1' }, now: at, page: {}, vars: {} },
    recordTypes: [type as never],
    setVariable: () => {},
  };
  return (
    <BlockRuntimeContext.Provider value={{ ...runtime, usePageScope: () => scope }}>
      {children}
    </BlockRuntimeContext.Provider>
  );
}

describe('a form with formulas over the oRPC client', () => {
  it('says the rule the server refused by, then sends the record and says that it is saved', async () => {
    const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
    const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
    let refuse = true;
    fake.answer = (path, input) => {
      switch (path) {
        case 'me.get':
          return {
            user: { id: 'u1', email: 'a@b.c', name: 'A' },
            tenant: { id: 't1', name: 'T', subdomain: 't' },
            roles: [],
            grants: {},
            features: ['core'],
            permissionsVersion: 1,
            configVersion: 1,
            billingAlert: null,
            locked: false,
            support: null,
          };
        case 'formulas.plans':
          return {
            types: {
              [TYPE]: {
                computed: {
                  [TWICE]: {
                    plan: plan({ k: 'bin', op: '&', l: TITLE_NODE, r: TITLE_NODE }, [TITLE]),
                    mode: 'save',
                  },
                },
                defaults: { [NOTE]: plan({ k: 'text', v: 'fixed' }, []) },
                showWhen: {},
                rules: [{ id: RULE, plan: null, fieldId: TITLE, message: { en: 'Taken.' } }],
              },
            },
          };
        case 'records.create': {
          if (refuse) {
            throw new ORPCError('VALIDATION', {
              data: { issues: [{ path: TITLE, code: 'rule_failed', ruleId: RULE }] },
            });
          }
          const { id, values } = input as { id: string; values: object };
          return {
            id,
            typeId: TYPE,
            ownerId: 'u1',
            createdAt: at,
            createdBy: 'u1',
            updatedAt: at,
            updatedBy: 'u1',
            version: 1,
            values,
          };
        }
        default:
          throw new ORPCError('NOT_FOUND');
      }
    };
    const registry = createRegistry();
    registerStandardBlocks(registry);
    await registry.get('form')?.component();
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    unmount = async () => {
      await act(async () => root.unmount());
      host.remove();
    };
    const settings = { typeId: TYPE, mode: 'create', sections: [{ fields: [TITLE, NOTE, TWICE] }] };
    const node = { id: ID, type: 'form', v: 1, settings };
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RuntimeDataProvider api={api} queryClient={createRuntimeQueryClient()} fallback={null}>
            <WithScope>
              <BlockBoundary registry={registry} node={node as never} emit={() => {}} />
            </WithScope>
          </RuntimeDataProvider>
        </I18nextProvider>,
      );
    });
    const until = async (there: () => unknown) => {
      for (let i = 0; i < 200 && !there(); i++) {
        await act(async () => void (await new Promise((r) => setTimeout(r, 10))));
      }
      expect(there()).toBeTruthy();
    };
    const input = (id: string) =>
      host.querySelector<HTMLInputElement>(`[data-field="${id}"] input`) as HTMLInputElement;
    const save = () =>
      act(async () => host.querySelector<HTMLButtonElement>('button[type="submit"]')?.click());
    const creates = () => fake.calls.filter((c) => c.path === 'records.create');

    await until(() => input(NOTE)?.value === 'fixed');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
        input(TITLE),
        'ab',
      );
      input(TITLE).dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(host.querySelector(`[data-field="${TWICE}"] output`)?.textContent).toBe('abab');
    await save();
    await until(() => host.querySelector('[data-slot="field-rule"]'));
    expect(host.querySelector('[data-slot="field-rule"]')?.textContent).toBe('Taken.');
    expect(host.querySelector('[data-slot="form-saved"]')).toBeNull();
    expect(input(TITLE).value).toBe('ab');

    refuse = false;
    await save();
    await until(() => host.querySelector('[data-slot="form-saved"]'));
    expect(creates()).toHaveLength(2);
    const sent = creates()[1]?.input as { values: object } | undefined;
    expect(sent?.values).toEqual({ [TITLE]: 'ab', [NOTE]: 'fixed' });
  });
});
