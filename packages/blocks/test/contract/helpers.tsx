import { readFileSync } from 'node:fs';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { z } from 'zod';
import type { BlockDefinition, BlockProps, BlockRuntime } from '../../src';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
export const i18n = await initI18n({
  fetcher: async () => ({ ok: true, json: async () => en }),
});

/** A runtime whose data hooks are never expected to be called. */
export function fakeRuntime(features: string[]): BlockRuntime {
  const unused = (): never => {
    throw new Error('not used by this test');
  };
  return {
    features,
    useRecords: unused,
    useRecord: unused,
    useTotals: unused,
    useLabels: unused,
    useAction: unused,
    usePageScope: unused,
  };
}

export interface Mounted {
  host: HTMLElement;
  render(node: ReactNode): Promise<void>;
  unmount(): void;
}

export function mount(): Mounted {
  const host = document.createElement('div');
  document.body.append(host);
  const root: Root = createRoot(host);
  return {
    host,
    async render(node) {
      await act(async () => {
        root.render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>);
      });
      // Let lazy chunks resolve and suspended trees commit.
      for (let i = 0; i < 5; i++) {
        await act(async () => {
          await new Promise((r) => setTimeout(r, 0));
        });
      }
    },
    unmount() {
      act(() => root.unmount());
      host.remove();
    },
  };
}

export const greetingSettings = z.object({ greeting: z.string().min(1) });
export type Greeting = z.infer<typeof greetingSettings>;

/** A block that renders its greeting; its component loader can be watched. */
export function greetingBlock(
  overrides: Partial<BlockDefinition<Greeting>> = {},
): BlockDefinition<Greeting> {
  return {
    type: 'greeting',
    version: 1,
    feature: 'core',
    settings: greetingSettings,
    migrate: (s) => greetingSettings.parse(s),
    component: async () => ({
      default: ({ settings }: BlockProps<Greeting>) => (
        <p data-testid="greeting">{settings.greeting}</p>
      ),
    }),
    ...overrides,
  };
}
