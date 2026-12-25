import type { ReactNode } from 'react';
import { ActionPlace } from './page-actions';

/**
 * The head of a page: its title as the page's `h1` (26 px on a line of 32, as the mock-ups measure
 * it) and, at the end of the same row, the place for the page's buttons (`PageAction`, then
 * `MainAction`), which goes under the title when the row is too narrow. On a phone the further
 * buttons have a row of their own under the title. `titleId` is the id of the `h1`, for a section
 * that is named by it.
 */
export function PageHeader({ title, titleId }: { title: ReactNode; titleId?: string }) {
  return (
    <div
      data-slot="page-header"
      // As high as a button from the start, so that the page does not move when one arrives.
      className="flex flex-wrap items-center justify-end gap-2 md:min-h-[2.25rem]"
    >
      <h1
        id={titleId}
        className="min-w-0 grow text-[1.625rem] leading-8 font-bold tracking-tight wrap-break-word"
      >
        {title}
      </h1>
      <ActionPlace place="page" className="flex flex-wrap items-center gap-2 max-md:w-full" />
      <ActionPlace place="main" />
    </div>
  );
}
