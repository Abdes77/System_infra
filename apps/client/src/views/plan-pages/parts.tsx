// What the customer's plan pages share (TUI08): the page head with the one main button, the row
// of links to the other pages the user may open, and the refusal. At phone width the controls of
// a page and the links of the row are at least 44 px high (the shared `Button` and `Input` are
// 36 px). A switch, checkbox or radio button keeps its shape and is not raised: the row around it has
// to be 44 px, as the `label` rows of the setting field are.
import { useTranslation } from '@erp/i18n';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { meQuery } from '../../api';
import { NotFound } from '../not-found';
import { PLAN_ENTRIES, type PlanEntry } from './entries';

type Me = { features: string[]; grants: Record<string, boolean | undefined>; locked?: boolean };

/** Entries whose page is not built yet, so nothing links to it (module settings: TUI08S15). */
const NOT_BUILT: ReadonlySet<PlanEntry['key']> = new Set<PlanEntry['key']>(['modules']);

/** Whether this user may open `entry`: billing for everyone, the others by feature and grant. */
export function mayOpenEntry(entry: PlanEntry, me: Me): boolean {
  if (entry.key === 'billing') return true;
  return me.features.includes(entry.feature) && me.grants[entry.right] === true;
}

const TOUCH =
  'max-md:[&_button:not([role=switch]):not([role=checkbox]):not([role=radio])]:min-h-11 max-md:[&_a[data-slot=button]]:min-h-11 max-md:[&_input:not([type=checkbox]):not([type=radio])]:min-h-11 max-md:[&_select]:min-h-11';

export function PlanPage({
  entry,
  intro,
  action,
  children,
}: {
  entry: PlanEntry;
  intro?: ReactNode;
  /** The one main button of the page. */
  action?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useTranslation('billing');
  const me = useQuery(meQuery()).data;
  // A locked workspace opens only the payment page, so it gets no links.
  const others =
    me && !me.locked
      ? PLAN_ENTRIES.filter(
          (e) => e.key !== entry.key && !NOT_BUILT.has(e.key) && mayOpenEntry(e, me),
        ).sort((a, b) => a.order - b.order)
      : [];
  const titleId = `${entry.key}-title`;
  return (
    <section
      data-slot="plan-page"
      className={`flex max-w-4xl flex-col gap-6 ${TOUCH}`}
      aria-labelledby={titleId}
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-0.5">
          {/* Focusable by script only: where the focus goes when a control of the page leaves. */}
          <h1 id={titleId} tabIndex={-1} className="m-0 text-2xl font-bold">
            {t(entry.labelKey)}
          </h1>
          {intro ? <p className="m-0 text-sm text-muted-foreground">{intro}</p> : null}
        </div>
        {action}
      </div>
      {others.length > 0 ? (
        <nav
          aria-label={t('links.label')}
          className="flex flex-wrap gap-x-4 gap-y-1 text-sm max-md:[&_a]:inline-flex max-md:[&_a]:min-h-11 max-md:[&_a]:items-center"
        >
          {others.map((other) => (
            <Link key={other.key} to={other.route as string} className="underline">
              {t(other.labelKey)}
            </Link>
          ))}
        </nav>
      ) : null}
      {children}
    </section>
  );
}

/** A page the user may not open: the same as a page that does not exist. */
export function Refused() {
  return <NotFound />;
}
