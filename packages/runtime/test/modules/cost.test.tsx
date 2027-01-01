// KB4 of part 60 (design section 9): a page that uses nothing of the modules costs nothing more
// where the runtime has them. Pages of `templates/crm`, as an admin gets them, are drawn twice over
// a client that counts, once with `call` and `modules` and once without: the same requests, no use
// of either, and no catalogue.
import { readdirSync, readFileSync } from 'node:fs';
import {
  BlockRuntimeContext,
  createRegistry,
  type ModulesAccess,
  registerStandardBlocks,
  useBlockRuntime,
} from '@erp/blocks';
import { type ConfigDoc, type ConfigObject, resolveConfig } from '@erp/config';
import { type ReactNode, useMemo } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PageView, type RuntimeApi } from '../../src/index.ts';
import { FakeApiError, meOf } from '../data/helpers.tsx';
import { type MountedApp, mountApp, settle } from '../render/helpers.tsx';

const loaded = vi.hoisted(() => [] as string[]);
vi.mock('../../../module-registry/src/catalogue.json', () => {
  loaded.push('client');
  return { default: [] };
});
vi.mock('../../../api-contract-admin/src/modules/catalogue.json', () => {
  loaded.push('staff');
  return { default: [] };
});
// The code that reads a view, which comes with the catalogue.
vi.mock('../../src/data/modules/access.ts', (original) => {
  loaded.push('code');
  return original();
});

const P = '0190f200-0000-7000-8000-';
const COMPANY = `${P}0000000000c1`;
const COMPANY_NAME = 'Northwind';
const FOLDER = 'templates/crm/objects';
const crm: ConfigDoc = {
  schemaVersion: 1,
  objects: readdirSync(FOLDER)
    .sort()
    .flatMap(
      (file) =>
        (JSON.parse(readFileSync(`${FOLDER}/${file}`, 'utf8')) as { objects: ConfigObject[] })
          .objects,
    ),
};
const cfg = resolveConfig(
  {
    layers: [{ templateId: `${P}00000000a001`, version: 1, doc: crm }],
    doc: { schemaVersion: 1, objects: [] },
    features: ['core'],
  },
  [`${P}000000002001`],
  { id: 'u1' },
);
const typeOf = (key: string) => {
  const type = cfg.recordTypes.find((t) => t.key === key);
  if (!type) throw new Error(`templates/crm has no record type "${key}"`);
  return type;
};
const company = typeOf('company');
const companyRow = {
  id: COMPANY,
  typeId: company.id,
  ownerId: null,
  createdAt: '2026-12-01T08:00:00.000Z',
  createdBy: 'u1',
  updatedAt: '2026-12-01T08:00:00.000Z',
  updatedBy: 'u1',
  version: 1,
  values: { [company.labelFieldId as string]: COMPANY_NAME },
};

type Input = Record<string, unknown> | undefined;
/** What the server answers; a procedure that is not here is refused, as one without its feature. */
const ANSWERS: Record<string, (input: Input) => unknown> = {
  'me.get': () => meOf(),
  'records.list': (input) => ({
    rows: input?.typeId === company.id ? [companyRow] : [],
    nextCursor: null,
  }),
  'records.get': (input) => (input?.id === COMPANY ? companyRow : null),
  'records.totals': (input) => ({
    groups: [{ key: null, values: ((input?.measures ?? []) as unknown[]).map(() => 0) }],
    truncated: false,
  }),
  'records.labels': () => ({}),
  'people.list': () => ({ people: [], nextCursor: null }),
  'formulas.plans': () => ({ types: {} }),
};

/**
 * A client like the one of oRPC: every name on it exists, and each call is written down with its
 * path and input. `call` is a property of its own where it is given.
 */
function countingApi(call?: RuntimeApi['call']) {
  const requests: string[] = [];
  const at = (path: string[]): object =>
    new Proxy(async () => {}, {
      get: (target, key) =>
        typeof key !== 'string' || key === 'then' ? Reflect.get(target, key) : at([...path, key]),
      apply: async (_target, _self, [input]: [Input]) => {
        const name = path.join('.');
        requests.push(`${name} ${JSON.stringify(input)}`);
        const answer = ANSWERS[name];
        if (!answer) throw new FakeApiError('FORBIDDEN');
        return answer(input);
      },
    });
  const client = at([]);
  const api = !call
    ? client
    : new Proxy(Object.defineProperty(client, 'call', { value: call, configurable: true }), {
        get: (from, key) => (key === 'call' ? call : Reflect.get(from, key)),
      });
  return { api: api as RuntimeApi, requests };
}

/** The page under a runtime that has `modules`. */
function WithModules({ modules, children }: { modules: ModulesAccess; children: ReactNode }) {
  const runtime = useBlockRuntime('WithModules');
  const value = useMemo(() => ({ ...runtime, modules }), [runtime, modules]);
  return <BlockRuntimeContext.Provider value={value}>{children}</BlockRuntimeContext.Provider>;
}

const registry = createRegistry();
registerStandardBlocks(registry);

