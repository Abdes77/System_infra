// `/settings/portal/links` (autobuild/SPEC.md QU23.31): the public links, each an address that shows
// one record to anybody who has it. A member sees and revokes their own, a holder of
// `manageMembers` everybody's; the server decides which. Who may open the page stands in
// `portal/access.ts`. A new link is made in `portal-links/LinkDrawer.tsx`.
import { TABLE_HEAD_CLASS } from '@erp/blocks';
import { text, useTranslation } from '@erp/i18n';
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Checkbox,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { usePhone } from '@erp/ui/page-parts';
import {
  keepPreviousData,
  type QueryClient,
  useInfiniteQuery,
  useQuery,
} from '@tanstack/react-query';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { configQuery, errorCode, meQuery, queryClient } from '../../api';
import type { PageMe } from '../../page-chunk';
import { loadFresh } from '../../page-data';
import { NotFound } from '../not-found';
import { PageFrame, type PageState, PageStateView } from './parts/PageFrame';
import { linkOpen, linksPage, pageAllowed, portalPage } from './portal/access';
import { PageLink } from './portal/PageLink';
import { type Said, SaidLine } from './portal/PersonActions';
import { tellApart } from './portal-links/apart';
import { LinkDrawer } from './portal-links/LinkDrawer';
import { LINKS_KEY, linksQuery, makersQuery, type PortalLinkRow } from './portal-links/queries';
import { RevokeLink } from './portal-links/RevokeLink';

/** The route's data loader: the first page of the links that have not ended. */
export async function loadData(me: PageMe, client: QueryClient): Promise<void> {
  if (!pageAllowed(linksPage, me)) return;
  // What an earlier visit found is dropped: one page is asked for, and nothing old is drawn.
  client.removeQueries({ queryKey: LINKS_KEY, type: 'inactive' });
  const links = linksQuery(false);
  await loadFresh(links.queryKey, () => client.prefetchInfiniteQuery(links));
}

export function PortalLinksPage() {
  const me = useQuery(meQuery(), queryClient).data;
  if (!me) return null;
  return pageAllowed(linksPage, me) ? <Links me={me} /> : <NotFound />;
}

const VARIANT = {
  active: 'secondary',
  suspended: 'destructive',
  expired: 'outline',
  revoked: 'outline',
} as const;
const FOCUSED = 'outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50';

