// The card of a proposed change: what Confirm would do, field by field, and whether it can be
// confirmed here. Only a part of the kind `proposal` makes one. It is made of what the server gave
// and of what this person may read; what it says is decided in `proposal.ts`, how it stands after a
// press in `decisions.ts`.
import { useTranslation } from '@erp/i18n';
import {
  Badge,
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
import { Fragment, type ReactNode, type Ref, useEffect, useId, useRef, useState } from 'react';
import { formatDateTime } from '../../../fields/format.ts';
import { useLabels, useRecord, useRecordTypes } from '../../../hooks.ts';
import { type Decision, type ProposalCardProps, standingOf, UNKNOWN_KEY } from '../decisions.ts';
import {
  type CardLine,
  cardOf,
  INCOMPLETE_KEYS,
  isOpen,
  type ProposalCardContent,
  type ProposalPart,
  reasonKey,
  sameValue,
  showsNow,
} from '../proposal.ts';
import { PartFailed, PartRoot } from './PartFrame.tsx';
import { PlainValue } from './PlainValue.tsx';
import { ProposalButtons, useCardFocus } from './ProposalButtons.tsx';
import { RecordChip } from './RecordChip.tsx';
import { useValueWords, type ValueWords } from './value-words.ts';
import { beginningOf, isCut, isFormatted, LongText, visibleText } from './visible-text.tsx';

/** Stands where a name goes into a catalog text, so that the name gets its own element. */
const SLOT = '\u0001';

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
  const decision = props.decisions?.of(props.part.proposalId);
  const { part, instead, note } = standingOf(props.part, decision);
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
  // The value now as the open card showed it first: a proposed field that has another one since was
  // changed by somebody, and the server refuses the proposal then.
  // One that was put back counts too: the server asks whether it was touched.
  const first = useRef<typeof row>(null);
  const others = useRef<ReadonlySet<string>>(new Set());
  if (first.current === null && row !== null && isOpen(part)) first.current = row;
  const before = first.current;
  if (before !== null && row !== null && isOpen(part)) {
    const now = lines.flatMap(({ fieldId }) =>
      sameValue(before.values[fieldId], row.values[fieldId]) ? [] : [fieldId],
    );
    if (now.some((id) => !others.current.has(id))) {
      others.current = new Set([...others.current, ...now]);
    }
  }
  const touched = row !== null && isOpen(part) ? [...others.current] : [];
  return (
    <Words lines={lines}>
      {(proposed) => (
        <Shown
          {...props}
          shown={part}
          decision={decision}
          instead={instead}
          note={note}
          touched={touched}
          card={cardOf(part, type, row, { ...words, proposed })}
          loading={loading}
          naming={lines.some((l) => proposed.get(l.fieldId)?.status === 'pending')}
          cut={cutTexts(part, lines, proposed)}
          gone={read && row === null}
          retry={failed ? record.refetch : null}
        />
      )}
    </Words>
  );
}

/** The keys of the texts Confirm would write or start that show only their beginning at first. */
const cutTexts = (part: ProposalPart, lines: readonly CardLine[], words: Proposed): string[] =>
  part.action === 'workflow'
    ? isCut(part.workflowName ?? '')
      ? ['workflow']
      : []
    : lines.flatMap(({ fieldId, field, proposed }) =>
        !isFormatted(field, proposed) && isCut(words.get(fieldId)?.text ?? '')
          ? [`proposed:${fieldId}`]
          : [],
      );

interface ShownProps extends ProposalCardProps {
  /** The part as it stands after the presses. */
  shown: ProposalPart;
  decision: Decision | undefined;
  instead: string | null;
  note: string | null;
  /** The proposed fields that got another value while the card was open. */
  touched: readonly string[];
  card: ProposalCardContent;
  /** The record is being read. */
  loading: boolean;
  /** The names a proposed value stands for are being read. */
  naming: boolean;
  /** The texts to be confirmed that show only their beginning until they are opened. */
  cut: readonly string[];
  /** The record to be changed is not there for this person. */
  gone: boolean;
  /** Set when the record could not be read. */
  retry: (() => void) | null;
}

