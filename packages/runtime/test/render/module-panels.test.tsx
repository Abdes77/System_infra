// The block with a record's panels on the detail pages of the CRM template (step TIP14S04,
// Q48.1403), drawn with the standard blocks and the configuration an admin gets. Without a
// registered panel the page is as before: the same HTML and the same requests as without the block,
// and the block's code is not loaded. With one registered panel the same page draws the block, so
// the first test does not pass because the block could never be drawn.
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
const crm = resolveConfig(
  {
    layers: [
      {
        templateId: '0190f200-0000-7000-8000-000000000001',
        version: 1,
        doc: parseConfigDoc({ schemaVersion: 1, objects }),
      },
    ],
    doc: { schemaVersion: 1, objects: [] },
    features: ['core'],
  },
  [ADMIN],
  { id: 'u1' },
);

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
});
