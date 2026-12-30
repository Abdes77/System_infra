// Which way the page reads: a `dir` of the page's root or of an ancestor of the script's tag, else
// the language, else left to right.

export type Direction = 'ltr' | 'rtl';

/** Languages written from right to left, and scripts that say so whatever the language. */
const RTL = /^(ar|dv|fa|he|ps|sd|ug|ur|yi|arab|hebr|thaa)$/;

/** `from` is the script's tag; `root` counts where the tag is no longer in the page. */
export function directionOf(from: Element, root: Element): Direction {
  const start = from.parentElement ?? root;
  const dir = start.closest('[dir=ltr],[dir=rtl]')?.getAttribute('dir');
  if (dir) return dir.toLowerCase() as Direction;
  const tag = start.closest('[lang]')?.getAttribute('lang') ?? '';
  const parts = tag.toLowerCase().split('-');
  // A script (four letters) says it; without one the language does.
  return RTL.test(parts.find((part) => part.length === 4) ?? (parts[0] as string)) ? 'rtl' : 'ltr';
}
