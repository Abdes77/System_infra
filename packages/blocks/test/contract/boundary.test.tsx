import type { BlockNode } from '@erp/config';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  BlockBoundary,
  type BlockProps,
  type BlockRegistry,
  BlockRuntimeContext,
  createRegistry,
} from '../../src';
import { fakeRuntime, greetingBlock, type Mounted, mount } from './helpers.tsx';

const node = (type: string, v: number, settings: Record<string, unknown>): BlockNode =>
  ({ id: '0190a2c4-0000-7000-8000-00000000000a', type, v, settings }) as BlockNode;

let view: Mounted;
let registry: BlockRegistry;

beforeEach(() => {
  view = mount();
  registry = createRegistry();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  view.unmount();
  vi.restoreAllMocks();
});

function page(features: string[], blocks: ReactNode) {
  return (
    <BlockRuntimeContext.Provider value={fakeRuntime(features)}>
      {blocks}
      <p data-testid="sibling">still here</p>
    </BlockRuntimeContext.Provider>
  );
}

const placeholder = () => view.host.querySelector('[data-slot="block-placeholder"]');
const siblingShown = () =>
  expect(view.host.querySelector('[data-testid="sibling"]')?.textContent).toBe('still here');

describe('BlockBoundary', () => {
  it('renders a known block lazily with its migrated settings, children and slots', async () => {
    const component = vi.fn(async () => ({
      default: ({ settings, children, slots, id }: BlockProps<{ greeting: string }>) => (
        <section data-id={id}>
          <p data-testid="greeting">{settings.greeting}</p>
          {children}
          {slots?.side}
        </section>
      ),
    }));
    registry.register(greetingBlock({ component }));
    await view.render(
      page(
        ['core'],
        <BlockBoundary
          registry={registry}
          node={node('greeting', 1, { greeting: 'Hi' })}
          slots={{ side: <i>side</i> }}
        >
          <b>child</b>
        </BlockBoundary>,
      ),
    );
    expect(view.host.querySelector('[data-testid="greeting"]')?.textContent).toBe('Hi');
    expect(view.host.textContent).toContain('child');
    expect(view.host.textContent).toContain('side');
    expect(component).toHaveBeenCalledTimes(1);
    expect(placeholder()).toBeNull();
  });

  it('shows a placeholder for an unknown block type', async () => {
    await view.render(
      page(['core'], <BlockBoundary registry={registry} node={node('nosuch', 1, {})} />),
    );
    expect(placeholder()?.getAttribute('data-reason')).toBe('unknown');
    expect(placeholder()?.textContent).toContain('"nosuch" is unknown');
    siblingShown();
  });

  it('shows a placeholder when the settings cannot be migrated', async () => {
    const component = vi.fn(greetingBlock().component);
    registry.register(
      greetingBlock({
        version: 2,
        component,
        migrate: () => {
          throw new Error('cannot upgrade');
        },
      }),
    );
    await view.render(
      page(
        ['core'],
        <BlockBoundary registry={registry} node={node('greeting', 1, { old: true })} />,
      ),
    );
    expect(placeholder()?.getAttribute('data-reason')).toBe('migrate');
    expect(placeholder()?.textContent).toContain('settings could not be upgraded');
    expect(component).not.toHaveBeenCalled();
    siblingShown();
  });

  it('shows a placeholder when the chunk fails to load', async () => {
    registry.register(
      greetingBlock({
        component: () => Promise.reject(new Error('Failed to fetch dynamically imported module')),
      }),
    );
    await view.render(
      page(
        ['core'],
        <BlockBoundary registry={registry} node={node('greeting', 1, { greeting: 'Hi' })} />,
      ),
    );
    expect(placeholder()?.getAttribute('data-reason')).toBe('chunk');
    expect(placeholder()?.textContent).toContain('could not be loaded');
    siblingShown();
  });

  it('shows a placeholder when the block throws while rendering', async () => {
    registry.register(
      greetingBlock({
        component: async () => ({
          default: () => {
            throw new Error('render failed');
          },
        }),
      }),
    );
    await view.render(
      page(
        ['core'],
        <BlockBoundary registry={registry} node={node('greeting', 1, { greeting: 'Hi' })} />,
      ),
    );
    expect(placeholder()?.getAttribute('data-reason')).toBe('render');
    expect(placeholder()?.textContent).toContain('failed to display');
    siblingShown();
  });

  it('renders nothing and loads no chunk for a block whose feature the tenant lacks', async () => {
    const component = vi.fn(greetingBlock().component);
    registry.register(greetingBlock({ type: 'builderonly', feature: 'builder', component }));
    await view.render(
      <BlockRuntimeContext.Provider value={fakeRuntime(['core'])}>
        <div data-testid="slot">
          <BlockBoundary registry={registry} node={node('builderonly', 1, { greeting: 'Hi' })} />
        </div>
      </BlockRuntimeContext.Provider>,
    );
    const slot = view.host.querySelector('[data-testid="slot"]');
    expect(slot?.childNodes.length).toBe(0);
    expect(placeholder()).toBeNull();
    expect(component).not.toHaveBeenCalled();
  });

  it('needs a block runtime around it', async () => {
    registry.register(greetingBlock());
    await expect(
      view.render(
        <BlockBoundary registry={registry} node={node('greeting', 1, { greeting: 'Hi' })} />,
      ),
    ).rejects.toThrow(/BlockBoundary must be used inside a block runtime/);
  });
});

describe('settings validation in the boundary', () => {
  it('treats stored settings the schema refuses as a failed migration', async () => {
    registry.register(greetingBlock({ settings: z.object({ greeting: z.string().min(3) }) }));
    await view.render(
      page(
        ['core'],
        <BlockBoundary registry={registry} node={node('greeting', 1, { greeting: 'x' })} />,
      ),
    );
    expect(placeholder()?.getAttribute('data-reason')).toBe('migrate');
  });
});
