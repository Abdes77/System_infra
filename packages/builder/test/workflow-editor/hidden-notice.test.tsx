// Before publishing (TUI04S09c): the page of a workflow whose role chooses records by a field the
// person may not see says so, names nothing and blocks nothing; a body that names something hidden
// is said by the server's check.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { allGrants, Builder, type BuilderApi, type DraftState } from '../../src/index.tsx';
import type { PreviewApi } from '../../src/preview/Preview.tsx';
import { click, type Mounted, mount, setValue } from '../forms/helpers.tsx';
import {
  ALL_FEATURES,
  button,
  DEAL,
  FOUR,
  flow,
  memorySource,
  ON_DEAL,
  openMenu,
  press,
  SALES,
  type Source,
  STAGE,
  settle,
  setWidth,
  TITLE,
} from './helpers.tsx';
import { sectionTab } from './wait.ts';

let view: Mounted | undefined;
afterEach(async () => {
  view?.unmount();
  view = undefined;
  await settle();
  document.body.innerHTML = '';
  setWidth(1024);
});

const COMPUTED = '0190f300-0000-7000-8000-0000000000e1';
const LINK = '0190f300-0000-7000-8000-0000000000e2';
const NOTICE = 'chooses records by something you may not see';
const registry = createRegistry();
registerStandardBlocks(registry);

const eq = (field: string) => ({
  v: 1,
  root: { op: 'eq', left: { field }, right: { value: 'won' } },
});
type Read = { allow: boolean; when?: unknown; via?: unknown[] };

/** The workspace of the tests, with the read rule of the role "Sales" on deals replaced. */
function withRule(source: Source, read: Read): Source {
  const change = (state: DraftState) => {
    const doc = (state.layers[0] as { doc: { objects: Record<string, unknown>[] } }).doc;
    const role = doc.objects.find((o) => o.id === SALES) as { body: { rules: unknown } };
    role.body.rules = { [DEAL]: { read } };
    for (const [id, key] of [
      [COMPUTED, 'total'],
      [LINK, 'parent'],
    ] as const) {
      if (!doc.objects.some((o) => o.id === id)) {
        doc.objects.push({
          id,
          kind: 'field',
          key,
          rev: 1,
          body:
            id === LINK
              ? {
                  typeId: DEAL,
                  type: 'reference',
                  targetTypeId: DEAL,
                  name: { en: key },
                  order: 30,
                }
              : { typeId: DEAL, type: 'text', name: { en: key }, order: 30 },
        });
      }
    }
    return state;
  };
  const { load, apply } = source;
  source.load = vi.fn(async () => change(await load()));
  source.apply = async (now, ops) => change(await apply(now, ops));
  return source;
}

const answer = (...fields: string[]) => ({
  version: 1,
  config: { recordTypes: [{ id: DEAL, fields: fields.map((id) => ({ id })) }] },
});

interface Options {
  source?: Source;
  seen?: () => Promise<unknown>;
  check?: ((input: { id: string; body: unknown }) => Promise<unknown>) | null;
  workflow?: string;
  /** `me.support`: staff signed in as the person. */
  support?: unknown;
}

/** The page of the workflow "Tell sales" in a builder that has a preview client. */
async function openPage({
  source = withRule(memorySource(), { allow: true, when: eq(STAGE) }),
  seen = async () => answer(TITLE),
  check = async () => ({ issues: [], features: [] }),
  workflow = 'a_deal',
  support = null,
}: Options = {}) {
  const resolved = vi.fn(seen);
  const api = {
    me: { get: vi.fn(async () => ({ features: ALL_FEATURES, stage: 'ok', support })) },
    builder: {},
    ...(check ? { workflows: { check: vi.fn(check) } } : {}),
  };
  view = mount();
  await view.render(
    <Builder
      api={api as unknown as BuilderApi}
      registry={registry}
      source={source}
      previewApi={{ config: { resolved } } as unknown as PreviewApi}
    />,
  );
  const host = view.host;
  await click(await sectionTab(host, 'Workflows'));
  await act(async () => {
    await vi.waitFor(() => expect(host.querySelector('[data-slot="workflows"]')).toBeTruthy(), {
      timeout: 10_000,
    });
  });
  await settle();
  await press((await openMenu(host, workflow))('Open'), 'Enter');
  await settle(50);
  return { host, resolved, source };
}

const notice = (host: ParentNode) => host.querySelector('[data-slot="hidden-notice"]');

