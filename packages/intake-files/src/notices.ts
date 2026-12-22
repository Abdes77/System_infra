// The notices of one read, bounded however many things there are to notice.
import { cutText } from './cells.ts';
import type { ReadNotice, ReadNoticeCode } from './result.ts';

const MOST_OF_A_CODE = 100;
const MOST_DETAIL_CHARS = 200;

interface About {
  /** The table itself, since its name is final only when the bundle holds every table. */
  table?: { readonly name: string };
  count?: number;
  /** Never the value of a cell. */
  detail?: string;
}

export class Notices {
  readonly #kept: (About & { code: ReadNoticeCode })[] = [];
  readonly #seen = new Map<ReadNoticeCode, number>();

  add(code: ReadNoticeCode, about: About = {}): void {
    const seen = (this.#seen.get(code) ?? 0) + 1;
    this.#seen.set(code, seen);
    if (seen <= MOST_OF_A_CODE) this.#kept.push({ code, ...about });
  }

  /**
   * The first 100 of each code, in the order they were added, and for a code with more one last
   * notice with the number left out. Call it when the tables have their final names.
   */
  list(): ReadNotice[] {
    const notices = this.#kept.map(
      ({ code, table, count, detail }): ReadNotice => ({
        ...(table && { table: table.name }),
        code,
        ...(count !== undefined && { count }),
        ...(detail !== undefined && { detail: cutText(detail, MOST_DETAIL_CHARS) }),
      }),
    );
    for (const [code, seen] of this.#seen)
      if (seen > MOST_OF_A_CODE)
        notices.push({ code, detail: 'more', count: seen - MOST_OF_A_CODE });
    return notices;
  }
}
