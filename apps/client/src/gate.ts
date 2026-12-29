// What the client draws of a page with an address of its own, from the server's answer alone
// (`me.shell`; autobuild/steps/TUI01A-DESIGN.md section 3). It computes no right: an entry of the
// answer is open, locked or not there, and every page and procedure checks again.
import { pageIdOf } from '@erp/runtime';
import { meQuery, queryClient } from './api';
import type { cachedMe } from './page-data';

type Me = ReturnType<typeof cachedMe>;

/** What a screen says about who may open it: its address and its own exports. */
export interface GateInput {
  /** The address of the screen, a parameter as `$name`. */
  path: string;
  /** The key of the entry whose right it follows; without it the entry with this address. */
  entry?: string | undefined;
  /** Every signed-in member may open it. */
  access?: 'member' | undefined;
}

/**
 * `open`, `locked` (the module page is drawn), `closed` (not found), or `unknown`: the answer is
 * not there, as in a `me` an older copy of the app kept on the device. `unknown` never means "no".
 */
export type Verdict = 'open' | 'closed' | 'unknown' | { locked: string };

export function gateOf(me: Me, { path, entry, access }: GateInput): Verdict {
  if (!me) return 'unknown';
  if (access === 'member') return 'open';
  const shell = me.shell;
  if (!shell) return 'unknown';
  const entries = [...shell.menu, ...shell.user, ...shell.settings];
  // A locked entry leads to `/module/<key>`, so a screen of a module sold apart names its entry.
  const found = entries.find((e) => (entry ? e.key === entry : e.to === path));
  if (!found) return 'closed';
  return found.locked ? { locked: found.key } : 'open';
}

/** The key of the locked module whose page of the company's app `href` opens, if any. */
export function lockedModuleOf(me: Me, href: string): string | undefined {
  const pageId = pageIdOf(new URL(href, 'http://client').pathname);
  if (pageId === null || pageId === undefined) return undefined;
  return me?.shell?.menu.find((e) => e.locked && e.pageId === pageId)?.key;
}

/** Reads `me` anew from the server; false when it could not be read. */
export async function askAnew(): Promise<boolean> {
  try {
    // Without a connection it fails at once instead of waiting for one, as the router's `read`.
    await queryClient.fetchQuery({ ...meQuery(), staleTime: 0, networkMode: 'always' });
    return true;
  } catch {
    return false;
  }
}
