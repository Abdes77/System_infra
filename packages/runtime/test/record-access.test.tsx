// "Who can see this?" on a record, through the runtime (TUI02S12b): `onRecordAccess` of the app
// reaches the detail block of a page, and nothing else that draws a record: not an app that gives
// none (the portal, the builder's preview), not a screen of the assistant or a shared one, which
// `AnswerScreen` draws, and not a printed page.
import type { ScreenDoc } from '@erp/api-contract/screen';
import { createRegistry, type PrintContext, registerStandardBlocks } from '@erp/blocks';
import type { BlockNode, ResolvedConfig } from '@erp/config';
import { I18nextProvider } from '@erp/i18n';
import { act, type ReactNode, Suspense } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { itemType, row, TITLE, TYPE } from '../../blocks/test/list/helpers.tsx';
import { AnswerScreen, AppRuntime, type RuntimeApi } from '../src/index.ts';
import { printTree } from '../src/print/tree.ts';
import { meOf } from './data/helpers.tsx';
import { click, config, i18n, nav, page, settle } from './render/helpers.tsx';

const RECORD = row(7).id;
const DETAIL: BlockNode = {
  id: '0190a2c4-0000-7000-8000-0000000000c1',
  type: 'detail',
  v: 1,
  settings: {
    typeId: TYPE,
    recordId: { value: RECORD },
    sections: [{ fields: [TITLE] }],
    showPdf: true,
  },
};
const CONFIG: ResolvedConfig = {
  ...config([page('home', 'Home', DETAIL)], [nav('n1', 'Home', 'home')]),
  recordTypes: [itemType()],
};
const registry = createRegistry();
registerStandardBlocks(registry);

let mounted: { root: Root; host: HTMLElement } | undefined;
beforeAll(async () => {
  await import('../src/render/AnswerScreen.tsx');
  await registry.get('detail')?.component();
}, 60_000);
afterEach(async () => {
  await act(async () => mounted?.root.unmount());
  mounted?.host.remove();
  mounted = undefined;
});

/** The app for a person who may do everything; `children` in place of the page. */
async function draw(
  onRecordAccess?: (typeId: string, recordId: string) => void,
  children?: ReactNode,
): Promise<HTMLElement> {
  const api = {
    me: {
      get: async () => ({
        ...meOf(),
        features: ['core', 'records.pdf', 'access.explain'],
        grants: { manageMembers: true },
      }),
    },
    records: { get: async () => row(7), labels: async () => ({}) },
  } as unknown as RuntimeApi;
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  mounted = { root, host };
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <AppRuntime
          config={CONFIG}
          registry={registry}
          api={api}
          location="/p/home"
          navigate={vi.fn()}
          {...(onRecordAccess ? { onRecordAccess } : {})}
        >
          {children}
        </AppRuntime>
      </I18nextProvider>,
    );
  });
  await settle();
  // The record is there, so a missing button is no matter of waiting.
  await vi.waitFor(() => expect(host.textContent).toContain('Item 7'));
  return host;
}
const button = (host: HTMLElement) => host.querySelector('[data-slot="record-access"]');

describe('"Who can see this?" through the runtime', () => {
  it('stands on a record of a page and hands the app its type and id', async () => {
    const open = vi.fn();
    const host = await draw(open);
    expect(button(host)?.textContent).toBe('Who can see this?');
    await click(button(host));
    expect(open.mock.calls).toEqual([[TYPE, RECORD]]);
  });

  it('is not there when the app gives no way, whatever the features and grants say', async () => {
    const host = await draw();
    expect(button(host)).toBeNull();
    expect(host.textContent).not.toMatch(/who can see/i);
  });

  it('is not in a screen of the assistant, nor in a shared one', async () => {
    const screen: ScreenDoc = { format: 1, title: 'One item', root: DETAIL };
    const host = await draw(
      vi.fn(),
      <Suspense fallback={null}>
        <AnswerScreen screen={screen} />
      </Suspense>,
    );
    expect(host.querySelector('[data-slot="answer-screen"] [data-slot="detail-block"]')).not.toBe(
      null,
    );
    expect(button(host)).toBeNull();
    expect(host.textContent).not.toMatch(/who can see/i);
  });

  it('is not on a printed page', () => {
    const scope = { user: { id: null }, now: '2030-01-01T00:00:00.000Z', page: {}, vars: {} };
    const ctx: PrintContext = {
      lang: 'en',
      scope,
      recordTypes: [itemType()],
      record: () => row(7),
      label: () => undefined,
      t: (key) => i18n.t(key as never, { ns: 'records' }) as string,
    };
    const printed = JSON.stringify(
      printTree(DETAIL, { registry, features: ['core', 'access.explain'], scope }, ctx),
    );
    expect(printed).toContain('Item 7');
    expect(printed).not.toMatch(/who can see/i);
  });
});
