// The list of the customers who may sign in to the portal (autobuild/SPEC.md QU23.26): 50 at a
// time, by e-mail address, searched and filtered by the server. A table from 640 px, cards below.
import { TABLE_HEAD_CLASS } from '@erp/blocks';
import { isPortalRole } from '@erp/config';
import { text, useTranslation } from '@erp/i18n';
import { ownCache } from '@erp/runtime';
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Input,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { SELECT_CLASS, usePhone } from '@erp/ui/page-parts';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { configQuery, queryClient } from '../../../api';
import { type PageState, PageStateView } from '../parts/PageFrame';
import {
  EVERYBODY,
  type PortalUserRow,
  type PortalUserStatus,
  peopleQuery,
  type Question,
} from './queries';
import { isCursorGone, refusalOf } from './texts';

const STATUSES: readonly PortalUserStatus[] = ['invited', 'active', 'disabled'];
const VARIANT = { invited: 'outline', active: 'secondary', disabled: 'destructive' } as const;
/** The pause of typing after which the search is asked. */
const PAUSE_MS = 300;
const SEARCH_MAX = 200;
const FOCUSED = 'outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50';

/** The list of one question; what the one before found stays in sight until its answer is there. */
function usePeople(question: Question) {
  const listing = useInfiniteQuery(
    {
      ...peopleQuery(question),
      placeholderData: keepPreviousData,
      refetchOnMount: false,
      retryOnMount: false,
    },
    queryClient,
  );
  /** The question whose next page could not be loaded. */
  const [moreFailed, setMoreFailed] = useState<Question | null>(null);

  async function more(): Promise<void> {
    setMoreFailed(null);
    const own = ownCache(queryClient);
    // Neither call rejects: the failure is in the result.
    let result = await listing.fetchNextPage();
    if (result.isFetchNextPageError && isCursorGone(result.error) && own.mine()) {
      // The person the list ended at was removed meanwhile: it is read anew and goes on from there.
      await listing.refetch();
      if (!own.mine()) return;
      result = await listing.fetchNextPage();
    }
    if (result.isFetchNextPageError) setMoreFailed(question);
  }

  return { listing, more, moreFailed: moreFailed === question };
}

