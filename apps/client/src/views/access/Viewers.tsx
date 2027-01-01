// "Who can see this record?" (QU02.8; autobuild/steps/TUI02S12a.md): the members, 20 at a time,
// each with the server's answer and the roles that give the record, and above them each such role's
// reading rule in words, once. The list says nothing about people it does not hold.
import type { ResolvedConfig } from '@erp/config';
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useIsMobile,
} from '@erp/ui';
import { issuesOf } from '@erp/ui/problem';
import {
  infiniteQueryOptions,
  useInfiniteQuery,
  useQueries,
  useQuery,
} from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { type MouseEvent, useEffect, useRef, useState } from 'react';
import { api, errorCode, queryClient } from '../../api';
import { NotFound } from '../not-found';
import { PageStateView } from '../settings/parts/PageFrame';
import { RuleWords } from './RoleCard';
import { explainQuery, hrefOf, labelsQuery, roleNameOf, useConditionNames } from './words';

type Viewer = Awaited<ReturnType<typeof api.access.viewers>>['members'][number];

export const viewersQuery = (typeId: string, recordId: string) =>
  infiniteQueryOptions({
    queryKey: ['access', 'viewers', typeId, recordId] as const,
    queryFn: ({ pageParam }) =>
      api.access.viewers(
        pageParam ? { typeId, recordId, cursor: pageParam } : { typeId, recordId },
      ),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: 30_000,
  });

/** The refusal of a page asked with a cursor the server no longer reads. */
const isCursorRefusal = (error: unknown) =>
  issuesOf(error).some((i) => i.path === 'cursor' && i.code === 'invalid_cursor');

/**
 * The person last opened from a list, by that list's address: coming back goes to them. Kept beside
 * the list in the app's client, so that signing out forgets both.
 */
const openedKey = (address: string) => ['access', 'opened', address] as const;