function Shown({
  part: read,
  shown: part,
  seq,
  question,
  decisions,
  decision,
  instead,
  note,
  touched,
  card,
  loading,
  naming,
  cut,
  gone,
  retry,
}: ShownProps) {
  const { t, i18n } = useTranslation('records');
  const headingId = useId();
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const long = (key: string) => (text: string) => (
    <LongText
      text={text}
      open={opened.has(key)}
      main={toRead && main === 'confirm' && cut.includes(key)}
      onOpen={() => setOpened((set) => new Set(set).add(key))}
    />
  );
  const notAvailable = t('chat.parts.notAvailable');
  const workflow = part.action === 'workflow';
  const name = card.title.name;
  const heading =
    name === undefined
      ? t(`chat.${card.title.key}`)
      : around(
          t(`chat.${card.title.key}`, { [workflow ? 'name' : 'type']: SLOT }),
          <bdi>{name === null ? notAvailable : visibleText(beginningOf(name))}</bdi>,
        );
  const root = useRef<HTMLElement>(null);
  const focus = useCardFocus(root);
  const open = isOpen(part);
  const begun = open && part.begun === true;
  const busy = decision?.busy ?? null;
  const reading = decision?.reread === 'going' && !decision.settled;
  // Nobody knows how it stands, not even the last reading: it can only be read again.
  const lost = instead !== null && decision?.unread === true;
  const known = !loading && !naming && retry === null;
  const confirmable = card.complete && known && !lost;
  // What the model wrote below the beginning of a long text is not confirmed unseen. One whose
  // Confirm is on its way was: a card that is drawn anew meanwhile does not ask for it again.
  const toRead =
    open &&
    confirmable &&
    decisions !== null &&
    busy !== 'confirm' &&
    cut.some((key) => !opened.has(key));
  // Its own write may be what changed the record: then only the server's word counts.
  const changed = touched.length > 0 && open && !begun && !busy && instead === null && !reading;
  const conflict = part.state === 'failed' && part.code === 'conflict';
  // The server refuses only where a changed value is not the proposed one.
  const clashes = changed && card.lines.some((l) => touched.includes(l.fieldId) && !l.same);

  const askAgain = decisions?.askAgain ?? null;
  const useful = open
    ? !begun && (clashes || (known && !card.complete))
    : part.state === 'failed' || part.state === 'expired';
  const mayAsk = useful && instead === null && !busy;
  const ask = askAgain && question && mayAsk ? () => askAgain(question) : null;
  const main = conflict || clashes ? 'ask' : changed ? null : 'confirm';

  // Nobody can confirm it here (nor anywhere, once the workspace has no proposals any more), so the
  // card neither waits for that nor says until when it could be.
  const barred = decisions === null || (known && !confirmable);
  const stateKey =
    instead ??
    (busy
      ? 'proposal.state.sent'
      : open && !begun && barred
        ? // Of a press that got no answer nobody knows that.
          decision?.unknown
          ? UNKNOWN_KEY
          : 'proposal.state.notConfirmed'
        : stateKeyOf(part, decisions !== null && confirmable && !reading));
  const says =
    part.state === 'failed' && instead === null
      ? `${t(`chat.${stateKey}`)} ${t(`chat.${reasonKey(part.code)}`)}`
      : t(`chat.${stateKey}`);
  // The result once, in words: the names of what was done, or the state and what is beside it.
  const done =
    part.state !== 'confirmed'
      ? null
      : workflow
        ? name && t('chat.proposal.said.workflow', { name: visibleText(beginningOf(name)) })
        : name &&
          card.label &&
          t(`chat.proposal.said.${part.action}`, {
            type: visibleText(beginningOf(name)),
            name: visibleText(beginningOf(card.label)),
          });
  const result = done || (open && note && !begun && instead === null ? '' : says);
  const sentence = [result, note ? t(`chat.${note}`) : ''].filter((s) => s !== '').join(' ');
  // The name of the record is waited for, unless the answer goes before it comes.
  const waits = part.state === 'confirmed' && !workflow && loading;
  const say = decision?.tell === true && !busy && !reading && !waits;
  const { proposalId } = part;
  useEffect(() => {
    if (say) decisions?.say(proposalId, sentence);
  }, [say, sentence, decisions, proposalId]);

  const chip = card.chip ? (
    <RecordChip typeId={card.chip.typeId} id={card.chip.id} show={visibleText} />
  ) : null;
  // While the record or a name is read, or could not be, nothing is known to be missing yet.
  const notes = card.notes.filter((key) => known || !INCOMPLETE_KEYS.includes(key));

  return (
    <article
      ref={root}
      data-slot="proposal-card"
      data-state={instead !== null ? 'unknown' : begun ? 'begun' : part.state}
      aria-busy={busy !== null || reading}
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
            {workflow && name ? (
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
              workflow has no fields: only the name of its record is waited for. Nor has an action. */}
          {(workflow || part.action === 'action') && !loading ? null : (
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
                <Fields
                  part={part}
                  lines={card.lines}
                  changed={changed ? touched : conflict ? (decision?.changedFields ?? []) : []}
                  loading={loading}
                  long={long}
                />
              ) : null}
            </PartRoot>
          )}

          {notes.map((key) => (
            <p key={key} className="text-muted-foreground text-sm">
              {t(`chat.${key}`)}
            </p>
          ))}

          <StateLine
            part={part}
            unsure={instead !== null}
            says={says}
            line={focus.state}
            chip={chip}
          />
          {note && note !== stateKey ? <p className="text-sm">{t(`chat.${note}`)}</p> : null}
          {changed ? <p className="text-sm">{t('chat.proposal.changedSince')}</p> : null}

          {open && instead === null && !barred ? (
            <div className="text-muted-foreground flex flex-col gap-1 text-sm">
              {/* The server refuses it before that where a value it would set was changed since. */}
              {clashes ? null : (
                <p>
                  {around(
                    t('chat.proposal.until', { time: SLOT }),
                    <bdi>{formatDateTime(part.expiresAt, i18n.language)}</bdi>,
                  )}
                </p>
              )}
              {/* Untrue once Confirm was pressed and nobody knows what came of it. */}
              {begun || busy === 'confirm' || decision?.unknown ? null : (
                <p>{t('chat.proposal.nothingYet')}</p>
              )}
            </div>
          ) : null}

          {toRead ? <p className="text-sm">{t('chat.proposal.readFirst')}</p> : null}

          {decisions ? (
            <ProposalButtons
              focus={focus}
              busy={busy}
              disabled={busy !== null || reading}
              again={begun}
              dismiss={open && !begun && !lost ? () => decisions.dismiss(read, seq) : null}
              confirm={open && confirmable && !toRead ? () => decisions.confirm(read, seq) : null}
              check={
                lost || (begun && known && !confirmable)
                  ? () => decisions.checkAgain(read, seq)
                  : null
              }
              ask={ask}
              main={main}
            />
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
  changed,
  loading,
  long,
}: {
  part: ProposalPart;
  lines: readonly CardLine[];
  /** The fields that got another value since the proposal was made. */
  changed: readonly string[];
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
        <>
          <PlainValue field={line.field} value={line.now.value}>
            {isFormatted(line.field, line.now.value) ? undefined : long(`now:${line.fieldId}`)}
          </PlainValue>
          {changed.includes(line.fieldId) ? (
            <span className="text-muted-foreground block text-xs font-normal">
              {t('chat.proposal.changed')}
            </span>
          ) : null}
        </>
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
        {isFormatted(line.field, line.proposed) ? undefined : long(`proposed:${line.fieldId}`)}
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
  running: 'M21 12a9 9 0 1 1-6.2-8.6',
  unknown: 'M9 9a3 3 0 1 1 4 2.8c-.7.3-1 .9-1 1.7V14M12 17.5v.5',
} as const;
const DONE: Readonly<Record<ProposalPart['action'], string>> = {
  create: 'chat.proposal.created',
  update: 'chat.proposal.updated',
  workflow: 'chat.proposal.started',
  action: 'chat.proposal.done',
};

/** How a begun one is said depends on whether it can be confirmed again here. */
const stateKeyOf = (part: ProposalPart, confirmable: boolean): string =>
  part.begun && part.state === 'proposed'
    ? `proposal.state.${confirmable ? 'begun' : 'begunUnsure'}`
    : `proposal.state.${part.state}`;

/** The state in words, with a picture that only repeats it. */
function StateLine({
  part,
  unsure,
  says,
  line,
  chip,
}: {
  part: ProposalPart;
  /** The state is not known. */
  unsure: boolean;
  says: string;
  line: Ref<HTMLParagraphElement>;
  chip: ReactNode;
}) {
  const { t } = useTranslation('records');
  const icon = unsure || (part.begun && part.state === 'proposed') ? 'begun' : part.state;
  return (
    <div data-slot="proposal-state" className="flex w-full min-w-0 flex-col items-start gap-1.5">
      <p ref={line} tabIndex={-1} className="flex items-start gap-2 text-sm font-medium">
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
          <path d={ICONS[icon]} />
        </svg>
        <span>{says}</span>
      </p>
      {part.state === 'confirmed' ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>{t(DONE[part.action])}</span>
          {chip}
        </div>
      ) : null}
    </div>
  );
}
