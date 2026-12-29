// The card of a proposed change: what Confirm would do, field by field, and whether it can be
// confirmed here. Only a part of the kind `proposal` makes one. It is made of what the server gave
// and of what this person may read; what it says is decided in `proposal.ts`.
import { useTranslation } from '@erp/i18n';
import {
  Badge,
  Button,
  Card,
  CardContent,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { Fragment, type ReactNode, useId, useState } from 'react';
import { formatDateTime } from '../../../fields/format.ts';
import { useLabels, useRecord, useRecordTypes } from '../../../hooks.ts';
import type { ProposalCardProps } from '../decisions.ts';
import {
  type CardLine,
  cardOf,
  isOpen,
  type ProposalCardContent,
  type ProposalPart,
  showsNow,
} from '../proposal.ts';
import { PartFailed, PartRoot } from './PartFrame.tsx';
import { PlainValue } from './PlainValue.tsx';
import { RecordChip } from './RecordChip.tsx';
import { useValueWords, type ValueWords } from './value-words.ts';
import { beginningOf, LongText, visibleText } from './visible-text.tsx';

/** Stands where a name goes into a catalog text, so that the name gets its own element. */
const SLOT = '\u0001';

/** The reason of a failed proposal, by the code the server stored; any other has the last one. */
const REASONS: Readonly<Record<string, string>> = {
  conflict: 'proposal.error.conflict',
  forbidden: 'proposal.error.forbidden',
  not_found: 'proposal.error.forbidden',
  invalid: 'proposal.error.invalid',
  limit_runs: 'proposal.error.limit',
  quota: 'proposal.error.limit',
  command_used: 'proposal.error.failed',
};
const reasonKey = (code = ''): string =>
  (Object.hasOwn(REASONS, code) ? REASONS[code] : undefined) ?? 'proposal.error.failed';

function around(text: string, name: ReactNode): ReactNode {
  const [before, after] = text.split(SLOT);
  return (
    <>
      {before}
      {name}
      {after}
    </>
  );
}

type Proposed = ReadonlyMap<string, ValueWords>;

/**
 * The words of every proposed value, one reader per field, before the card decides anything. The
 * number of readers is that of the fields, so what is drawn inside keeps its place.
 */
function Words({
  lines,
  read = new Map(),
  children,
}: {
  lines: readonly CardLine[];
  read?: Proposed;
  children: (words: Proposed) => ReactNode;
}) {
  const [line, ...rest] = lines;
  if (!line) return children(read);
  return (
    <ReadOne line={line}>
      {(words) => (
        <Words lines={rest} read={new Map(read).set(line.fieldId, words)}>
          {children}
        </Words>
      )}
    </ReadOne>
  );
}

function ReadOne({ line, children }: { line: CardLine; children: (w: ValueWords) => ReactNode }) {
  return children(useValueWords(line.field, line.proposed));
}

export function ProposalCard(props: ProposalCardProps) {
  const { part } = props;
  const { i18n } = useTranslation('records');
  const type = useRecordTypes().find((r) => r.id === part.typeId);
  const recordId = type === undefined ? undefined : part.recordId;
  const wantsNow = showsNow(part) && recordId !== undefined;
  const record = useRecord(type?.id ?? '', wantsNow ? recordId : null);
  const { status: labelStatus, labels } = useLabels(
    type?.id ?? '',
    recordId === undefined ? [] : [recordId],
  );
  const failed = wantsNow && (record.status === 'error' || record.error !== null);
  const read = wantsNow && !failed && record.status === 'success';
  const row = read ? record.row : null;
  const loading =
    (wantsNow && record.status === 'pending') ||
    (recordId !== undefined && labelStatus === 'pending');
  const words = {
    lang: i18n.language,
    label: (recordId !== undefined && labels[recordId]) || null,
  };
  // The lines first, to know which values to read; then the card, with their words.
  const { lines } = cardOf(part, type, row, { ...words, proposed: new Map() });
  return (
    <Words lines={lines}>
      {(proposed) => (
        <Shown
          {...props}
          card={cardOf(part, type, row, { ...words, proposed })}
          loading={loading}
          naming={lines.some((l) => proposed.get(l.fieldId)?.status === 'pending')}
          gone={read && row === null}
          retry={failed ? record.refetch : null}
        />
      )}
    </Words>
  );
}

interface ShownProps extends ProposalCardProps {
  card: ProposalCardContent;
  /** The record is being read. */
  loading: boolean;
  /** The names a proposed value stands for are being read. */
  naming: boolean;
  /** The record to be changed is not there for this person. */
  gone: boolean;
  /** Set when the record could not be read. */
  retry: (() => void) | null;
}

function Shown({ part, seq, decisions, card, loading, naming, gone, retry }: ShownProps) {
  const { t, i18n } = useTranslation('records');
  const headingId = useId();
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const long = (key: string) => (text: string) => (
    <LongText
      text={text}
      open={opened.has(key)}
      onOpen={() => setOpened((set) => new Set(set).add(key))}
    />
  );
  const notAvailable = t('chat.parts.notAvailable');
  const workflow = part.action === 'workflow';
  const name = card.title.name;
  const heading = around(
    t(`chat.${card.title.key}`, { [workflow ? 'name' : 'type']: SLOT }),
    <bdi>{name === null ? notAvailable : visibleText(beginningOf(name))}</bdi>,
  );
  const open = isOpen(part);
  const busy = (decisions?.of(part.proposalId)?.busy ?? null) !== null;
  const known = !loading && !naming && retry === null;
  const confirmable = card.complete && known;
  const chip = card.chip ? (
    <RecordChip typeId={card.chip.typeId} id={card.chip.id} show={visibleText} />
  ) : null;
  // While the record or a name is read, or could not be, nothing is known to be missing yet.
  const notes = card.notes.filter((key) => key !== 'proposal.incomplete' || known);

  return (
    <article
      data-slot="proposal-card"
      data-state={part.begun && open ? 'begun' : part.state}
      {...(part.runId ? { 'data-run-id': part.runId } : {})}
      aria-labelledby={headingId}
      className="w-full max-w-2xl min-w-0"
    >
      <Card className="@container gap-0 py-0">
        <CardContent className="flex flex-col items-start gap-4 p-4">
          <div className="flex w-full min-w-0 flex-col items-start gap-2">
            <Badge variant="signal">{t('chat.proposal.suggested')}</Badge>
            <h3 id={headingId} className="text-base font-bold wrap-anywhere">
              {heading}
            </h3>
            {workflow && name !== null ? (
              <p className="text-sm wrap-anywhere">
                {around(
                  t('chat.proposal.starts', { name: SLOT }),
                  <bdi>{long('workflow')(name)}</bdi>,
                )}
              </p>
            ) : null}
            {/* A confirmed one has its chip beside what was done. */}
            {part.state === 'confirmed' ? null : chip}
          </div>

          {/* Stays while the record is read again, so that "Try again" keeps the focus. A
              workflow has no fields: only the name of its record is waited for. */}
          {workflow && !loading ? null : (
            <PartRoot slot="proposal-record">
              {loading ? (
                <div className="w-full">
                  <span className="sr-only">{t('chat.proposal.loading')}</span>
                  <Skeleton className="h-8 w-full" />
                </div>
              ) : null}
              {retry ? <PartFailed text={t('chat.proposal.recordFailed')} retry={retry} /> : null}
              {gone ? <p className="text-muted-foreground text-sm">{notAvailable}</p> : null}
              {card.lines.length > 0 ? (
                <Fields part={part} lines={card.lines} loading={loading} long={long} />
              ) : null}
            </PartRoot>
          )}

          {notes.map((key) => (
            <p key={key} className="text-muted-foreground text-sm">
              {t(`chat.${key}`)}
            </p>
          ))}

          <StateLine part={part} chip={chip} />

          {open ? (
            <div className="text-muted-foreground flex flex-col gap-1 text-sm">
              <p>
                {t('chat.proposal.until', {
                  time: formatDateTime(part.expiresAt, i18n.language),
                })}
              </p>
              <p>{t('chat.proposal.nothingYet')}</p>
            </div>
          ) : null}

          {open && decisions && (confirmable || !part.begun) ? (
            <div className="flex w-full flex-wrap justify-end gap-2 border-t pt-3">
              {part.begun ? null : (
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => decisions.dismiss(part, seq)}
                >
                  {t('chat.proposal.dismiss')}
                </Button>
              )}
              {confirmable ? (
                <Button type="button" disabled={busy} onClick={() => decisions.confirm(part, seq)}>
                  {t(part.begun ? 'chat.proposal.again' : 'chat.proposal.confirm')}
                </Button>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>
    </article>
  );
}

/** The fields: label and value pairs in a narrow card, a table from 32 rem of its own width. */
function Fields({
  part,
  lines,
  loading,
  long,
}: {
  part: ProposalPart;
  lines: readonly CardLine[];
  loading: boolean;
  long: (key: string) => (text: string) => ReactNode;
}) {
  const { t } = useTranslation('records');
  const withNow = showsNow(part);
  const proposedHead = t(
    part.state === 'confirmed' ? 'chat.proposal.set' : 'chat.proposal.proposed',
  );
  const now = (line: CardLine) => {
    if (line.now) {
      return (
        <PlainValue field={line.field} value={line.now.value}>
          {long(`now:${line.fieldId}`)}
        </PlainValue>
      );
    }
    return loading ? (
      <Skeleton className="inline-block h-4 w-16" />
    ) : (
      <span className="text-muted-foreground">{t('chat.parts.notAvailable')}</span>
    );
  };
  const proposed = (line: CardLine) => (
    <>
      <PlainValue field={line.field} value={line.proposed}>
        {long(`proposed:${line.fieldId}`)}
      </PlainValue>
      {line.same ? (
        <span className="text-muted-foreground block text-xs font-normal">
          {t('chat.proposal.noChange')}
        </span>
      ) : null}
    </>
  );
  const columns = [
    ...(withNow ? [{ head: t('chat.proposal.current'), cell: now, strong: false }] : []),
    { head: proposedHead, cell: proposed, strong: true },
  ];
  return (
    <>
      <dl className="flex w-full min-w-0 flex-col gap-4 @lg:hidden">
        {lines.map((line) => (
          <div key={line.fieldId} className="min-w-0">
            <dt className="text-muted-foreground text-xs">{line.name}</dt>
            {columns.map((column) => (
              <Fragment key={column.head}>
                <dd className="text-muted-foreground pt-1 text-xs">{column.head}</dd>
                <dd className={`text-sm wrap-anywhere ${column.strong ? 'font-semibold' : ''}`}>
                  {column.cell(line)}
                </dd>
              </Fragment>
            ))}
          </div>
        ))}
      </dl>
      <div className="hidden w-full min-w-0 @lg:block">
        <Table className="table-fixed">
          <TableHeader>
            <TableRow>
              <TableHead>{t('chat.proposal.field')}</TableHead>
              {columns.map((column) => (
                <TableHead key={column.head}>{column.head}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((line) => (
              <TableRow key={line.fieldId}>
                <th
                  scope="row"
                  className="text-muted-foreground p-2 text-start align-top font-normal wrap-anywhere"
                >
                  {line.name}
                </th>
                {columns.map((column) => (
                  <TableCell
                    key={column.head}
                    className={`align-top whitespace-normal wrap-anywhere ${column.strong ? 'font-semibold' : ''}`}
                  >
                    {column.cell(line)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

const ICONS = {
  proposed: 'M12 7v5l3 2M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18z',
  confirmed: 'M20 6 9 17l-5-5',
  dismissed: 'M18 6 6 18M6 6l12 12',
  failed: 'M12 8v5M12 16.5v.5M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18z',
  expired: 'M6 3h12M6 21h12M7 3v3l5 6-5 6v3M17 3v3l-5 6 5 6v3',
  begun: 'M9 9a3 3 0 1 1 4 2.8c-.7.3-1 .9-1 1.7V14M12 17.5v.5',
} as const;
const DONE: Readonly<Record<ProposalPart['action'], string>> = {
  create: 'chat.proposal.created',
  update: 'chat.proposal.updated',
  workflow: 'chat.proposal.started',
};

/** The state in words, with a picture that only repeats it. */
function StateLine({ part, chip }: { part: ProposalPart; chip: ReactNode }) {
  const { t } = useTranslation('records');
  const state = part.begun && part.state === 'proposed' ? 'begun' : part.state;
  return (
    <div data-slot="proposal-state" className="flex w-full min-w-0 flex-col items-start gap-1.5">
      <p className="flex items-start gap-2 text-sm font-medium">
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="mt-0.5 size-4 shrink-0"
        >
          <path d={ICONS[state]} />
        </svg>
        <span>
          {t(`chat.proposal.state.${state}`)}
          {state === 'failed' ? ` ${t(`chat.${reasonKey(part.code)}`)}` : null}
        </span>
      </p>
      {state === 'confirmed' ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>{t(DONE[part.action])}</span>
          {chip}
        </div>
      ) : null}
    </div>
  );
}
