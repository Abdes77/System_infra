import { Fragment, type ReactNode } from 'react';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbSeparator,
} from '../components/ui/breadcrumb';
import { ActionPlace } from './page-actions';

/** One step of the way back; without `href` it is plain text. */
export interface TrailStep {
  label: string;
  href?: string;
}

export interface PageHeaderProps {
  title: ReactNode;
  /** The id of the `h1`, for a section that is named by it. */
  titleId?: string;
  /** The way back, above the title: what stands over this page, the nearest step last. */
  trail?: readonly TrailStep[] | undefined;
  /** The name of the trail for a screen reader (already translated). */
  trailLabel?: string;
  /** Beside the title: the status of what the page shows. */
  badge?: ReactNode;
}

/**
 * The head of a page: its title as the page's `h1` (26 px on a line of 32, as the mock-ups measure
 * it) and, at the end of the same row, the place for the page's buttons (`PageAction`, then
 * `MainAction`), which goes under the title when the row is too narrow. On a phone the further
 * buttons have a row of their own under the title. The trail is a row of its own above the title;
 * the badge follows the title and goes under a title that fills the row. All of them are children
 * of the one row, so that the buttons keep their place when a trail or a badge arrives.
 */
export function PageHeader({ title, titleId, trail, trailLabel = '', badge }: PageHeaderProps) {
  return (
    <div
      data-slot="page-header"
      // As high as a button from the start, so that the page does not move when one arrives.
      className="flex flex-wrap items-center justify-end gap-2 md:min-h-[2.25rem]"
    >
      {trail?.length ? (
        <Breadcrumb aria-label={trailLabel} className="min-w-0 basis-full">
          <BreadcrumbList>
            {trail.map(({ label, href }, i) => (
              <Fragment key={i}>
                <BreadcrumbItem className="min-w-0">
                  {href === undefined ? (
                    label
                  ) : (
                    <BreadcrumbLink
                      href={href}
                      // A finger needs 44 px.
                      className="flex min-h-6 items-center max-md:min-h-11"
                    >
                      {label}
                    </BreadcrumbLink>
                  )}
                </BreadcrumbItem>
                {/* Also after the last step: the title is what the trail leads to. */}
                <BreadcrumbSeparator className="rtl:rotate-180" />
              </Fragment>
            ))}
          </BreadcrumbList>
        </Breadcrumb>
      ) : null}
      <h1
        id={titleId}
        // With a badge only as wide as its words: the badge stands beside them.
        className={`min-w-0 ${badge ? 'max-w-full' : 'grow'} text-[1.625rem] leading-8 font-bold tracking-tight wrap-break-word`}
      >
        {title}
      </h1>
      {badge ? (
        <div data-slot="page-badge" className="relative me-auto flex max-w-full min-w-0">
          {badge}
        </div>
      ) : null}
      <ActionPlace place="page" className="flex flex-wrap items-center gap-2 max-md:w-full" />
      <ActionPlace place="main" />
    </div>
  );
}