function Links({ me }: { me: PageMe }) {
  const { t, i18n } = useTranslation('portalSettings');
  const lang = i18n.language;
  const ids = useId();
  const phone = usePhone();
  /** Whether the links are everybody's: then each says who made it. */
  const everybody = me.grants.manageMembers === true;
  const [ended, setEnded] = useState(false);
  const [making, setMaking] = useState(false);
  const [said, setSaid] = useState<Said | null>(null);
  const [moreFailed, setMoreFailed] = useState(false);
  /** How many rows there were when more were asked for. */
  const [moreFrom, setMoreFrom] = useState<number | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const config = useQuery(configQuery(), queryClient).data?.config;
  const listing = useInfiniteQuery(
    {
      ...linksQuery(ended),
      placeholderData: keepPreviousData,
      refetchOnMount: false,
      retryOnMount: false,
    },
    queryClient,
  );
  const links = listing.data?.pages.flatMap((page) => page.links) ?? [];
  const count = links.length;
  const waiting = listing.isPlaceholderData;
  const makerIds = [...new Set(links.map((link) => link.createdBy))].sort();
  const makers = useQuery(
    { ...makersQuery(makerIds), enabled: everybody && makerIds.length > 0 },
    queryClient,
  );

  // The last page takes the button "Load more" away: the focus goes on with the first new row.
  useEffect(() => {
    if (moreFrom === null || (count <= moreFrom && listing.hasNextPage)) return;
    setMoreFrom(null);
    if (document.activeElement && document.activeElement !== document.body) return;
    const rows = list.current?.querySelectorAll<HTMLElement>('[data-link]');
    rows?.[Math.min(moreFrom, rows.length - 1)]?.focus();
  }, [moreFrom, count, listing.hasNextPage]);

  async function more() {
    setMoreFailed(false);
    setMoreFrom(count);
    // Never rejects: the failure is in the result.
    setMoreFailed((await listing.fetchNextPage()).isFetchNextPageError);
  }

  const notThere = listing.data === undefined && errorCode(listing.error) === 'NOT_FOUND';
  let state: PageState = { kind: 'ready' };
  if (notThere) state = { kind: 'empty', text: t('links.notThere') };
  else if (listing.data === undefined) {
    state = listing.isError
      ? { kind: 'error', onRetry: () => void listing.refetch(), text: t('links.loadFailed') }
      : { kind: 'loading' };
  } else if (count === 0 && !waiting) {
    state = { kind: 'empty', text: t(ended ? 'links.empty' : 'links.noneOpen') };
  }

  const recordOf = ({ label }: PortalLinkRow): string =>
    label === null ? t('people.recordHidden') : label || t('people.recordUnnamed');
  const typeOf = ({ typeId }: PortalLinkRow): string | null => {
    const type = config?.recordTypes.find((candidate) => candidate.id === typeId);
    return type ? text(type.name, lang) : null;
  };
  const roleOf = ({ roleName }: PortalLinkRow): string =>
    roleName ? text(roleName, lang) : t('people.roleGone');
  const pageOf = ({ pageTitle }: PortalLinkRow): string =>
    pageTitle ? text(pageTitle, lang) : t('links.pageGone');
  const makerOf = ({ createdBy }: PortalLinkRow): string => {
    const name = makers.data?.[createdBy];
    if (name !== undefined) return name || t('links.makerUnnamed');
    if (makers.isError) return t('links.makerUnread');
    // While names are read, one that is missing says nothing yet.
    return makers.data && !makers.isPlaceholderData ? t('links.formerMember') : '…';
  };
  const when = (iso: string): string =>
    new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }).format(
      new Date(iso),
    );

  const record = (link: PortalLinkRow) => {
    const type = typeOf(link);
    return (
      <>
        {/* The text has its own direction; the line begins where the page's lines do. */}
        <span className="block text-sm font-bold wrap-anywhere">
          <bdi>{recordOf(link)}</bdi>
        </span>
        {type ? (
          <span className="block text-[13px] font-normal text-muted-foreground">{type}</span>
        ) : null}
        {link.note ? (
          <span data-slot="link-note" className="block text-[13px] font-normal wrap-anywhere">
            <bdi>{link.note}</bdi>
          </span>
        ) : null}
      </>
    );
  };
  const standing = ({ state: now, suspendedBy, revokedAt }: PortalLinkRow) => (
    <div className="flex flex-col items-start gap-1" data-slot="link-state">
      <Badge variant={VARIANT[now]}>{t(`links.state.${now}`)}</Badge>
      {suspendedBy ? (
        <p className="text-[13px] whitespace-normal text-muted-foreground">
          {t(`links.suspended.${suspendedBy}`)}
        </p>
      ) : null}
      {revokedAt ? (
        <p className="text-[13px] whitespace-normal text-muted-foreground">
          {t('links.revokedAt', { date: when(revokedAt) })}
        </p>
      ) : null}
    </div>
  );
  const apart = tellApart(
    links.filter((link) => link.state !== 'revoked'),
    recordOf,
    ({ note, expiresAt }) =>
      [note, t('links.revoke.ends', { date: when(expiresAt) })].filter(Boolean).join(', '),
  );
  const whichOf = ({ id }: PortalLinkRow): string | undefined => {
    const found = apart.get(id);
    if (!found) return undefined;
    const { words, number } = found;
    return number === null ? words : t('links.revoke.nth', { which: words, number });
  };
  const revoke = (link: PortalLinkRow) =>
    link.state === 'revoked' ? null : (
      <RevokeLink
        link={link}
        name={recordOf(link)}
        which={whichOf(link)}
        onSaid={(words, failed, focus) =>
          setSaid((old) => ({ text: words, failed, focus, number: (old?.number ?? 0) + 1 }))
        }
      />
    );

  const line = (column: string, value: ReactNode) => (
    <>
      <dt className="text-muted-foreground">{t(`links.columns.${column}`)}</dt>
      <dd className="min-w-0 wrap-anywhere">{value}</dd>
    </>
  );
  const cards = () => (
    <ul aria-label={t('links.title')} className="flex flex-col gap-2.5">
      {links.map((link) => (
        <li
          key={link.id}
          data-link={link.id}
          tabIndex={-1}
          className={`flex flex-col gap-2 rounded-xl border bg-card px-4 py-3.5 text-card-foreground ${FOCUSED}`}
        >
          <div className="min-w-0">{record(link)}</div>
          {standing(link)}
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
            {line('role', roleOf(link))}
            {line('page', pageOf(link))}
            {everybody ? line('maker', makerOf(link)) : null}
            {line('end', when(link.expiresAt))}
          </dl>
          {revoke(link)}
        </li>
      ))}
    </ul>
  );

  const head = (column: string) => (
    <TableHead className={TABLE_HEAD_CLASS}>{t(`links.columns.${column}`)}</TableHead>
  );
  // Not `wrap-anywhere`: the narrow columns would break in the middle of a word.
  const cell = 'px-3 whitespace-normal wrap-break-word';
  const table = () => (
    <div className="overflow-hidden rounded-xl border bg-card text-card-foreground">
      <Table aria-label={t('links.title')}>
        <TableHeader>
          <TableRow>
            {head('record')}
            {head('role')}
            {head('page')}
            {everybody ? head('maker') : null}
            {head('end')}
            {head('state')}
            {head('actions')}
          </TableRow>
        </TableHeader>
        <TableBody>
          {links.map((link) => (
            <TableRow key={link.id} data-link={link.id} tabIndex={-1} className={FOCUSED}>
              <th scope="row" className="min-w-40 px-3 py-2 text-start align-middle">
                {record(link)}
              </th>
              <TableCell className={cell}>{roleOf(link)}</TableCell>
              <TableCell className={cell}>{pageOf(link)}</TableCell>
              {everybody ? <TableCell className={cell}>{makerOf(link)}</TableCell> : null}
              <TableCell className={cell}>{when(link.expiresAt)}</TableCell>
              <TableCell className="min-w-44 px-3">{standing(link)}</TableCell>
              <TableCell className="px-3">{revoke(link)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );

  return (
    <PageFrame
      title={t('links.title')}
      help={t(everybody ? 'links.helpAll' : 'links.helpOwn')}
      action={
        notThere ? null : (
          <Button
            type="button"
            className="max-md:h-11"
            onClick={() => {
              setSaid(null);
              setMaking(true);
            }}
          >
            {t('links.new')}
          </Button>
        )
      }
    >
      <div data-slot="portal-links-page" className="flex flex-col gap-4">
        {linkOpen(portalPage, me) ? <PageLink page={portalPage} /> : null}
        {notThere ? null : (
          <div className="flex min-h-6 items-center gap-2 max-md:min-h-11">
            <Checkbox
              id={`${ids}-ended`}
              checked={ended}
              onCheckedChange={(on) => {
                setMoreFrom(null);
                setMoreFailed(false);
                setEnded(on === true);
              }}
            />
            <Label htmlFor={`${ids}-ended`}>{t('links.showEnded')}</Label>
          </div>
        )}
        <SaidLine said={said} />
        <p role="status" className="min-h-5 text-[13px] text-muted-foreground">
          {count === 0
            ? ''
            : waiting
              ? t('links.reading')
              : t(listing.hasNextPage ? 'links.countMore' : 'links.count', { count })}
        </p>
        {/* A list on the screen that could not be read again may be out of date. */}
        {listing.isRefetchError ? (
          <Alert variant="destructive">
            <AlertDescription>{t('links.stale')}</AlertDescription>
          </Alert>
        ) : null}
        <PageStateView state={state}>
          <div ref={list} aria-busy={waiting} className="flex flex-col gap-4">
            {phone ? cards() : table()}
            {moreFailed ? (
              <Alert variant="destructive">
                <AlertDescription>{t('links.moreFailed')}</AlertDescription>
              </Alert>
            ) : null}
            {listing.hasNextPage ? (
              <Button
                type="button"
                variant="outline"
                aria-disabled={listing.isFetching || undefined}
                className="self-start aria-disabled:opacity-50 max-md:h-11"
                onClick={() => {
                  if (!listing.isFetching) void more();
                }}
              >
                {t('people.more')}
              </Button>
            ) : null}
          </div>
        </PageStateView>
        {making ? <LinkDrawer me={me} onClose={() => setMaking(false)} /> : null}
      </div>
    </PageFrame>
  );
}
