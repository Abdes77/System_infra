/**
 * What the engine reads `text` as, or null when it is no address. Used in place of `URL.canParse`:
 * once its call is optimised, Node 22 answers false there for a host with a letter such as the one
 * in `müller.de`, which it took some thousand calls before. `pnpm check` (`url-can-parse`) refuses it.
 */
export function parseUrl(text: string): URL | null {
  try {
    return new URL(text);
  } catch {
    return null;
  }
}
