// `/automations/<key>/<number>`: one version of an automation. What it is, its parts, what differs
// from the version in use and all the versions. With `automations.manage` staff write a version
// from it, and put one that was in use before back, with a reason.
import type { AutomationDetail, AutomationVersion } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import {
  Badge,
  Button,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { type ReactNode, useState } from 'react';
import { errorCode } from '../../api';
import {
  ConfirmDialog,
  conflictReason,
  EmptyBox,
  issueText,
  type PageAction,
  PageState,
  StaffPage,
  TableBox,
  useMay,
} from '../../views/page-parts';
import { useEventWords } from './events';
import { useAutomationNames } from './names';
import { Differences, Parts } from './parts';
import { eventsQuery, usePutBack, versionQuery, versionsQuery, when } from './queries';
import { WriteDrawer } from './write';

/** The largest version number the API takes. */
const MOST = 2 ** 31 - 1;
const REASON_MIN = 3;

const LINK =
  'inline-flex items-center font-semibold text-primary underline underline-offset-4 max-md:min-h-11';

function VersionLink({
  automationKey,
  number,
  current = false,
  children,
}: {
  automationKey: string;
  number: number;
  current?: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      to="/automations/$key/$number"
      params={{ key: automationKey, number: String(number) }}
      className={LINK}
      aria-current={current ? 'page' : undefined}
    >
      {children}
    </Link>
  );
}

function ListLink() {
  const { t } = useTranslation('admin');
  return (
    <Link to="/automations" className={`${LINK} w-fit text-sm`}>
      {t('automations.detail.toList')}
    </Link>
  );
}

function NotFound() {
  const { t } = useTranslation('admin');
  return (
    <div data-slot="version-not-found" className="flex flex-col items-center gap-3">
      <EmptyBox
        title={t('automations.detail.notFound')}
        text={t('automations.detail.notFoundText')}
      />
      <ListLink />
    </div>
  );
}

/** Whether staff may put this version in use again (contract TSI1, section F). */
const canPutBack = (data: AutomationDetail, version: AutomationVersion): boolean =>
  data.inUse?.number !== version.number &&
  (version.state === 'kept' ||
    version.state === 'returned' ||
    (version.state === 'ready' && version.setAside));

export function VersionPage({
  automationKey,
  number: text,
}: {
  automationKey: string;
  number: string;
}) {
  const { t } = useTranslation('admin');
  const names = useAutomationNames();
  const mayRead = useMay('automations.read');
  const mayManage = useMay('automations.manage');
  const number = /^[1-9][0-9]{0,9}$/.test(text) && Number(text) <= MOST ? Number(text) : null;
  const query = useQuery({
    ...versionQuery(automationKey, number ?? 0),
    enabled: mayRead && number !== null,
  });
  const [said, setSaid] = useState('');
  const [written, setWritten] = useState<number | null>(null);
  // `opening` draws the drawer anew each time, so nothing typed before stands in it.
  const [drawer, setDrawer] = useState({ open: false, opening: 0 });
  const [asking, setAsking] = useState(false);
  const data = query.data;
  const version = data?.version ?? null;
  // A build without the definition can read an automation, not write or run it.
  const writes = mayManage && data?.inCode === true && version !== null;
  const putBack = writes && canPutBack(data, version);
  const write = () => {
    setSaid('');
    setWritten(null);
    setDrawer((last) => ({ open: true, opening: last.opening + 1 }));
  };
  const ask = () => {
    setSaid('');
    setWritten(null);
    setAsking(true);
  };
  const action: PageAction | undefined = putBack
    ? { label: t('automations.putting.button'), onSelect: ask }
    : writes
      ? { label: t('automations.writing.button'), onSelect: write }
      : undefined;
  // What the server does not know, or will not take as a key, is not there.
  const code = errorCode(query.error);
  const missing = number === null || code === 'NOT_FOUND' || code === 'VALIDATION';
  return (
    <StaffPage
      title={
        number === null
          ? t('automations.detail.notFound')
          : t('automations.detail.title', { name: names.name(automationKey), number })
      }
      intro={t('automations.detail.intro')}
      permission="automations.read"
      action={action}
      said={said}
    >
      {missing ? (
        <NotFound />
      ) : (
        <PageState
          query={query}
          loading={t('automations.detail.loading')}
          failed={t('automations.detail.failed')}
        >
          {(detail) =>
            detail.version === null ? (
              <NotFound />
            ) : (
              <>
                {written === null ? null : (
                  <p className="m-0 text-sm" data-slot="written">
                    <VersionLink automationKey={automationKey} number={written}>
                      {t('automations.writing.open', { number: written })}
                    </VersionLink>
                  </p>
                )}
                <ListLink />
                <About
                  data={detail}
                  version={detail.version}
                  onWrite={putBack ? write : undefined}
                />
                <Parts
                  automationKey={automationKey}
                  parts={detail.parts}
                  content={detail.version.content}
                />
                <Differences
                  automationKey={automationKey}
                  number={detail.version.number}
                  inUse={detail.inUse?.number ?? null}
                  parts={detail.parts}
                />
                <Versions automationKey={automationKey} open={detail.version.number} />
              </>
            )
          }
        </PageState>
      )}
      {data && version && drawer.opening > 0 ? (
        <WriteDrawer
          key={drawer.opening}
          open={drawer.open}
          automationKey={automationKey}
          basedOn={version.number}
          parts={data.parts}
          content={version.content}
          onClose={() => setDrawer((last) => ({ ...last, open: false }))}
          onWritten={(head) => {
            setDrawer((last) => ({ ...last, open: false }));
            setSaid(
              t(`automations.writing.${head.existed ? 'existed' : 'written'}`, {
                number: head.number,
              }),
            );
            setWritten(head.number);
          }}
        />
      ) : null}
      {data && version ? (
        <PutBack
          open={asking}
          data={data}
          version={version}
          onClose={() => setAsking(false)}
          onDone={() => {
            setAsking(false);
            setSaid(
              t(`automations.putting.${data.base ? 'doneSwitched' : 'done'}`, {
                number: version.number,
              }),
            );
          }}
        />
      ) : null}
    </StaffPage>
  );
}

/** What this version is: origin, state, since when, who wrote it and from which one. */
function About({
  data,
  version,
  onWrite,
}: {
  data: AutomationDetail;
  version: AutomationVersion;
  onWrite: (() => void) | undefined;
}) {
  const { t, i18n } = useTranslation('admin');
  const inUse = data.inUse?.number === version.number;
  const rows: [string, ReactNode][] = [
    [t('automations.detail.origin'), t(`automations.origin.${version.origin}`)],
    [
      t('automations.detail.state'),
      <span key="state">
        {t(`automations.versionState.${version.state}`)}
        {version.setAside ? ` · ${t('automations.detail.setAside')}` : ''}
      </span>,
    ],
    ...(inUse && data.replacedAt
      ? [
          [t('automations.detail.inUseSince'), when(data.replacedAt, i18n.language)] as [
            string,
            ReactNode,
          ],
        ]
      : []),
    [t('automations.detail.writtenAt'), when(version.createdAt, i18n.language)],
    [
      t('automations.detail.writtenBy'),
      version.createdBy === null
        ? t('automations.byItself')
        : (version.createdByName ?? t('automations.someone')),
    ],
    [
      t('automations.detail.writtenFrom'),
      version.parent === null ? (
        t('automations.detail.noParent')
      ) : (
        <VersionLink key="parent" automationKey={data.key} number={version.parent}>
          {t('automations.version', { number: version.parent })}
        </VersionLink>
      ),
    ],
  ];
  return (
    <section
      aria-labelledby="version-about"
      data-slot="version-about"
      className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="version-about" className="m-0 text-base font-bold">
          {t('automations.detail.about')}
        </h2>
        {inUse ? <Badge>{t('automations.detail.inUse')}</Badge> : null}
        {onWrite ? (
          <Button type="button" variant="outline" className="ms-auto" onClick={onWrite}>
            {t('automations.writing.button')}
          </Button>
        ) : null}
      </div>
      {data.inCode ? null : (
        <p className="m-0 text-sm text-muted-foreground">{t('automations.notInCode')}</p>
      )}
      {/* The switch for all or of this automation: no run uses the version in use then. */}
      {data.base ? (
        <p role="note" data-slot="version-switched" className="m-0 text-sm font-semibold">
          {t('automations.detail.switched')}
        </p>
      ) : null}
      <dl className="m-0 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map(([label, value]) => (
          <div key={label} className="flex min-w-0 flex-col gap-1">
            <dt className="text-[13px] text-muted-foreground">{label}</dt>
            <dd className="m-0 text-sm font-semibold wrap-anywhere">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Versions({ automationKey, open }: { automationKey: string; open: number }) {
  const { t, i18n } = useTranslation('admin');
  const versions = useInfiniteQuery(versionsQuery(automationKey));
  return (
    <section
      aria-labelledby="version-list"
      data-slot="version-list"
      className="flex min-w-0 flex-col gap-3"
    >
      <h2 id="version-list" className="m-0 text-lg font-bold">
        {t('automations.versionList.title')}
      </h2>
      <PageState
        query={versions}
        loading={t('automations.versionList.loading')}
        failed={t('automations.versionList.failed')}
        empty={(data) =>
          data.pages[0]?.items.length
            ? null
            : {
                title: t('automations.versionList.none'),
                text: t('automations.versionList.noneText'),
              }
        }
      >
        {(data) => (
          <>
            <TableBox label={t('automations.versionList.title')}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('automations.versionList.number')}</TableHead>
                    <TableHead>{t('automations.versionList.origin')}</TableHead>
                    <TableHead>{t('automations.versionList.state')}</TableHead>
                    <TableHead>{t('automations.versionList.when')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.pages
                    .flatMap((page) => page.items)
                    .map((head) => (
                      <TableRow
                        key={head.number}
                        data-version={head.number}
                        className={head.number === open ? 'bg-muted' : undefined}
                      >
                        <TableCell>
                          <VersionLink
                            automationKey={automationKey}
                            number={head.number}
                            current={head.number === open}
                          >
                            {t('automations.version', { number: head.number })}
                          </VersionLink>
                        </TableCell>
                        <TableCell>{t(`automations.origin.${head.origin}`)}</TableCell>
                        <TableCell>{t(`automations.versionState.${head.state}`)}</TableCell>
                        <TableCell>{when(head.createdAt, i18n.language)}</TableCell>
                      </TableRow>
                    ))}
                </TableBody>
              </Table>
            </TableBox>
            {versions.isFetchNextPageError ? (
              <p role="alert" className="m-0 text-sm text-destructive">
                {t('automations.versionList.failed')}
              </p>
            ) : null}
            {versions.hasNextPage ? (
              <Button
                type="button"
                variant="outline"
                className="w-fit"
                aria-disabled={versions.isFetchingNextPage || undefined}
                onClick={() => (versions.isFetchingNextPage ? undefined : versions.fetchNextPage())}
              >
                {t('automations.versionList.more')}
              </Button>
            ) : null}
          </>
        )}
      </PageState>
    </section>
  );
}

/** The question with its reason and, for a version that was sent back, a second one. */
function PutBack({
  open,
  data,
  version,
  onClose,
  onDone,
}: {
  open: boolean;
  data: AutomationDetail;
  version: AutomationVersion;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation('admin');
  const putBack = usePutBack();
  const [short, setShort] = useState(false);
  // The reason that waits for the answer to the second question.
  const [again, setAgain] = useState<string | null>(null);
  const number = version.number;
  const close = () => {
    setShort(false);
    setAgain(null);
    putBack.reset();
    onClose();
  };
  const send = (reason: string, confirm: boolean) =>
    putBack.mutate(
      { key: data.key, number, rev: data.rev, reason, ...(confirm ? { confirm } : {}) },
      {
        onSuccess: () => {
          setAgain(null);
          putBack.reset();
          onDone();
        },
        onError: (error) => {
          // Sent back since the page was read: the second question is still to be asked.
          setAgain(conflictReason(error) === 'needs_confirm' ? reason : null);
        },
      },
    );
  const refused = putBack.isError ? issueText('automations', putBack.error) : null;
  const problem = short
    ? t('automations.putting.tooShort')
    : refused
      ? t(refused.fields.reason ?? refused.problem ?? [])
      : undefined;
  return (
    <>
      <ConfirmDialog
        open={open}
        title={t('automations.putting.title', { number })}
        text={
          data.inUse && data.inUse.number !== number
            ? t(`automations.putting.${data.base ? 'textSwitched' : 'text'}`, {
                number,
                from: data.inUse.number,
              })
            : t(`automations.putting.${data.base ? 'textNoneSwitched' : 'textNone'}`, { number })
        }
        confirm={t('automations.putting.confirm')}
        reason={t('automations.putting.reason')}
        busy={putBack.isPending}
        problem={problem}
        onConfirm={(reason) => {
          setShort(reason.length < REASON_MIN);
          if (reason.length < REASON_MIN) return;
          putBack.reset();
          if (version.state === 'returned') setAgain(reason);
          else send(reason, false);
        }}
        onClose={close}
      />
      <ConfirmDialog
        open={open && again !== null}
        title={t('automations.putting.againTitle')}
        text={
          <>
            {t('automations.putting.againText', { number })}{' '}
            <SentBack automationKey={data.key} number={number} />
          </>
        }
        confirm={t('automations.putting.again')}
        busy={putBack.isPending}
        onConfirm={() => (again === null ? undefined : send(again, true))}
        onClose={() => setAgain(null)}
      />
    </>
  );
}

/** The event that sent the version back: the newest one with a code, else the newest one. */
function SentBack({ automationKey, number }: { automationKey: string; number: number }) {
  const { t, i18n } = useTranslation('admin');
  const words = useEventWords();
  const events = useInfiniteQuery(eventsQuery({ key: automationKey, number }));
  const items = events.data?.pages[0]?.items;
  const event = items?.find((e) => e.code !== null) ?? items?.[0];
  return (
    <span data-slot="sent-back">
      {event
        ? t('automations.putting.sentBack', {
            at: when(event.at, i18n.language),
            what: words(event),
          })
        : events.isError
          ? t('automations.putting.eventFailed')
          : items
            ? t('automations.putting.eventNone')
            : t('automations.putting.eventLoading')}
    </span>
  );
}
