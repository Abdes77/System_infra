// The app's start (TDEPS03 review): the kind of the address is learned (`learnHostKind`) before
// the device start runs, because `startDevice` decides by `isAppHost` whether to start a
// workspace's device copy. On the shared address of test hosting (`erp-test.vercel.app`, whose
// first label says nothing) a device start that ran first would open a workspace copy there.
// Every module `main.tsx` loads is a fake that records the order of the calls.
import { afterEach, describe, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => ({ order: [] as string[], release: () => {} }));

vi.mock('@erp/ui/styles.css', () => ({}));
vi.mock('@erp/i18n', () => ({
  I18nextProvider: () => null,
  initI18n: async () => ({}),
}));
vi.mock('react-dom/client', () => ({ createRoot: () => ({ render: () => {} }) }));
vi.mock('../src/api', () => ({ queryClient: {} }));
vi.mock('../src/router', () => ({ router: {} }));
// The shared address draws no block, so it asks for none of their code.
vi.mock('../src/views/shell', () => ({
  registry: {},
  loadBlocks: async () => {
    calls.order.push('loadBlocks');
  },
}));
vi.mock('../src/pwa', () => ({
  registerServiceWorker: async () => {},
  watchChunkErrors: () => {},
}));
vi.mock('../src/host', () => ({
  isAppHost: () => true,
  learnHostKind: () =>
    new Promise((resolve) => {
      calls.order.push('learnHostKind:start');
      calls.release = () => {
        calls.order.push('learnHostKind:done');
        resolve('app');
      };
    }),
}));
vi.mock('../src/device', () => ({
  currentDeviceBoot: () => null,
  startDevice: async () => {
    calls.order.push('startDevice');
  },
  preloadStartScreen: async () => {
    calls.order.push('preloadStartScreen');
  },
}));

afterEach(() => {
  document.body.innerHTML = '';
});

describe('main: the start', () => {
  it('learns the kind of the address before the device start', async () => {
    document.body.innerHTML = '<div id="root"></div>';
    const started = import('../src/main.tsx');
    await vi.waitFor(() => expect(calls.order).toContain('learnHostKind:start'));
    // While the answer is outstanding, the device start has not run.
    await new Promise((r) => setTimeout(r, 20));
    expect(calls.order).toEqual(['learnHostKind:start']);
    calls.release();
    await started;
    expect(calls.order).toEqual([
      'learnHostKind:start',
      'learnHostKind:done',
      'startDevice',
      'preloadStartScreen',
    ]);
  });
});
