// What a file shows wherever a block draws one (a message of the inbox, a field of a record),
// without React: what a file that cannot be had says, the size in words, and the way a link is
// opened. The keys of the sentences are the same in `inbox:` and in `records:`.
import type { RecordFile } from './hooks.ts';

/** Shown in the page; every other file, SVG and PDF too, is shown by its name. */
const PICTURES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];

export const isPicture = (contentType: string): boolean =>
  PICTURES.includes(contentType.toLowerCase());

const HELD: Partial<Record<RecordFile['status'], string>> = {
  infected: 'files.blocked',
  failed: 'files.failed',
};

/**
 * The key of the sentence of a file that cannot be had; null for a clean one. A state this version
 * does not know counts as not checked yet: nothing is offered for it.
 */
export function heldKey(status: RecordFile['status']): string | null {
  return status === 'clean' ? null : (HELD[status] ?? 'files.checking');
}

/** The refusals of a link, by the reason of a `CONFLICT` or the error's code. */
export const LINK_REFUSALS: Readonly<Record<string, string>> = {
  file_not_ready: 'files.notReady',
  file_blocked: 'files.blocked',
  files_not_configured: 'files.notConfigured',
  NOT_FOUND: 'files.gone',
};

const FINAL = ['files.blocked', 'files.gone', 'files.refused', 'files.uncheckable'];
/** After these no press can give the file, so no button is offered. */
export const isFinal = (key: string): boolean => FINAL.includes(key);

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
 * An empty tab for a link that is still to be asked for; null when the browser blocks it. Call it in
 * the press itself. A tab that a script opens begins with a copy of this tab's session storage, and
 * would keep it when this one is closed: the copy goes at once, this tab keeps its own.
 */
export function openTab(): Window | null {
  const tab = window.open('', '_blank');
  if (!tab) return null;
  tab.opener = null;
  try {
    tab.sessionStorage.clear();
  } catch {
    // The browser refuses the storage, so there is no copy.
  }
  return tab;
}

/**
 * Sends the tab that was opened in a press to the link, by a link in it: the other site gets no
 * hold of this tab and is told no address of ours.
 */
export function followIn(tab: Window, url: string): void {
  // The person closed it meanwhile.
  if (tab.closed) return;
  const link = tab.document.createElement('a');
  link.href = url;
  link.rel = 'noopener noreferrer';
  tab.document.body.append(link);
  link.click();
}