/** Renames the open workflow. */
async function rename(host: ParentNode) {
  await click(host.querySelector('[data-slot="workflow-edit-name"]'));
  await setValue(
    document.body.querySelector<HTMLInputElement>('[data-slot="localized-row"] input'),
    'Tell the sales team',
  );
  await click(document.body.querySelector('[data-slot="drawer-save"]'));
  await settle(600);
}

describe('before publishing', () => {
  it('says on the page, after a rename and before "Publish", that the role reads what is hidden', async () => {
    const { host, resolved, source } = await openPage();
    await rename(host);
    expect(source.calls).toHaveLength(1);
    expect(notice(host)?.textContent).toContain(NOTICE);
    expect(notice(host)?.getAttribute('role')).toBe('status');
    for (const part of ['Stage', 'won', STAGE, 'Deal']) {
      expect(notice(host)?.textContent).not.toContain(part);
    }
    // Asked for the draft as it is now, and nothing is blocked by it.
    expect(resolved.mock.calls.length).toBeGreaterThan(1);
    expect(button('Publish', host).disabled).toBe(false);
  });

  it('says what the server answers for a body that names something hidden', async () => {
    const { host } = await openPage({
      source: memorySource(),
      check: async ({ body }) => ({
        features: [],
        issues:
          (body as { name: { en: string } }).name.en === 'Tell sales'
            ? []
            : [{ path: 'trigger.typeId', code: 'missing_ref' }],
      }),
    });
    expect(host.textContent).not.toContain('or you may not see it');
    await rename(host);
    expect(host.textContent).toContain(
      'Something it names no longer exists, or you may not see it.',
    );
  });

  it.each([
    ['a computed field over a hidden one', { allow: true, when: eq(COMPUTED) }],
    ['the link field of a via', { allow: true, when: eq(TITLE), via: [{ field: LINK }] }],
  ])('counts %s', async (_name, read) => {
    const { host } = await openPage({ source: withRule(memorySource(), read) });
    expect(notice(host)?.textContent).toContain(NOTICE);
  });

  it('says nothing to who sees the field, a field only the draft has included', async () => {
    const { host, resolved } = await openPage({
      seen: async () => ({
        version: 1,
        config: {
          recordTypes: [{ id: DEAL, fields: [{ id: TITLE }, { id: STAGE, unpublished: true }] }],
        },
      }),
    });
    expect(resolved).toHaveBeenCalled();
    expect(notice(host)).toBeNull();
  });

  it('says nothing for a record type the answer lacks, or after a failed read', async () => {
    const lacking = await openPage({
      seen: async () => ({ version: 1, config: { recordTypes: [] } }),
    });
    expect(notice(lacking.host)).toBeNull();
    view?.unmount();
    document.body.innerHTML = '';
    const failed = await openPage({
      seen: async () => {
        throw new TypeError('Failed to fetch');
      },
    });
    expect(failed.resolved).toHaveBeenCalled();
    expect(notice(failed.host)).toBeNull();
  });

  const asPerson = FOUR.map((w) =>
    w.id === ON_DEAL
      ? { ...w, body: flow('Tell sales', w.body.trigger, { runAs: { kind: 'trigger' } }) }
      : w,
  );

  it.each([
    [
      'a workflow that runs as the person',
      () => ({
        source: withRule(memorySource({ workflows: asPerson }), { allow: true, when: eq(STAGE) }),
      }),
    ],
    ['staff', () => ({ check: null })],
    ['staff signed in as the person', () => ({ support: { staffId: 's', expiresAt: '' } })],
    [
      'who may not publish',
      () => ({
        source: withRule(memorySource({ grants: { ...allGrants(), 'config.publish': false } }), {
          allow: true,
          when: eq(STAGE),
        }),
      }),
    ],
    ['a role without conditions', () => ({ source: withRule(memorySource(), { allow: true }) })],
  ] satisfies [string, () => Options][])(
    'asks nothing and says nothing for %s',
    async (_n, make) => {
      const { host, resolved } = await openPage(make());
      expect(host.querySelector('[data-slot="workflow-page"]')).not.toBeNull();
      expect(resolved).not.toHaveBeenCalled();
      expect(notice(host)).toBeNull();
    },
  );

  it('wraps at 390 px', async () => {
    setWidth(390);
    const { host } = await openPage();
    expect(notice(host)?.className).toContain('break-words');
  });
});
