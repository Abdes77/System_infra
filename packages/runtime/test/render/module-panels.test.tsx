// The block with a record's panels on the detail pages of the CRM template (step TIP14S04,
// Q48.1403), drawn with the standard blocks and the configuration an admin gets. Without a
// registered panel the page is as before: the same HTML and the same requests as without the block,
// and the block's code is not loaded. With one registered panel the same page draws the block, so
// the first test does not pass because the block could never be drawn. A panel that needs a field is
// absent for a role the configuration hides that field from.
import { readdirSync, readFileSync } from 'node:fs';
import {
  type AnyBlockDefinition,
  createRegistry,
  recordPanels,
  registerRecordPanel,
  registerStandardBlocks,
} from '@erp/blocks';
import {
  type BlockNode,
  parseConfigDoc,
  type ResolvedConfig,
  type ResolvedPage,
  resolveConfig,
} from '@erp/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PageView } from '../../src/index.ts';
import { fakeApi, row } from '../data/helpers.tsx';
import { type MountedApp, mountApp, settle } from './helpers.tsx';

const DIR = 'templates/crm/objects';
const objects = readdirSync(DIR).flatMap(
  (file) => JSON.parse(readFileSync(`${DIR}/${file}`, 'utf8')).objects,
);
const ADMIN = objects.find((o) => o.kind === 'role' && o.key === 'admin').id as string;
/** What the server's configuration code gives a person with this role. */
const configOf = (role: string, from = objects) =>
  resolveConfig(
    {
      layers: [
        {
          templateId: '0190f200-0000-7000-8000-000000000001',
          version: 1,
          doc: parseConfigDoc({ schemaVersion: 1, objects: from }),
        },
      ],
      doc: { schemaVersion: 1, objects: [] },
      features: ['core'],
    },
    [role],
    { id: 'u1' },
  );
const crm = configOf(ADMIN);

const PLACES = [
  { key: 'company_detail', type: 'company', on: 'customer' },
  { key: 'contact_detail', type: 'contact', on: 'person' },
  { key: 'deal_detail', type: 'deal', on: 'sale' },
] as const;
const RECORD = '0190a2c4-0000-7000-8000-0000000000a1';

const isPanels = (node: BlockNode) => node.type === 'module_panels';
const pageOf = (cfg: ResolvedConfig, key: string): ResolvedPage => {
  const page = cfg.pages.find((p) => p.key === key);
  if (!page) throw new Error(`no page ${key}`);
  return page;
};
const slotOf = (page: ResolvedPage): BlockNode[] => page.root.slots?.details ?? [];

/** The configuration with the page as it was before the block. */
function withoutBlock(key: string): ResolvedConfig {
  const cfg = structuredClone(crm);
  const { root } = pageOf(cfg, key);
  root.slots = { ...root.slots, details: slotOf(pageOf(cfg, key)).filter((n) => !isPanels(n)) };
  return cfg;
}

/** The configuration of a viewer from whom one field of the company type is hidden. */
function viewerWithout(field: string): ResolvedConfig {
  const from = structuredClone(objects);
  const type = from.find((o) => o.kind === 'record_type' && o.key === 'company').id;
  const { id } = from.find((o) => o.kind === 'field' && o.body.typeId === type && o.key === field);
  const viewer = from.find((o) => o.kind === 'role' && o.key === 'viewer');
  viewer.body.rules[type].fields = { [id]: 'hidden' };
  return configOf(viewer.id, from);
}

/** The ids of `useId` depend on the place in the tree: each becomes its number in the text. */
function plainIds(html: string): string {
  const seen: string[] = [];
  return html.replace(/_r_[0-9a-z]+_|[:«]r[0-9a-z]+[:»]/g, (id) => {
    if (!seen.includes(id)) seen.push(id);
    return `id${seen.indexOf(id)}`;
  });
}

let app: MountedApp | undefined;
let takeAway: (() => void) | undefined;
afterEach(async () => {
  await app?.unmount();
  app = undefined;
  takeAway?.();
  takeAway = undefined;
  window.history.replaceState(null, '', '/');
});

/** Draws the page of one record; answers its HTML, its requests and the loads of the block's code. */
async function draw(cfg: ResolvedConfig, place: (typeof PLACES)[number]) {
  const type = cfg.recordTypes.find((t) => t.key === place.type);
  if (!type) throw new Error(`no type ${place.type}`);
  expect(type.access.read.allow).toBe(true);
  const standard = createRegistry();
  registerStandardBlocks(standard);
  const registry = createRegistry();
  const panels = standard.get('module_panels') as AnyBlockDefinition;
  const component = vi.fn(panels.component);
  for (const def of standard.list()) {
    // Another object each time: a block's code is loaded once per definition.
    registry.register(def === panels ? { ...panels, component } : def);
  }
  const api = fakeApi([{ ...row(RECORD, {}), typeId: type.id }]);
  app = await mountApp(cfg, `/p/${pageOf(cfg, place.key).id}?item=${RECORD}`, {
    api: api.api,
    registry,
    children: <PageView />,
  });
  // The chunks of the page's own blocks are loaded from the disk.
  await vi.waitFor(async () => {
    await settle();
    expect(document.querySelector('[data-slot="detail-block"]')).not.toBeNull();
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
    // A block that waits for its record says so in words only.
    expect(document.body.textContent).not.toContain('Loading…');
  });
  const calls = [api.list, api.get, api.totals, api.labels].map((fn) => fn.mock.calls);
  return { host: app.host, html: plainIds(app.host.innerHTML), calls, component };
}

