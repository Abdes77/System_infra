// What the installed app and the browser show of the tenant: the Apple touch icon, the theme colour
// of the browser's bar and the page title. Each element is created once and updated afterwards. A
// value only ever goes into an attribute or `textContent` through the DOM, never into markup, and
// a colour or an address is checked first.
import type { Branding } from '../api';

const DEFAULT_ICON = '/icon-192.png';
const DEFAULT_COLOR = '#0f172a';
const COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
/** The tenant's icon is a file of the host: `/api/files/<id>`. */
const FILE = /^\/api\/files\/[\w-]+$/;

function element(selector: string, make: () => HTMLElement): HTMLElement {
  const found = document.head.querySelector<HTMLElement>(selector);
  if (found) return found;
  const created = make();
  document.head.append(created);
  return created;
}

/**
 * Sets the page's Apple icon, theme colour and title from the branding. Without branding (the app
 * host, or before it is known) the default icon, colour and `defaultTitle` stand.
 */
export function applyInstallMeta(
  branding: Pick<Branding, 'name' | 'iconUrl' | 'colors'> | undefined,
  defaultTitle: string,
): void {
  const icon = element('link[rel="apple-touch-icon"]', () => {
    const link = document.createElement('link');
    link.rel = 'apple-touch-icon';
    return link;
  });
  const iconUrl = branding?.iconUrl;
  icon.setAttribute('href', iconUrl && FILE.test(iconUrl) ? iconUrl : DEFAULT_ICON);

  const meta = element('meta[name="theme-color"]', () => {
    const m = document.createElement('meta');
    m.name = 'theme-color';
    return m;
  });
  const primary = branding?.colors?.primary;
  meta.setAttribute('content', primary && COLOR.test(primary) ? primary : DEFAULT_COLOR);

  document.title = branding?.name.trim() ? branding.name : defaultTitle;
}
