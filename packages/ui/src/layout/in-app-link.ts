// The one rule that decides whether a click on a link stays in the app (the app's router opens it)
// or is left to the browser. The same cases as the `Link` of TanStack Router (modifier keys, the
// main button, `target`), plus `download`, other origins and hash-only links. It knows nothing of
// routes: the caller decides which of the paths it gets it routes.

/** What `inAppHref` reads of a click: a React `MouseEvent` and a DOM `MouseEvent` both fit. */
export type InAppClick = {
  readonly defaultPrevented: boolean;
  readonly button: number;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly target: EventTarget | null;
};

/**
 * The path, with its query and hash, that the app's router should open for this click, or `null`
 * when the browser must handle it (modified or non-primary click, no link, a `download` link, a
 * `target` other than `_self`, another origin, or a hash-only `href`).
 */
export function inAppHref(event: InAppClick, origin?: string): string | null {
  if (event.defaultPrevented || event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const target = event.target as { closest?: (selector: string) => Element | null } | null;
  const anchor = typeof target?.closest === 'function' ? target.closest('a[href]') : null;
  if (!anchor || anchor.hasAttribute('download')) return null;
  const frame = anchor.getAttribute('target');
  if (frame && frame !== '_self') return null;
  const href = anchor.getAttribute('href') ?? '';
  if (href.startsWith('#')) return null;
  const pageOrigin = origin ?? window.location.origin;
  let url: URL;
  try {
    url = new URL(href, anchor.baseURI || `${pageOrigin}/`);
  } catch {
    return null;
  }
  // A `blob:` URL carries its creator's origin but is no path of the app.
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.origin !== pageOrigin) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}
