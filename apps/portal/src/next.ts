// The address a sign-in leads on to (`/signin?next=…`, QU23.9). It comes out of an address anybody
// can write, so only the portal's own pages count, by a list of what is allowed: the rule holds when
// the address is made and again when it is followed.

const NEXT_MAX_LENGTH = 512;

/**
 * `/`, `/profile` or `/p/<uuid>`, each with an optional query of printable ASCII without a space, a
 * backslash or a fragment.
 */
const PAGES =
  /^\/(?:profile|p\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})?(?:\?[\x21\x22\x24-\x5b\x5d-\x7e]*)?$/;

/** `value` when it is the address of a page of this portal a sign-in may lead to, else undefined. */
export function safeNext(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > NEXT_MAX_LENGTH || !PAGES.test(value))
    return undefined;
  // What the browser makes of it must be the same address, on this very origin.
  const { origin } = window.location;
  return new URL(value, origin).href === origin + value ? value : undefined;
}
