// The theme editor on a memory source: the section shows only with the grant and the feature; a
// change is one draft operation (an add when the stack has no theme, an update when it has one,
// never a second theme); an image is checked before any upload; the contrast of a colour is shown
// as a number with a warning in words.

import { afterEach, describe, expect, it } from 'vitest';
import { allGrants, noGrants } from '../../src/index.tsx';
import { click, type Mounted, setValue } from '../forms/helpers.tsx';
import {
  chooseFile,
  FILE,
  fakeTools,
  fileOf,
  openTheme,
  sectionTabs,
  settle,
  TEMPLATE_THEME,
  themeSource,
} from './helpers.tsx';

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

const field = (host: ParentNode, slot: string) =>
  host.querySelector(`[data-slot="${slot}"] input:not([type="color"])`) as HTMLInputElement;
const themes = (source: ReturnType<typeof themeSource>) =>
  source.live().filter((o) => o.kind === 'theme');

describe('the theme section', () => {
  it('shows after navigation with the grant and the feature', async () => {
    const opened = await openTheme({ section: false });
    view = opened.view;
    expect(sectionTabs(opened.host)).toEqual([
      'Pages',
      'Navigation',
      'Theme',
      'Data',
      'Roles',
      'Versions',
    ]);
  });

  it('is hidden without the feature', async () => {
    const opened = await openTheme({ features: ['core', 'builder'], section: false });
    view = opened.view;
    expect(sectionTabs(opened.host)).not.toContain('Theme');
  });

  it('is hidden without the grant for pages, even with the feature', async () => {
    const grants = { ...allGrants(), 'config.edit.pages': false };
    const opened = await openTheme({ source: themeSource({ grants }), section: false });
    view = opened.view;
    expect(sectionTabs(opened.host)).not.toContain('Theme');
    const none = await openTheme({ source: themeSource({ grants: noGrants() }), section: false });
    view.unmount();
    view = none.view;
    expect(sectionTabs(none.host)).not.toContain('Theme');
  });
});

