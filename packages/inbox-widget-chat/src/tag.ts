// What the script's own tag says. The address of the API is the origin the script came from and is
// never read from an attribute, so a page cannot lead the chat to another server by a typing error.

/** Longest title, in UTF-16 units like the page that makes the snippet counts it. */
const TITLE_MAX = 60;

export interface Tag {
  baseUrl: string;
  /** As written; the client judges it. */
  key: string;
  /** Undefined where the tag gives none that can be used. */
  title: string | undefined;
  /** `#rrggbb`, or undefined. */
  color: string | undefined;
}

/** Throws where the script has no address of its own. */
export function readTag(script: HTMLScriptElement): Tag {
  const attribute = (name: string) => script.getAttribute(name) ?? '';
  const title = attribute('data-title').trim();
  const color = attribute('data-color');
  return {
    baseUrl: new URL(script.src).origin,
    key: attribute('data-key'),
    title: title && title.length <= TITLE_MAX ? title : undefined,
    color: /^#[0-9a-f]{6}$/i.test(color) ? color : undefined,
  };
}
