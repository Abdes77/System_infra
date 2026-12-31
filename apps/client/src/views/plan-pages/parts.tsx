// What the customer's plan pages share (TUI08): the page head with the one main button, the row
// of links to the other pages the user may open, as the server answers them (`me.shell`), and the
// refusal. At phone width the controls of
// a page and the links of the row are at least 44 px high (the shared `Button` and `Input` are
// 36 px). A switch, checkbox or radio button keeps its shape and is not raised: the row around it has
// to be 44 px, as the `label` rows of the setting field are.
import { useTranslation } from '@erp/i18n';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { meQuery } from '../../api';
import type { cachedMe } from '../../page-data';
import { NotFound } from '../not-found';

/** The three pages, by the keys of their entries (packages/server/src/procedures). */
type PlanPageKey = 'billing' | 'usage' | 'modules';
type Shell = NonNullable<ReturnType<typeof cachedMe>>['shell'];

/** `/billing` opens for every member; its entry is the billing user's. */
const BILLING = { key: 'billing', labelKey: 'billing:links.billing', to: '/billing' };

/** The other plan pages this user may open: billing, then those whose entry the server answers. */
function othersThan(page: PlanPageKey, shell: Shell) {
  const open = (shell?.settings ?? []).filter(
    (entry) => ['usage', 'modules'].includes(entry.key) && !entry.locked,
  );
  return [BILLING, ...open].filter((entry) => entry.key !== page);
}

const TOUCH =
  'max-md:[&_button:not([role=switch]):not([role=checkbox]):not([role=radio])]:min-h-11 max-md:[&_a[data-slot=button]]:min-h-11 max-md:[&_input:not([type=checkbox]):not([type=radio])]:min-h-11 max-md:[&_select]:min-h-11';

export function PlanPage({
  page,
  intro,
  action,
  children,
}: {
  page: PlanPageKey;
  intro?: ReactNode;
  /** The one main button of the page. */
  action?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useTranslation('billing');
  const me = useQuery(meQuery()).data;
  // A locked workspace opens only the payment page, so it gets no links.
  const others = me && !me.locked ? othersThan(page, me.shell) : [];
  const titleId = `${page}-title`;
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
            {t(`links.${page}`)}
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
            <Link key={other.key} to={other.to as string} className="underline">
              {t(other.labelKey)}
            </Link>
          ))}
        </nav>
      ) : null}
      {children}
    </section>
  );
}

/** The page while its data is slow, as its route's pending view: its title and `key`, the words. */
export function planPagePending(page: PlanPageKey, namespace: string, key: string) {
  return function PlanPagePending() {
    const { t } = useTranslation(namespace);
    return (
      <PlanPage page={page}>
        <p role="status" className="m-0 text-sm text-muted-foreground">
          {t(key)}
        </p>
      </PlanPage>
    );
  };
}

/** A page the user may not open: the same as a page that does not exist. */
export function Refused() {
  return <NotFound />;
}