describe('changes to the draft', () => {
  it('adds the theme with the first change and updates it after; never a second', async () => {
    const opened = await openTheme();
    view = opened.view;
    const { host, source } = opened;
    await setValue(field(host, 'theme-appName'), 'Acme Co');
    await settle();
    expect(source.calls).toHaveLength(1);
    expect(source.calls[0]).toMatchObject([
      { op: 'add', object: { kind: 'theme', key: 'x_theme', body: { appName: 'Acme Co' } } },
    ]);
    await setValue(field(host, 'theme-shortName'), 'Acme');
    await setValue(field(host, 'theme-primary'), '#2563EB');
    await settle();
    expect(source.calls.slice(1).every((c) => c[0]?.op === 'update')).toBe(true);
    const all = themes(source);
    expect(all).toHaveLength(1);
    expect(all[0]?.body).toEqual({
      appName: 'Acme Co',
      shortName: 'Acme',
      colors: { primary: '#2563eb' },
    });
  });

  it('two changes before the draft answers still make one theme', async () => {
    const opened = await openTheme();
    view = opened.view;
    const { host, source } = opened;
    const { act } = await import('react');
    await act(async () => {
      const name = field(host, 'theme-appName');
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      set?.call(name, 'A');
      name.dispatchEvent(new Event('input', { bubbles: true }));
      set?.call(name, 'AB');
      name.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await settle(60);
    expect(themes(source)).toHaveLength(1);
    expect(themes(source)[0]?.body).toEqual({ appName: 'AB' });
  });

  it('after the draft is discarded, the next change adds the theme again', async () => {
    const opened = await openTheme();
    view = opened.view;
    const { host, source } = opened;
    await setValue(field(host, 'theme-appName'), 'Acme Co');
    await settle();
    expect(themes(source)).toHaveLength(1);
    await click(
      [...host.querySelectorAll('button')].find((b) => b.textContent === 'Discard draft'),
    );
    await settle();
    expect(themes(source)).toHaveLength(0);
    expect(field(host, 'theme-appName').value).toBe('');
    await setValue(field(host, 'theme-appName'), 'Acme Again');
    await settle();
    expect(source.calls.at(-1)?.[0]?.op).toBe('add');
    expect(themes(source)).toHaveLength(1);
    expect(themes(source)[0]?.body).toEqual({ appName: 'Acme Again' });
  });

  it('updates the theme a template carries, under its id', async () => {
    const source = themeSource({ theme: { appName: 'Template', colors: { primary: '#111111' } } });
    const opened = await openTheme({ source });
    view = opened.view;
    expect(field(opened.host, 'theme-appName').value).toBe('Template');
    await setValue(field(opened.host, 'theme-accent'), '#eeeeee');
    await settle();
    expect(source.calls).toHaveLength(1);
    expect(source.calls[0]).toMatchObject([
      {
        op: 'update',
        id: TEMPLATE_THEME,
        body: { appName: 'Template', colors: { primary: '#111111', accent: '#eeeeee' } },
      },
    ]);
    expect(themes(source)).toHaveLength(1);
  });

  it('a cleared text is an absent member, never an empty one', async () => {
    const source = themeSource({ theme: { appName: 'Template', shortName: 'Tpl' } });
    const opened = await openTheme({ source });
    view = opened.view;
    await setValue(field(opened.host, 'theme-appName'), '');
    await settle();
    const body = source.calls[0]?.[0] as unknown as { body: Record<string, unknown> };
    expect(body.body).toEqual({ shortName: 'Tpl' });
    expect('appName' in body.body).toBe(false);
  });

  it('keeps a text that is not valid on screen, does not send it and blocks the publish', async () => {
    const opened = await openTheme();
    view = opened.view;
    const { host, source } = opened;
    await setValue(field(host, 'theme-shortName'), 'a'.repeat(13));
    await setValue(field(host, 'theme-primary'), '#12');
    await settle();
    expect(source.calls).toHaveLength(0);
    expect(field(host, 'theme-shortName').value).toBe('a'.repeat(13));
    expect(host.textContent).toContain('Use at most 12 characters.');
    expect(host.textContent).toContain('Write the colour as #rrggbb');
    expect(host.textContent).toContain('Some settings are not valid yet');
    await setValue(field(host, 'theme-shortName'), 'Acme');
    await setValue(field(host, 'theme-primary'), '#123456');
    await settle();
    expect(host.textContent).not.toContain('Some settings are not valid yet');
    expect(themes(source)[0]?.body).toEqual({ shortName: 'Acme', colors: { primary: '#123456' } });
  });

  it('shows what the installed app shows for each name', async () => {
    const opened = await openTheme();
    view = opened.view;
    const { host } = opened;
    expect(host.querySelector('[data-slot="theme-appName"]')?.textContent).toContain(
      'The app is called: the workspace name',
    );
    await setValue(field(host, 'theme-appName'), 'Acme Co');
    expect(host.querySelector('[data-slot="theme-appName"]')?.textContent).toContain(
      'The app is called: Acme Co',
    );
    expect(host.querySelector('[data-slot="theme-shortName"]')?.textContent).toContain(
      'Under the icon: Acme Co',
    );
  });
});

describe('the contrast of a colour', () => {
  it('shows the ratio with the text colour, and a warning in words under 4.5', async () => {
    const opened = await openTheme();
    view = opened.view;
    const { host } = opened;
    const box = () => host.querySelector('[data-slot="theme-primary"]') as HTMLElement;
    expect(box().querySelector('[data-slot="theme-contrast"]')).toBeNull();
    await setValue(field(host, 'theme-primary'), '#0f172a');
    expect(box().querySelector('[data-slot="theme-ratio"]')?.textContent).toBe(
      'Contrast with the text colour the app draws on it (#ffffff): 17.85 to 1',
    );
    expect(box().querySelector('[data-slot="theme-warning"]')).toBeNull();
    await setValue(field(host, 'theme-primary'), '#808080');
    expect(box().querySelector('[data-slot="theme-ratio"]')?.textContent).toContain('3.95 to 1');
    expect(box().querySelector('[data-slot="theme-warning"]')?.textContent).toContain(
      'Warning: the contrast is below 4.5 to 1',
    );
    await setValue(field(host, 'theme-primary'), '#ffffff');
    expect(box().querySelector('[data-slot="theme-ratio"]')?.textContent).toContain(
      '(#000000): 21.00 to 1',
    );
  });
});

describe('images', () => {
  const icon = (host: ParentNode) =>
    host.querySelector('[data-slot="theme-icon"] input[type="file"]') as HTMLInputElement;
  const logo = (host: ParentNode) =>
    host.querySelector('[data-slot="theme-logo"] input[type="file"]') as HTMLInputElement;

  it('refuses an icon that is not square, before any upload', async () => {
    const tools = fakeTools({ width: 800, height: 600 });
    const opened = await openTheme({ tools });
    view = opened.view;
    await chooseFile(icon(opened.host), fileOf('a.png', 'image/png'));
    expect(opened.host.querySelector('[data-slot="theme-problem"]')?.textContent).toBe(
      'The image is not square. Use an image whose width and height are the same.',
    );
    expect(opened.upload).not.toHaveBeenCalled();
    expect(tools.render).not.toHaveBeenCalled();
    expect(opened.source.calls).toHaveLength(0);
  });

  it('refuses an icon under 512 by 512 pixels, before any upload', async () => {
    const opened = await openTheme({ tools: fakeTools({ width: 256, height: 256 }) });
    view = opened.view;
    await chooseFile(icon(opened.host), fileOf('a.png', 'image/png'));
    expect(opened.host.querySelector('[data-slot="theme-problem"]')?.textContent).toBe(
      'The image is smaller than 512 by 512 pixels.',
    );
    expect(opened.upload).not.toHaveBeenCalled();
  });

  it('refuses an icon whose drawn PNG is over 512 kB, before any upload', async () => {
    const tools = fakeTools({ width: 2048, height: 2048 });
    tools.render.mockImplementation(
      async (_file: File, side: number) => new Uint8Array(side === 512 ? 512 * 1024 + 1 : 10),
    );
    const opened = await openTheme({ tools });
    view = opened.view;
    await chooseFile(icon(opened.host), fileOf('photo.jpg', 'image/jpeg'));
    expect(opened.host.querySelector('[data-slot="theme-problem"]')?.textContent).toContain(
      'The app icon made from this image is larger than 512 kB.',
    );
    expect(opened.upload).not.toHaveBeenCalled();
    expect(opened.source.calls).toHaveLength(0);
  });

  it('draws 192 and 512 pixel PNGs, uploads three files and sets icons in one operation', async () => {
    const tools = fakeTools({ width: 1024, height: 1024 });
    const opened = await openTheme({ tools });
    view = opened.view;
    await chooseFile(icon(opened.host), fileOf('big.webp', 'image/webp'));
    expect(tools.render.mock.calls.map((c) => c[1])).toEqual([192, 512]);
    const purposes = opened.upload.mock.calls.map((c) => (c[0] as { purpose: string }).purpose);
    expect([...purposes].sort()).toEqual(['icon192', 'icon512', 'iconMaskable512']);
    for (const [input] of opened.upload.mock.calls as [{ contentType: string }][]) {
      expect(input.contentType).toBe('image/png');
    }
    expect(opened.source.calls).toHaveLength(1);
    expect(themes(opened.source)[0]?.body).toEqual({
      icons: { s192: FILE(2), s512: FILE(3), maskable512: FILE(4) },
    });
    // "Remove" is one operation without `icons`.
    await click(
      [...opened.host.querySelectorAll('button')].find(
        (b) => b.textContent === 'Remove the app icon',
      ),
    );
    await settle();
    expect(opened.source.calls).toHaveLength(2);
    expect(themes(opened.source)[0]?.body).toEqual({});
  });

  it('writes no icons when one of the three uploads fails', async () => {
    const { vi } = await import('vitest');
    const upload = vi.fn(async ({ purpose }: { purpose: string }) => {
      if (purpose === 'icon512') throw new Error('storage down');
      return { fileId: FILE(2) };
    });
    const opened = await openTheme({ tools: fakeTools({ width: 512, height: 512 }), upload });
    view = opened.view;
    await chooseFile(icon(opened.host), fileOf('a.png', 'image/png'));
    expect(opened.source.calls).toHaveLength(0);
    expect(opened.host.querySelector('[data-slot="theme-problem"]')?.textContent).toContain(
      'The upload failed and nothing was changed.',
    );
    expect(themes(opened.source)).toHaveLength(0);
  });

  it('uploads the logo as purpose logo and sets logoFileId; refuses a big or wrong file', async () => {
    const opened = await openTheme({ tools: fakeTools({ width: 10, height: 10 }) });
    view = opened.view;
    await chooseFile(logo(opened.host), fileOf('big.png', 'image/png', 512 * 1024 + 1));
    expect(opened.host.querySelector('[data-slot="theme-problem"]')?.textContent).toBe(
      'The file is larger than 512 kB.',
    );
    await chooseFile(logo(opened.host), fileOf('a.gif', 'image/gif'));
    expect(opened.host.querySelector('[data-slot="theme-problem"]')?.textContent).toBe(
      'Use a PNG, JPEG or WebP image.',
    );
    expect(opened.upload).not.toHaveBeenCalled();
    await chooseFile(logo(opened.host), fileOf('a.png', 'image/png'));
    expect(opened.upload).toHaveBeenCalledTimes(1);
    expect(opened.upload.mock.calls[0]?.[0]).toMatchObject({
      purpose: 'logo',
      contentType: 'image/png',
    });
    expect(themes(opened.source)[0]?.body).toEqual({ logoFileId: FILE(1) });
    expect(opened.host.querySelector('[data-slot="theme-logo"] img')?.getAttribute('src')).toBe(
      `/api/files/${FILE(1)}`,
    );
    await click(
      [...opened.host.querySelectorAll('button')].find((b) => b.textContent === 'Remove the logo'),
    );
    await settle();
    expect(themes(opened.source)[0]?.body).toEqual({});
  });
});
