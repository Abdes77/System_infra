// robots.txt, as far as a small, polite crawler needs it (RFC 9309): the group for our user agent
// or else the group for `*`, `Allow` and `Disallow` with `*` and `$`, the longest matching rule
// wins and `Allow` wins a tie. The parsing is the npm package `robots-parser` (MIT); this file
// hides its origin check (both addresses sit on one fixed origin) and fixes our agent.
import robotsParser from 'robots-parser';

/** The token robots.txt files address us by. */
export const ROBOTS_AGENT = 'VanyreBot';

export interface RobotsRules {
  /** False when the site could not tell us its rules and has to be treated as closed. */
  readonly available: boolean;
  /** Whether a path (with its query, starting with `/`) may be fetched. */
  allows(pathWithQuery: string): boolean;
}

/** RFC 9309 asks for at least 500 KiB to be parsed; the rest is not read. */
const MAX_ROBOTS_CHARS = 512 * 1024;
/** The one origin both addresses given to the parser sit on; it never leaves this file. */
const ORIGIN = 'https://robots.invalid';

export const ALLOW_ALL: RobotsRules = { available: true, allows: () => true };
export const DISALLOW_ALL: RobotsRules = { available: false, allows: () => false };

/** The rules a robots.txt text states for `VanyreBot`, else for `*`. */
export function robotsRules(text: string): RobotsRules {
  const parser = robotsParser(`${ORIGIN}/robots.txt`, text.slice(0, MAX_ROBOTS_CHARS));
  return {
    available: true,
    allows(pathWithQuery) {
      const path = pathWithQuery.startsWith('/') ? pathWithQuery : `/${pathWithQuery}`;
      // `undefined` would mean a foreign origin, which the fixed origin rules out.
      return parser.isAllowed(`${ORIGIN}${path}`, ROBOTS_AGENT) !== false;
    },
  };
}

/**
 * What a robots.txt answer means (RFC 9309): 2xx is read, 4xx means the site states no rules
 * (everything is allowed), anything else (5xx, a redirect loop, no answer) is treated as closed.
 */
export function robotsForStatus(status: number, text: string): RobotsRules {
  if (status >= 200 && status < 300) return robotsRules(text);
  if (status >= 400 && status < 500) return ALLOW_ALL;
  return DISALLOW_ALL;
}