let app: MountedApp | undefined;
beforeEach(() => {
  loaded.length = 0;
  // Only the day is fixed, which some filters name.
  vi.useFakeTimers({ now: Date.parse('2027-01-04T08:00:00.000Z'), toFake: ['Date'] });
});
afterEach(async () => {
  await app?.unmount();
  app = undefined;
  document.body.innerHTML = '';
  vi.useRealTimers();
});

const loading = () => document.querySelector('[data-slot="block-loading"]') !== null;

/** Draws the page and answers what it asked for and what it says. */
async function draw(href: string, options: { api: RuntimeApi; children?: ReactNode }) {
  app = await mountApp(cfg, href, { registry, ...options });
  for (let i = 0; i < 100 && loading(); i += 1) await settle();
  await settle();
  const text = app.host.textContent;
  expect(loading()).toBe(false);
  expect(document.querySelector('[data-slot="block-placeholder"]')).toBeNull();
  await app.unmount();
  app = undefined;
  return text;
}

const pageId = (key: string) => {
  const page = cfg.pages.find((p) => p.key === key);
  if (!page) throw new Error(`templates/crm has no page "${key}"`);
  return page.id;
};

describe('a page of today', () => {
  for (const [key, query, shows] of [
    ['company_list', '', COMPANY_NAME],
    ['company_detail', `?item=${COMPANY}`, COMPANY_NAME],
    ['company_form', `?item=${COMPANY}`, 'Save'],
    ['dashboard', '', 'Open deals'],
  ] as const) {
    it(`${key} asks the same with \`call\` and \`modules\` as without`, async () => {
      const href = `/p/${pageId(key)}${query}`;
      // The chunks are loaded for the two drawings that are compared.
      await draw(href, { api: countingApi().api });

      const before = countingApi();
      const text = await draw(href, { api: before.api });
      expect(text).toContain(shows);
      expect(before.requests.join('\n')).toContain('records.');

      const call = vi.fn(async () => null);
      const used: PropertyKey[] = [];
      const modules = new Proxy({} as ModulesAccess, {
        get(_target, name) {
          used.push(name);
          return () => null;
        },
      });
      const after = countingApi(call);
      const same = await draw(href, {
        api: after.api,
        children: (
          <WithModules modules={modules}>
            {/* As `AppRuntime` draws it without content: the page's own title, also for a record. */}
            <PageView ownTitle />
          </WithModules>
        ),
      });
      expect(same).toBe(text);
      expect(after.requests).toEqual(before.requests);
      expect(call).not.toHaveBeenCalled();
      expect(used).toEqual([]);
      expect(loaded).toEqual([]);
    });
  }

  it('asks the same under the `modules` the runtime gives itself, and loads no catalogue', async () => {
    const href = `/p/${pageId('company_detail')}?item=${COMPANY}`;
    await draw(href, { api: countingApi().api });
    const before = countingApi();
    const text = await draw(href, { api: before.api });

    const call = vi.fn(async () => null);
    const given: (ModulesAccess | undefined)[] = [];
    function Given() {
      given.push(useBlockRuntime('Given').modules);
      return null;
    }
    const after = countingApi(call);
    const same = await draw(href, {
      api: after.api,
      children: (
        <>
          <Given />
          {/* As `AppRuntime` draws it without content. */}
          <PageView ownTitle />
        </>
      ),
    });
    expect(given.at(-1)?.operation).toBeTypeOf('function');
    // One object for all of it: a page that asks nothing is not drawn again for it.
    expect(new Set(given).size).toBe(1);
    expect(same).toBe(text);
    expect(after.requests).toEqual(before.requests);
    expect(call).not.toHaveBeenCalled();
    expect(loaded).toEqual([]);
  });

  it('asks the same of a client with `call` alone: the real provider offers the modules', async () => {
    const pages = ['company_list', 'dashboard'].map((key) => `/p/${pageId(key)}`);
    const drawn = async (call?: RuntimeApi['call']) => {
      const requests: string[][] = [];
      const offered: boolean[] = [];
      function Page() {
        offered.push(useBlockRuntime('Page').modules !== undefined);
        return <PageView />;
      }
      for (const href of pages) {
        const client = countingApi(call);
        await draw(href, { api: client.api, children: <Page /> });
        requests.push(client.requests);
      }
      return { requests, offered: [...new Set(offered)] };
    };
    // The chunks are loaded for the two drawings that are compared.
    await drawn();
    const call = vi.fn(async () => null);
    const before = await drawn();
    const after = await drawn(call);
    expect(before.offered).toEqual([false]);
    expect(after.offered).toEqual([true]);
    expect(after.requests).toEqual(before.requests);
    expect(call).not.toHaveBeenCalled();
    expect(loaded).toEqual([]);
  });

  it('would be seen loading a catalogue', async () => {
    await import('../../../module-registry/src/catalogue.json');
    await import('../../../api-contract-admin/src/modules/catalogue.json');
    expect(loaded).toEqual(['client', 'staff']);
    await import('../../src/data/modules/access.ts');
    expect(loaded).toEqual(['client', 'staff', 'code']);
  });
});
