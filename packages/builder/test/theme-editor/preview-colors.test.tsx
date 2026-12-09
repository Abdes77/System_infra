// The preview is drawn with the colours of the draft's theme, set as variables on its own element
// only: nothing on the document or around the preview changes.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Preview, type PreviewApi } from '../../src/index.tsx';
import { type Mounted, mount } from '../forms/helpers.tsx';

const registry = createRegistry();
registerStandardBlocks(registry);
const api = {
  me: { get: vi.fn() },
  records: {},
  config: {
    resolved: vi.fn(async () => ({
      version: 1,
      config: {
        recordTypes: [],
        navigation: [],
        pages: [],
        roles: [],
        heldRoleIds: [],
        grants: {},
      },
    })),
  },
} as unknown as PreviewApi;

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

describe('the colours of the preview', () => {
  it('sets the variables of themeVariables on the preview element only', async () => {
    view = mount();
    await view.render(
      <div data-slot="around">
        <Preview
          api={api}
          registry={registry}
          pageId={null}
          rev={1}
          colors={{ primary: '#0f172a', accent: '#fde68a' }}
        />
      </div>,
    );
    const el = view.host.querySelector('[data-slot="preview-page"]') as HTMLElement;
    expect(el.style.getPropertyValue('--primary')).toBe('#0f172a');
    expect(el.style.getPropertyValue('--primary-foreground')).toBe('#ffffff');
    expect(el.style.getPropertyValue('--accent')).toBe('#fde68a');
    expect(el.style.getPropertyValue('--accent-foreground')).toBe('#000000');
    const around = view.host.querySelector('[data-slot="around"]') as HTMLElement;
    expect(around.style.getPropertyValue('--primary')).toBe('');
    expect(document.documentElement.style.getPropertyValue('--primary')).toBe('');
    expect(document.body.style.getPropertyValue('--primary')).toBe('');
    view.unmount();
    view = undefined;
    expect(document.documentElement.style.getPropertyValue('--primary')).toBe('');
  });

  it('sets nothing without a theme colour', async () => {
    view = mount();
    await view.render(<Preview api={api} registry={registry} pageId={null} rev={1} />);
    const el = view.host.querySelector('[data-slot="preview-page"]') as HTMLElement;
    expect(el.getAttribute('style') ?? '').toBe('');
  });
});
