// One meeting (TUI17, QU17.20): the time, the title, with whom, how to reach them, where, who, where
// it came from and whether it is held or confirmed. In the list without notes; alone (`detailed`)
// with its day and notes. "Cancel meeting" is offered only to a member who may change the booking,
// and not once the meeting is over. What a customer typed is plain text, in its own direction; only
// the e-mail and the phone fields make a link. The row or card follows the width of the block
// (`@container` around it), which can be a narrow column of a wide page.
import { useTranslation } from '@erp/i18n';
import type { RecordRow } from '@erp/records/model';
import { Badge, Button } from '@erp/ui';
import { type ReactNode, useId } from 'react';
import type { KeyedType } from '../../inbox/keyed-type.ts';
import { dayLabel } from '../../inbox/times.tsx';
import { ownTime, timeRange } from '../../meetings/zones.ts';
import { useMayCancel } from './CancelDialog.tsx';
import { isOver, type Meeting, mailHref, telHref } from './upcoming-model.ts';

interface MeetingItemProps {
  as: 'li' | 'div';
  meeting: Meeting;
  type: KeyedType;
  row: RecordRow;
  /** The business's zone, else the member's. */
  zone: string;
  memberZone: string;
  /** The name of `meeting.personId`, once known. */
  person: string | undefined;
  detailed?: boolean;
  /** Said where the button is not there for want of the right. */
  notAllowed?: ReactNode;
  /** What the last press gave. */
  note?: ReactNode;
  onCancel(): void;
}

const link = 'underline underline-offset-4';
/** A part of the second line: a long address breaks, it does not widen the page. */
const part = 'min-w-0 wrap-anywhere';

/** Who holds the meeting, so that nobody takes them for the customer. */
function Person({ name }: { name: string }) {
  const { t } = useTranslation('meetings');
  const [before, after] = t('upcoming.person', { name: '\n' }).split('\n');
  return (
    <span className={part}>
      {before}
      <bdi>{name}</bdi>
      {after}
    </span>
  );
}

export function MeetingItem(props: MeetingItemProps) {
  const { as: Tag, meeting, zone, memberZone, person, detailed } = props;
  const { t, i18n } = useTranslation('meetings');
  const lang = i18n.language;
  const title = useId();
  const { may } = useMayCancel(props.type, props.row);
  const own = ownTime(meeting, zone, memberZone, lang);
  const mail = meeting.email ? mailHref(meeting.email) : null;
  const tel = meeting.phone ? telHref(meeting.phone) : null;
  const open = meeting.status !== 'cancelled' && !isOver(meeting);

  return (
    <Tag
      data-booking={meeting.id}
      className="flex min-w-0 flex-col gap-2 px-4 py-3 @max-lg:rounded-[14px] @max-lg:border @max-lg:bg-card @max-lg:py-3.5 @lg:flex-row @lg:items-start @lg:gap-4"
    >
      <p className="shrink-0 font-semibold text-sm tabular-nums @lg:w-28">
        {detailed ? (
          <span className="block">{dayLabel(meeting.startsAt, { lang, zone })}</span>
        ) : null}
        <span className="block">{timeRange(meeting, zone, lang)}</span>
        {own === null ? null : (
          <span className="block font-normal text-muted-foreground text-xs">
            {t('upcoming.yourTime', { time: own })}
          </span>
        )}
      </p>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p id={title} className="wrap-anywhere font-bold text-sm">
          <bdi>{meeting.title}</bdi>
        </p>
        <p className="flex flex-wrap gap-x-3 text-[13px] text-muted-foreground empty:hidden">
          {meeting.customer === null ? null : (
            <span className={part}>
              <span className="sr-only">{t('book.name')} </span>
              <bdi>{meeting.customer}</bdi>
            </span>
          )}
          {meeting.email === null ? null : (
            <span className={part}>
              <span className="sr-only">{t('upcoming.email')} </span>
              {mail === null ? (
                <bdi>{meeting.email}</bdi>
              ) : (
                <a href={mail} className={link}>
                  <bdi>{meeting.email}</bdi>
                </a>
              )}
            </span>
          )}
          {meeting.phone === null ? null : (
            <span className={part}>
              <span className="sr-only">{t('upcoming.phone')} </span>
              {tel === null ? (
                <bdi>{meeting.phone}</bdi>
              ) : (
                <a href={tel} className={link}>
                  <bdi dir="ltr">{meeting.phone}</bdi>
                </a>
              )}
            </span>
          )}
          {meeting.place === null ? null : (
            <span className={part}>
              <span className="sr-only">{t('upcoming.place')} </span>
              <bdi>{meeting.place}</bdi>
            </span>
          )}
          {person ? <Person name={person} /> : null}
        </p>
        <p className="flex flex-wrap gap-1.5 empty:hidden">
          {meeting.status === null ? null : (
            <Badge variant="outline" className="font-semibold">
              {t(`upcoming.state.${meeting.status}`)}
            </Badge>
          )}
          {meeting.origin === null ? null : (
            <Badge
              variant={meeting.origin === 'ai' ? 'signal' : 'secondary'}
              className="font-semibold"
            >
              {t(`upcoming.origin.${meeting.origin}`)}
            </Badge>
          )}
        </p>
        {detailed && meeting.notes !== null ? (
          <div className="text-sm">
            <p className="font-semibold">{t('upcoming.notes')}</p>
            <p dir="auto" className="wrap-anywhere whitespace-pre-wrap">
              {meeting.notes}
            </p>
          </div>
        ) : null}
        {props.note ?? (open && !may ? props.notAllowed : null)}
      </div>
      {open && may ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="max-sm:h-11"
          aria-describedby={title}
          onClick={props.onCancel}
        >
          {t('upcoming.cancel')}
        </Button>
      ) : null}
    </Tag>
  );
}
