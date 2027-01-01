// The code of the initial periods of a report page (`@erp/print/report/periods`) is not in the first
// load: only a page with `report.params` asks for it, and that page shows and asks nothing of its
// own until it is there. Every test starts with fresh modules, as a browser that has not loaded it.
import { Component, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

type Helpers = typeof import('./helpers.tsx');
type Data = typeof import('../data/helpers.tsx');
type Runtime = typeof import('../../src/index.ts');

/** The load of the periods, as the test lets it come, and how often it was asked for. */
let come: () => void;
let fail: () => void;
let asked: number;
let h: Helpers;
let d: Data;
let rt: Runtime;
let app: Awaited<ReturnType<Helpers['mountApp']>> | undefined;

/** The next load of the periods waits for `come` or `fail`. */
function gate(): void {
  const real = () =>
    vi.importActual<typeof import('@erp/print/report/periods')>('@erp/print/report/periods');
  const answer = new Promise<void>((resolve, reject) => {
    come = resolve;
    fail = () => reject(new Error('no such file'));
  });
  answer.catch(() => {});
  vi.doMock('@erp/print/report/periods', async () => {
    asked += 1;
    await answer;
    return { ...(await real()) };
  });
}

beforeEach(async () => {
  asked = 0;
  vi.resetModules();
  gate();
  h = await import('./helpers.tsx');
  d = await import('../data/helpers.tsx');
  rt = await import('../../src/index.ts');
});
afterEach(async () => {
  await app?.unmount();
  app = undefined;
  vi.doUnmock('@erp/print/report/periods');
  vi.restoreAllMocks();
});

const VARS = [
  { name: 'from', type: 'date' as const },
  { name: 'to', type: 'date' as const },
];
const LIST = '0190a2c4-0000-7000-8000-000000000001';

/** A block that reads a list; `period` puts a parameter bar with an initial period beside it. */
function report(period: boolean) {
  const items = [{ kind: 'period', fromVar: 'from', toVar: 'to', initial: 'thisYear' }];
  const scope = h.node('scope');
  const children = [
    scope,
    h.node('reader', {}),
    ...(period ? [h.node('report.params', { items })] : []),
  ];
  const root = h.node('stack', { testId: 's' }, { children });
  const cfg = h.config(
    [h.page('report', 'Report', root, { vars: VARS })],
    [h.nav('i', 'Report', 'report')],
  );
  const registry = h.testRegistry();
  registry.register({
    type: 'reader',
    version: 1,
    feature: 'core',
    settings: z.object({}),
    migrate: () => ({}),
    data: () => [{ source: 'records', kind: 'list', typeId: LIST }],
    component: async () => ({ default: () => <p>reader</p> }),
  });
  return { cfg, registry, scopeId: scope.id };
}

/** Says that what is drawn in it failed. */
class Caught extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? <p data-testid="failed">failed</p> : this.props.children;
  }
}

/** The page is there: the module comes from the disk, so in no fixed number of turns. */
const started = () =>
  vi.waitFor(async () => {
    await h.settle();
    if (!app?.host.querySelector('[data-testid="s"]')) throw new Error('not yet');
  });

const year = () => {
  const y = new Date().getUTCFullYear();
  return { from: `${y}-01-01`, to: `${y}-12-31` };
};

describe('a report page before the code of its periods is there', () => {
  it('shows nothing of itself until it is, then starts with its periods', async () => {
    const { cfg, registry, scopeId } = report(true);
    app = await h.mountApp(cfg, '/p/report', { registry });
    const waiting = app.host.querySelector('[data-slot="page-loading"]');
    expect(waiting?.getAttribute('aria-busy')).toBe('true');
    expect(app.host.querySelector('[data-testid="s"]')).toBeNull();
    come();
    await started();
    expect(app.host.querySelector('[data-slot="page-loading"]')).toBeNull();
    expect(h.scopeOf(scopeId).vars).toEqual(year());
    expect(asked).toBe(1);
  });

  it('is asked for by no other page', async () => {
    const { cfg, registry, scopeId } = report(false);
    app = await h.mountApp(cfg, '/p/report', { registry });
    expect(h.scopeOf(scopeId).vars).toEqual({ from: null, to: null });
    expect(asked).toBe(0);
  });

  it('keeps the variables of an open page that gets a bar meanwhile', async () => {
    const { cfg, registry, scopeId } = report(false);
    app = await h.mountApp(cfg, '/p/report', { registry });
    const next = report(true).cfg;
    const root = next.pages[0]?.root;
    const first = root?.children?.[0];
    if (!first) throw new Error('no block');
    first.id = scopeId;
    await app.configure(next);
    expect(h.scopeOf(scopeId).vars).toEqual({ from: null, to: null });
    expect(asked).toBe(0);
  });

  it('fails when it cannot be loaded, and asks for it anew when it is opened again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { cfg, registry, scopeId } = report(true);
    const around = (shown: ReactNode) => <Caught>{shown}</Caught>;
    app = await h.mountApp(cfg, '/p/report', { registry, around });
    fail();
    await h.settle();
    expect(app.host.querySelector('[data-testid="failed"]')).not.toBeNull();
    await app.unmount();

    gate();
    come();
    app = await h.mountApp(cfg, '/p/report', { registry, around });
    await started();
    expect(h.scopeOf(scopeId).vars).toEqual(year());
    expect(asked).toBe(2);
  });
});

describe('the prefetch of a report page', () => {
  const load = (client: ReturnType<Runtime['createRuntimeQueryClient']>) => {
    const { cfg, registry } = report(true);
    const { api, list } = d.fakeApi();
    const done = rt.loadPage(
      { config: cfg, registry, api, openable: rt.openablePages(cfg) },
      client,
      '/p/report',
      d.meOf(),
    );
    return { done, list };
  };

  it('asks nothing before the periods are there, then what its blocks declare', async () => {
    const client = rt.createRuntimeQueryClient();
    const { done, list } = load(client);
    await h.settle();
    expect(list).not.toHaveBeenCalled();
    come();
    await done;
    expect(list).toHaveBeenCalledTimes(1);
    client.clear();
  });

  it('asks nothing when somebody else signed in meanwhile', async () => {
    const { ME_KEY } = await import('../../src/data/keys.ts');
    const client = rt.createRuntimeQueryClient();
    client.setQueryData(ME_KEY, d.meOf());
    const { done, list } = load(client);
    client.setQueryData(ME_KEY, d.meOf({ user: 'u2' }));
    come();
    await done;
    expect(list).not.toHaveBeenCalled();
    client.clear();
  });

  it('does not fail when they cannot be loaded, and asks nothing', async () => {
    const client = rt.createRuntimeQueryClient();
    const { done, list } = load(client);
    fail();
    await expect(done).resolves.toBeUndefined();
    expect(list).not.toHaveBeenCalled();
    client.clear();
  });
});