export function Viewers({
  typeId,
  recordId,
  config,
  features,
  selfId,
}: {
  typeId: string;
  recordId: string;
  config: ResolvedConfig;
  features: readonly string[];
  /** The reader's own user id. */
  selfId: string;
}) {
  const { t, i18n } = useTranslation(['access', 'builder', 'common']);
  const router = useRouter();
  const phone = useIsMobile();
  const options = viewersQuery(typeId, recordId);
  const list = useInfiniteQuery(
    {
      ...options,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      retry: false,
      retryOnMount: false,
    },
    queryClient,
  );
  const label = useQuery(labelsQuery(typeId, [recordId]), queryClient);
  /** Whether the list was already read again because of a cursor, with no page more since. */
  const restarted = useRef(false);
  const [added, setAdded] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const restarting = isCursorRefusal(list.error) && !restarted.current;
  const failed = list.isError && !restarting;

  // Once for each new error, however often the list draws.
  useEffect(() => {
    if (!isCursorRefusal(list.error) || restarted.current) return;
    restarted.current = true;
    setAdded(null);
    void queryClient.resetQueries({ queryKey: options.queryKey, exact: true });
  }, [list.errorUpdatedAt]);

  // Somebody who moved between two readings is shown once.
  const members = [
    ...new Map(list.data?.pages.flatMap((p) => p.members).map((m) => [m.userId, m])).values(),
  ];

  // The reading rule of each role that gives the record, asked of the first member who has it.
  const firstWith = new Map<string, string>();
  for (const member of members) {
    if (member.visible !== true) continue;
    for (const roleId of member.roleIds) {
      if (!firstWith.has(roleId)) firstWith.set(roleId, member.userId);
    }
  }
  const askedMembers = [...new Set(firstWith.values())];
  const answers = useQueries(
    { queries: askedMembers.map((userId) => explainQuery(userId, typeId, recordId)) },
    queryClient,
  );
  const rules = [...firstWith].map(([roleId, userId]) => {
    const answer = answers[askedMembers.indexOf(userId)];
    const role = answer?.data?.roles.find((r) => r.roleId === roleId);
    return {
      roleId,
      read: role?.actions.find((a) => a.action === 'read'),
      pending: answer?.isPending === true,
    };
  });
  const type = config.recordTypes.find((x) => x.id === typeId);
  const names = useConditionNames(
    type,
    rules.flatMap((r) => r.read ?? []),
    features,
  );

  // Back from a person: to the same place in the list.
  const at = hrefOf({ member: '', type: typeId, record: recordId });
  useEffect(() => {
    const userId = queryClient.getQueryData<string>(openedKey(at));
    if (userId === undefined) return;
    const link = [...(box.current?.querySelectorAll<HTMLElement>('[data-viewer] a') ?? [])].find(
      (a) => a.closest('[data-viewer]')?.getAttribute('data-viewer') === userId,
    );
    if (!link) return;
    queryClient.removeQueries({ queryKey: openedKey(at), exact: true });
    // After the router has put the page at the top.
    requestAnimationFrame(() => {
      link.focus({ preventScroll: true });
      link.scrollIntoView?.({ block: 'center' });
    });
  }, [at, members.length]);

  const code = errorCode(list.error);
  if (code === 'FORBIDDEN') return <NotFound />;
  if (code === 'NOT_FOUND') {
    return <p className="text-sm text-muted-foreground">{t('access:explain.notHere')}</p>;
  }

  const more = async () => {
    if (list.isFetchingNextPage) return;
    setAdded(null);
    const before = members.length;
    const result = await list.fetchNextPage();
    if (result.isError || !result.data) return;
    restarted.current = false;
    setAdded(
      new Set(result.data.pages.flatMap((p) => p.members.map((m) => m.userId))).size - before,
    );
    // The last page takes the button with it: the focus goes on at the list.
    if (!result.hasNextPage) {
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) box.current?.focus();
      });
    }
  };

  const retry = () => {
    const refused = isCursorRefusal(list.error);
    restarted.current = false;
    if (refused) void queryClient.resetQueries({ queryKey: options.queryKey, exact: true });
    else if (list.isFetchNextPageError) void more();
    else void list.refetch();
  };
  const errorState = {
    kind: 'error' as const,
    text: t('access:viewers.loadFailed'),
    onRetry: retry,
  };

  if (!list.data) {
    return <PageStateView state={failed ? errorState : { kind: 'loading' }} />;
  }

  const record = label.data?.[recordId] || t('access:explain.thisRecord');
  const roleName = (id: string) =>
    roleNameOf(t, config.roles.find((r) => r.id === id)?.name, i18n.language);
  const verdict = (m: Viewer) =>
    m.visible === null
      ? t('access:explain.depends')
      : m.visible
        ? t('access:viewers.can')
        : t('access:viewers.cannot');
  const by = (m: Viewer) => {
    if (m.visible !== true) return '';
    // One role may give it alone all the same: the server names it only where the reader may know.
    return m.roleIds.length > 0
      ? m.roleIds.map(roleName).join(', ')
      : t('access:viewers.noSingleRole');
  };
  const person = (m: Viewer) => {
    const href = hrefOf({ member: m.userId, type: typeId, record: recordId });
    return (
      <a
        href={href}
        className="inline-flex min-h-9 items-center underline wrap-anywhere"
        onClick={(event: MouseEvent) => {
          // A new tab or window is the browser's own.
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
          event.preventDefault();
          queryClient.setQueryData(openedKey(at), m.userId);
          router.history.push(href);
        }}
      >
        <bdi>{m.name || m.email}</bdi>
      </a>
    );
  };
  const caption = t('access:viewers.caption', { record });
  const onlyYou =
    !list.hasNextPage &&
    members.length > 0 &&
    members.every((m) => m.userId === selfId || m.visible === false);

  return (
    <div ref={box} tabIndex={-1} className="flex min-w-0 flex-col gap-4 outline-none">
      <p className="text-sm font-semibold wrap-anywhere">
        {t('access:explain.record', { record })}
      </p>
      {rules.length === 0 ? null : (
        <div data-slot="access-rules" className="flex min-w-0 flex-col gap-3 text-sm">
          <h2 className="text-base font-bold">{t('access:viewers.rules')}</h2>
          <ul className="flex flex-col gap-3">
            {rules.map(({ roleId, read, pending }) => (
              <li
                key={roleId}
                data-rule={roleId}
                className="min-w-0 rounded-lg border bg-card p-4 text-card-foreground"
              >
                <p className="font-semibold wrap-anywhere">{roleName(roleId)}</p>
                {/* Not allowed: the rule was changed since the list was read. */}
                {read?.allow !== true ? (
                  <p role="status">
                    {pending ? t('common:loading') : t('access:viewers.ruleFailed')}
                  </p>
                ) : read.condition === 'none' ? (
                  <p>{t('access:viewers.everyRecord')}</p>
                ) : (
                  <RuleWords
                    action={read}
                    type={type}
                    types={config.recordTypes}
                    names={names}
                    onRecord={false}
                  />
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {members.length === 0 ? (
        list.hasNextPage ? null : (
          <p className="text-sm text-muted-foreground">{t('access:viewers.empty')}</p>
        )
      ) : (
        <div className="rounded-lg border bg-card text-card-foreground">
          <Table>
            <TableCaption className="sr-only">{caption}</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>{t('access:viewers.person')}</TableHead>
                {phone ? null : (
                  <>
                    <TableHead>{t('access:viewers.access')}</TableHead>
                    <TableHead>{t('access:viewers.roles')}</TableHead>
                  </>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.map((m) =>
                phone ? (
                  <TableRow key={m.userId} data-viewer={m.userId}>
                    <TableCell className="whitespace-normal">
                      {person(m)}
                      <span data-slot="access-verdict" className="block">
                        {verdict(m)}
                      </span>
                      <span className="block text-muted-foreground">{by(m)}</span>
                    </TableCell>
                  </TableRow>
                ) : (
                  <TableRow key={m.userId} data-viewer={m.userId}>
                    <TableCell className="whitespace-normal">{person(m)}</TableCell>
                    <TableCell data-slot="access-verdict" className="whitespace-normal">
                      {verdict(m)}
                    </TableCell>
                    <TableCell className="whitespace-normal">{by(m)}</TableCell>
                  </TableRow>
                ),
              )}
            </TableBody>
          </Table>
        </div>
      )}
      {onlyYou ? <p className="text-sm">{t('access:viewers.onlyYou')}</p> : null}
      <p role="status" className="sr-only">
        {added === null ? '' : t('access:viewers.added', { count: added })}
      </p>
      {failed ? <PageStateView state={errorState} /> : null}
      {list.hasNextPage && !failed ? (
        <div>
          <Button
            type="button"
            variant="outline"
            aria-disabled={list.isFetchingNextPage || undefined}
            className="aria-disabled:opacity-50"
            onClick={() => void more()}
          >
            {t('access:viewers.more')}
          </Button>
          <span role="status" className="sr-only">
            {list.isFetchingNextPage ? t('common:loading') : ''}
          </span>
        </div>
      ) : null}
    </div>
  );
}
