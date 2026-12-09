// `applyInstallMeta` (T04S23): the Apple icon, the theme colour and the title follow the branding;
// each element exists once however often it is called.
import { beforeEach, describe, expect, it } from 'vitest';
import { applyInstallMeta } from '../src/pwa/install-meta.ts';

const icons = () => document.head.querySelectorAll('link[rel="apple-touch-icon"]');
const themes = () => document.head.querySelectorAll('meta[name="theme-color"]');

beforeEach(() => {
  document.head.innerHTML = '';
  document.title = 'before';
});

describe('applyInstallMeta', () => {
  it('uses the tenant icon, colour and name', () => {
    applyInstallMeta(
      { name: 'Acme', iconUrl: '/api/files/abc-1', colors: { primary: '#7c3aed' } },
      'Workspace',
    );
    expect(icons()[0]?.getAttribute('href')).toBe('/api/files/abc-1');
    expect(themes()[0]?.getAttribute('content')).toBe('#7c3aed');
    expect(document.title).toBe('Acme');
  });

  it('falls back to the defaults without icons and colours', () => {
    applyInstallMeta({ name: 'Acme', colors: {} }, 'Workspace');
    expect(icons()[0]?.getAttribute('href')).toBe('/icon-192.png');
    expect(themes()[0]?.getAttribute('content')).toBe('#0f172a');
    expect(document.title).toBe('Acme');
  });

  it('creates each element once when called twice, and updates it', () => {
    applyInstallMeta({ name: 'A', colors: { primary: '#111111' } }, 'Workspace');
    applyInstallMeta({ name: 'B', iconUrl: '/api/files/x', colors: { primary: '#222222' } }, 'W');
    expect(icons()).toHaveLength(1);
    expect(themes()).toHaveLength(1);
    expect(icons()[0]?.getAttribute('href')).toBe('/api/files/x');
    expect(themes()[0]?.getAttribute('content')).toBe('#222222');
    expect(document.title).toBe('B');
  });

  it('shows the default title on the app host and refuses values that are not an icon or colour', () => {
    applyInstallMeta(undefined, 'Workspace');
    expect(document.title).toBe('Workspace');
    expect(icons()[0]?.getAttribute('href')).toBe('/icon-192.png');
    applyInstallMeta(
      { name: '<b>x</b>', iconUrl: 'javascript:alert(1)', colors: { primary: 'red;x' } },
      'Workspace',
    );
    expect(icons()[0]?.getAttribute('href')).toBe('/icon-192.png');
    expect(themes()[0]?.getAttribute('content')).toBe('#0f172a');
    expect(document.title).toBe('<b>x</b>');
    expect(document.head.querySelector('b')).toBeNull();
  });
});
