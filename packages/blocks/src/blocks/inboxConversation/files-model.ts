// What the files of a message show (TUI17, QU17.13), without React: which are pictures, what a file
// that cannot be had says, the sentence of a refused link, the size in words, and the way a link
// is opened.
import { codeOf, refusalKey } from '../../inbox/refusals.ts';
import type { InboxFile, InboxRefusal } from '../../inbox.ts';

/** Shown in the page; every other file, SVG and PDF too, is shown by its name. */
const PICTURES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];

export const isPicture = (contentType: string): boolean =>
  PICTURES.includes(contentType.toLowerCase());

const HELD: Partial<Record<InboxFile['status'], string>> = {
  infected: 'files.blocked',
  failed: 'files.failed',
};

/**
 * The key of the sentence of a file that cannot be had; null for a clean one. A state this version
 * does not know counts as not checked yet: nothing is offered for it.
 */
export function heldKey(status: InboxFile['status']): string | null {
  return status === 'clean' ? null : (HELD[status] ?? 'files.checking');
}

const REFUSALS: Readonly<Record<string, string>> = {
  file_not_ready: 'files.notReady',
  file_blocked: 'files.blocked',
  files_not_configured: 'files.notConfigured',
  NOT_FOUND: 'files.gone',
};

/** The key of the sentence of a link, or a list of files, that was refused. */
export function fileRefusalKey(error: InboxRefusal): string {
  const own = REFUSALS[codeOf(error)];
  if (own) return own;
  // "Sign in again" and the like say more than "could not be opened".
  const general = refusalKey(error, { write: false });
  return general === 'error.general' ? 'files.linkFailed' : general;
}

/** After these no press can give the file, so no button is offered. */
export const isFinal = (key: string): boolean => key === 'files.blocked' || key === 'files.gone';

/** A link works for 60 s; one that old, less a margin, ran out rather than being refused. */
const RUN_OUT_MS = 50_000;
export const hasRunOut = (askedAt: number, now: number): boolean => now - askedAt >= RUN_OUT_MS;

const UNITS = ['byte', 'kilobyte', 'megabyte', 'gigabyte'] as const;

/** A size in bytes as it is read: "512 bytes", "12 kB", "1.2 MB". */
export function fileSize(bytes: number, lang: string): string {
  let value = Math.max(0, bytes);
  let unit = 0;
  // From 999.5 on it would round to "1,000" of the smaller unit.
  while (value >= 999.5 && unit < UNITS.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return new Intl.NumberFormat(lang, {
    style: 'unit',
    unit: UNITS[unit],
    unitDisplay: unit === 0 ? 'long' : 'short',
    maximumFractionDigits: unit < 2 || value >= 10 ? 0 : 1,
  }).format(value);
}

/**
 * Sends the tab that was opened in a press to the link, by a link in it: the other site gets no
 * hold of this tab and is told no address of ours.
 */
export function followIn(tab: Window, url: string): void {
  // The member closed it meanwhile.
  if (tab.closed) return;
  const link = tab.document.createElement('a');
  link.href = url;
  link.rel = 'noopener noreferrer';
  tab.document.body.append(link);
  link.click();
}