describe('the block with panels on the pages of the CRM template', () => {
  it.each(PLACES)('$key without a registered panel is as it was before', async (place) => {
    expect(recordPanels(place.on)).toEqual([]);
    expect(slotOf(pageOf(crm, place.key)).filter(isPanels)).toHaveLength(1);
    const now = await draw(crm, place);
    expect(now.component).not.toHaveBeenCalled();
    await app?.unmount();

    const before = await draw(withoutBlock(place.key), place);
    expect(now.html).toBe(before.html);
    expect(now.calls).toEqual(before.calls);
  });

  it.each(PLACES)('$key draws the block once a panel is registered', async (place) => {
    takeAway = registerRecordPanel({
      on: place.on,
      key: 'sample',
      feature: 'core',
      labelKey: 'records:module_panels.settings.panel',
      order: 10,
      Component: async () => ({ default: ({ recordId }) => <p>{`sample of ${recordId}`}</p> }),
    });
    const { host, html, component } = await draw(crm, place);
    expect(component).toHaveBeenCalledTimes(1);
    const block = host.querySelector('[data-slot="module-panels-block"]');
    expect(block?.textContent).toContain(`sample of ${RECORD}`);
    await app?.unmount();
    expect((await draw(withoutBlock(place.key), place)).html).not.toBe(html);
  });

  describe('a panel that needs a field of the company', () => {
    const [company] = PLACES;
    const fieldsOf = (cfg: ResolvedConfig) =>
      cfg.recordTypes.find((t) => t.key === company.type)?.fields.map((f) => f.key);
    const tabsOf = (host: HTMLElement) =>
      [...host.querySelectorAll('[data-slot="module-panels-block"] [role="tab"]')].map((tab) =>
        tab.getAttribute('data-tab-id'),
      );
    const openOf = (host: HTMLElement) =>
      host.querySelector('[data-panel]')?.getAttribute('data-panel');

    /** Registers a panel that needs `email`, before one without a need; answers their loaders. */
    function samples() {
      const loader = (text: string) => vi.fn(async () => ({ default: () => <p>{text}</p> }));
      const needy = loader('needs the field');
      const plain = loader('needs nothing');
      const base = {
        on: company.on,
        feature: 'core',
        labelKey: 'records:module_panels.settings.panel',
      } as const;
      const needs = { fields: ['email'] };
      const away = [
        registerRecordPanel({ ...base, key: 'needy', order: 10, needs, Component: needy }),
        registerRecordPanel({ ...base, key: 'plain', order: 20, Component: plain }),
      ];
      takeAway = () => {
        for (const take of away) take();
      };
      return { needy, plain };
    }

    it.each([
      ['', 'needy'],
      ['?panel.customer=needy', 'needy'],
      ['?panel.customer=plain', 'plain'],
    ])('an admin gets both tabs (address "%s")', async (query, open) => {
      const { needy, plain } = samples();
      window.history.replaceState(null, '', `/${query}`);
      expect(fieldsOf(crm)).toContain('email');
      const { host } = await draw(crm, company);
      expect(tabsOf(host)).toEqual(['needy', 'plain']);
      expect(openOf(host)).toBe(open);
      expect(needy).toHaveBeenCalledTimes(open === 'needy' ? 1 : 0);
      expect(plain).toHaveBeenCalledTimes(open === 'plain' ? 1 : 0);
    });

    it.each(['', '?panel.customer=needy'])(
      'a role without the field gets no tab of it, and its code is never loaded (address "%s")',
      async (query) => {
        const { needy, plain } = samples();
        window.history.replaceState(null, '', `/${query}`);
        const cfg = viewerWithout('email');
        // Only this one field is gone.
        expect(fieldsOf(cfg)).toEqual(fieldsOf(crm)?.filter((key) => key !== 'email'));
        const { host } = await draw(cfg, company);
        expect(tabsOf(host)).toEqual(['plain']);
        expect(openOf(host)).toBe('plain');
        expect(plain).toHaveBeenCalledTimes(1);
        expect(needy).not.toHaveBeenCalled();
      },
    );
  });
});
