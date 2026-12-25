// `BlockDefinition.shown` (TIP14S01): a block with nothing to show this person is absent, without
// a chunk, a placeholder or a flash of one; only such a definition reads the page scope.
import type { BlockNode, ResolvedRecordType } from '@erp/config';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  type BlockDefinition,
  type BlockProps,
  BlockRuntimeContext,
  blockShown,
  createRegistry,
  defineBlock,
} from '../src';
import {
  fakeRuntime,
  type Greeting,
  greetingBlock,
  type Mounted,
  mount,
} from './contract/helpers.tsx';

const node = (settings: Record<string, unknown> = { greeting: 'Hello' }, v = 1): BlockNode =>
  ({ id: '0190a2c4-0000-7000-8000-00000000000a', type: 'greeting', v, settings }) as BlockNode;
const recordTypes = [{ id: 'id-unit', key: 'unit' }] as unknown as ResolvedRecordType[];

let view: Mounted;
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  view = mount();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  view.unmount();
  vi.restoreAllMocks();
});

/** Draws the greeting block with `shown`; `usePageScope` answers and is watched. */
function setup(shown?: BlockDefinition<Greeting>['shown'], features = ['core']) {
  const component = vi.fn(async () => ({
    default: ({ settings }: BlockProps<Greeting>) => <p>{settings.greeting}</p>,
  }));
  const def = greetingBlock({ component, ...(shown ? { shown } : {}) });
  const registry = createRegistry();
  registry.register(def);
  const usePageScope = vi.fn(() => ({
    pageId: 'p1',
    scope: { user: { id: 'u1' }, now: '2026-12-24T00:00:00.000Z', page: {}, vars: {} },
    recordTypes,
    setVariable: () => {},
  }));
  const draw = (n: BlockNode = node()) => (
    <StrictMode>
      <BlockRuntimeContext.Provider value={{ ...fakeRuntime(features), usePageScope }}>
        <BlockBoundary registry={registry} node={n} />
      </BlockRuntimeContext.Provider>
    </StrictMode>
  );
  return { def, component, usePageScope, draw };
}

describe('a block with `shown`', () => {
  it('is absent when it answers false: nothing drawn, no chunk, no loading placeholder', async () => {
    const shown = vi.fn(() => false);
    const { component, draw } = setup(shown);
    // Every state of the host, not only the last one: a placeholder that flashes is seen too.
    const added: Node[] = [];
    const watcher = new MutationObserver((list) => {
      for (const m of list) added.push(...m.addedNodes);
    });
    watcher.observe(view.host, { childList: true, subtree: true });
    await view.render(draw());
    watcher.disconnect();
    expect(added).toEqual([]);
    expect(view.host.innerHTML).toBe('');
    expect(view.host.querySelector('[data-slot="block-loading"]')).toBeNull();
    expect(component).toHaveBeenCalledTimes(0);
    expect(shown).toHaveBeenCalledWith({ greeting: 'Hello' }, { features: ['core'], recordTypes });
  });

  it('is drawn when it answers true, and follows changed settings', async () => {
    const { draw } = setup((s) => s.greeting !== 'none');
    await view.render(draw());
    expect(view.host.textContent).toBe('Hello');
    await view.render(draw(node({ greeting: 'none' })));
    expect(view.host.innerHTML).toBe('');
    await view.render(draw(node({ greeting: 'Again' })));
    expect(view.host.textContent).toBe('Again');
  });

  it('is drawn when it throws, with a warning that leaves the settings out', async () => {
    const { draw } = setup((s) => {
      throw new Error(`cannot judge ${s.greeting}`);
    });
    await view.render(draw());
    expect(view.host.textContent).toBe('Hello');
    expect(warn).toHaveBeenCalled();
    expect(JSON.stringify(warn.mock.calls)).not.toContain('Hello');
  });

  it('shows its own placeholder, unasked, when the settings cannot be migrated', async () => {
    const shown = vi.fn(() => false);
    const { component, draw } = setup(shown);
    await view.render(draw(node({ greeting: '' })));
    const placeholder = view.host.querySelector('[data-slot="block-placeholder"]');
    expect(placeholder?.getAttribute('data-reason')).toBe('migrate');
    expect(shown).not.toHaveBeenCalled();
    expect(component).not.toHaveBeenCalled();
  });

  it('is not asked when the feature is off', async () => {
    const shown = vi.fn(() => true);
    const { usePageScope, draw } = setup(shown, []);
    await view.render(draw());
    expect(view.host.innerHTML).toBe('');
    expect(shown).not.toHaveBeenCalled();
    expect(usePageScope).not.toHaveBeenCalled();
  });
});

describe('a block without `shown`', () => {
  it('is drawn and never calls usePageScope', async () => {
    const { usePageScope, draw } = setup();
    await view.render(draw());
    expect(view.host.textContent).toBe('Hello');
    expect(usePageScope).not.toHaveBeenCalled();
  });
});

describe('blockShown', () => {
  const given = { features: ['core'], recordTypes };

  it('answers what `shown` says of the migrated settings', () => {
    const def = greetingBlock({
      version: 2,
      migrate: () => ({ greeting: 'migrated' }),
      shown: (s) => s.greeting === 'migrated',
    });
    expect(blockShown(def, node({ old: 1 }, 1), given)).toBe(true);
    expect(blockShown(def, node({ greeting: 'Hello' }, 2), given)).toBe(false);
  });

  it('is true without `shown`, for settings of a newer version, and when `shown` throws', () => {
    expect(blockShown(greetingBlock(), node({}, 9), given)).toBe(true);
    expect(blockShown(greetingBlock({ shown: () => false }), node(undefined, 9), given)).toBe(true);
    const shown = () => {
      throw new Error('no');
    };
    expect(blockShown(greetingBlock({ shown }), node(), given)).toBe(true);
  });
});

describe('defineBlock', () => {
  it('refuses a `shown` that is not a function', () => {
    expect(() => defineBlock(greetingBlock({ shown: true as never }))).toThrow(
      'shown must be a function when present',
    );
    expect(() => defineBlock(greetingBlock({ shown: () => true }))).not.toThrow();
  });
});
