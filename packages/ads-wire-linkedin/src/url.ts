/**
 * Whether the engine reads `text` as an address. Not `URL.canParse`: once its call is optimised,
 * Node 22 answers false there for a host with a letter such as the one in `müller.de`.
 */
export function isUrl(text: string): boolean {
  try {
    return new URL(text) !== null;
  } catch {
    return false;
  }
}