export function People({
  actions,
  invite,
}: {
  /** What can be done with a person, at the end of their row. */
  actions?: (user: PortalUserRow) => ReactNode;
  /** The button beside the title that invites somebody. */
  invite?: ReactNode;
}) {
  const { t, i18n } = useTranslation('portalSettings');
  const ids = useId();
  const phone = usePhone();
  const [typed, setTyped] = useState('');
  const [question, setQuestion] = useState<Question>(EVERYBODY);
  const { listing, more, moreFailed } = usePeople(question);
  const config = useQuery(configQuery(), queryClient);
  const list = useRef<HTMLDivElement>(null);
  /** How many rows there were when more were asked for. */
  const [moreFrom, setMoreFrom] = useState<number | null>(null);

  const ask = (next: Partial<Question>) => {
    setMoreFrom(null);
    setQuestion((old) => ({ ...old, ...next }));
  };

  useEffect(() => {
    const search = typed.trim();
    if (search === question.search) return;
    const timer = setTimeout(() => {
      setMoreFrom(null);
      setQuestion((old) => ({ ...old, search }));
    }, PAUSE_MS);
    return () => clearTimeout(timer);
  }, [typed, question.search]);

  const people = listing.data?.pages.flatMap((page) => page.users) ?? [];
  const count = people.length;
  const waiting = listing.isPlaceholderData;

  // The last page takes the button "Load more" away: the focus goes on with the first new row.
  useEffect(() => {
    if (moreFrom === null || (count <= moreFrom && listing.hasNextPage)) return;
    setMoreFrom(null);
    if (document.activeElement && document.activeElement !== document.body) return;
    const rows = list.current?.querySelectorAll<HTMLElement>('[data-person]');
    rows?.[Math.min(moreFrom, rows.length - 1)]?.focus();
  }, [moreFrom, count, listing.hasNextPage]);

  const asked = question.search !== '' || question.status !== '';
  let state: PageState = { kind: 'ready' };
  if (listing.data === undefined) {
    state = listing.isError
      ? {
          kind: 'error',
          onRetry: () => void listing.refetch(),
          text: t(refusalOf('list', listing.error).general[0] ?? 'people.errors.general'),
        }
      : { kind: 'loading' };
  } else if (count === 0 && !waiting) {
    state = { kind: 'empty', text: t(asked ? 'people.nobodyFound' : 'people.empty') };
  }

  const roles = config.data?.config.roles.filter(isPortalRole);
  const rolesOf = ({ roleIds }: PortalUserRow): string => {
    if (roleIds.length === 0) return t('people.noRole');
    // Without the configuration nobody knows whether a role is gone.
    if (!roles) return t('people.roles', { count: roleIds.length });
    const names = roleIds.map((id) => {
      const role = roles.find((r) => r.id === id);
      return role ? text(role.name, i18n.language) : t('people.roleGone');
    });
    return [...new Set(names)].join(', ');
  };
  const recordOf = ({ record }: PortalUserRow): string =>
    record === null
      ? t('people.noRecord')
      : record.label === null
        ? t('people.recordHidden')
        : record.label || t('people.recordUnnamed');
  const signedIn = ({ lastSignInAt }: PortalUserRow): string =>
    lastSignInAt === null
      ? t('people.never')
      : new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(
          new Date(lastSignInAt),
        );
  const badge = ({ status }: PortalUserRow) => (
    <Badge variant={VARIANT[status]}>{t(`people.status.${status}`)}</Badge>
  );
  const name = (user: PortalUserRow) => (
    <>
      {/* The text has its own direction; the line begins where the page's lines do. */}
      <span className="block text-sm font-bold wrap-anywhere">
        <bdi>{user.name}</bdi>
      </span>
      <span className="block text-[13px] font-normal text-muted-foreground wrap-anywhere">
        <bdi dir="ltr">{user.email}</bdi>
      </span>
    </>
  );
  const row = (user: PortalUserRow) => ({ 'data-person': user.email, tabIndex: -1 });

  const cards = () => (
    <ul aria-labelledby={`${ids}-title`} className="flex flex-col gap-2.5">
      {people.map((user) => (
        <li
          key={user.id}
          {...row(user)}
          className={`flex flex-col gap-2 rounded-xl border bg-card px-4 py-3.5 text-card-foreground ${FOCUSED}`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">{name(user)}</div>
            {badge(user)}
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
            <dt className="text-muted-foreground">{t('people.columns.record')}</dt>
            <dd className="min-w-0 wrap-anywhere">{recordOf(user)}</dd>
            <dt className="text-muted-foreground">{t('people.columns.roles')}</dt>
            <dd className="min-w-0 wrap-anywhere">{rolesOf(user)}</dd>
            <dt className="text-muted-foreground">{t('people.columns.lastSignIn')}</dt>
            <dd>{signedIn(user)}</dd>
          </dl>
          {actions?.(user)}
        </li>
      ))}
    </ul>
  );

  const head = (column: string) => (
    <TableHead className={TABLE_HEAD_CLASS}>{t(`people.columns.${column}`)}</TableHead>
  );
  const table = () => (
    <div className="overflow-hidden rounded-xl border bg-card text-card-foreground">
      <Table aria-labelledby={`${ids}-title`}>
        <TableHeader>
          <TableRow>
            {head('person')}
            {head('record')}
            {head('roles')}
            {head('state')}
            {head('lastSignIn')}
            {actions ? head('actions') : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {people.map((user) => (
            <TableRow key={user.id} {...row(user)} className={FOCUSED}>
              <th scope="row" className="min-w-40 px-3 py-2 text-start align-middle">
                {name(user)}
              </th>
              <TableCell className="px-3 whitespace-normal wrap-anywhere">
                {recordOf(user)}
              </TableCell>
              <TableCell className="px-3 whitespace-normal wrap-anywhere">
                {rolesOf(user)}
              </TableCell>
              <TableCell className="px-3">{badge(user)}</TableCell>
              <TableCell className="px-3">{signedIn(user)}</TableCell>
              {actions ? <TableCell className="px-3">{actions(user)}</TableCell> : null}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );

  return (
    <section
      data-slot="portal-people"
      aria-labelledby={`${ids}-title`}
      className="flex min-w-0 flex-col gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2
            id={`${ids}-title`}
            // Takes the focus when the row it was in is gone (`besideRow`).
            tabIndex={-1}
            data-slot="portal-people-title"
            className={`rounded-sm text-base font-bold ${FOCUSED}`}
          >
            {t('people.title')}
          </h2>
          <p className="text-[13px] text-muted-foreground">{t('people.help')}</p>
        </div>
        {invite}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_12rem]">
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor={`${ids}-search`}>{t('people.search')}</Label>
          <Input
            id={`${ids}-search`}
            type="search"
            name="search"
            autoComplete="off"
            maxLength={SEARCH_MAX}
            value={typed}
            className="max-md:h-11"
            onChange={(event) => setTyped(event.target.value)}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor={`${ids}-status`}>{t('people.state')}</Label>
          <select
            id={`${ids}-status`}
            name="status"
            value={question.status}
            className={`${SELECT_CLASS} max-md:h-11`}
            onChange={(event) => ask({ status: event.target.value as Question['status'] })}
          >
            <option value="">{t('people.anyState')}</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {t(`people.status.${status}`)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p role="status" className="min-h-5 text-[13px] text-muted-foreground">
        {listing.data === undefined || state.kind === 'empty'
          ? ''
          : waiting
            ? t('people.searching')
            : t(listing.hasNextPage ? 'people.countMore' : 'people.count', { count })}
      </p>
      <PageStateView state={state}>
        <div ref={list} aria-busy={waiting} className="flex flex-col gap-4">
          {phone ? cards() : table()}
          {moreFailed ? (
            <Alert variant="destructive">
              <AlertDescription>{t('people.errors.more')}</AlertDescription>
            </Alert>
          ) : null}
          {listing.hasNextPage ? (
            <Button
              type="button"
              variant="outline"
              aria-disabled={listing.isFetching || undefined}
              className="self-start aria-disabled:opacity-50 max-md:h-11"
              onClick={() => {
                if (listing.isFetching) return;
                setMoreFrom(count);
                void more();
              }}
            >
              {t('people.more')}
            </Button>
          ) : null}
        </div>
      </PageStateView>
    </section>
  );
}
