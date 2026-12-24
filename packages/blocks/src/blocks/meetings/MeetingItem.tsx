// One meeting (TUI17, QU17.20): the time, the title, with whom, how to reach them, where, who, where
// it came from and whether it is held or confirmed. In the list without notes; alone (`detailed`)
// with its day and notes. "Cancel meeting" is offered only to a member who may change the booking.
// What a customer typed is plain text; only the e-mail and the phone fields make a link.
import { useTranslation } from '@erp/i18n';
import type { RecordRow } from '@erp/records/model';
import { Badge, Button } from '@erp/ui';
import { type ReactNode, useId } from 'react';
import { useChangeRight } from '../../inbox/rights.tsx';
import { dayLabel } from '../../inbox/times.tsx';
import { type Meeting, mailHref, ownTime, telHref, timeRange } from './upcoming-model.ts';

export interface MeetingItemProps {
  as: 'li' | 'div';
  meeting: Meeting;
  typeId: string;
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

export function MeetingItem(props: MeetingItemProps) {
  const { as: Tag, meeting, zone, memberZone, person, detailed } = props;
  const { t, i18n } = useTranslation('meetings');
  const lang = i18n.language;
  const title = useId();
  const { may } = useChangeRight(props.typeId, props.row);
  const own = ownTime(meeting, zone, memberZone, lang);
  const mail = meeting.email ? mailHref(meeting.email) : null;
  const tel = meeting.phone ? telHref(meeting.phone) : null;
  const open = meeting.status !== 'cancelled';

  return (
    <Tag
      data-booking={meeting.id}
      className="flex flex-col gap-2 px-4 py-3 max-sm:rounded-[14px] max-sm:border max-sm:bg-card max-sm:py-3.5 sm:flex-row sm:items-start sm:gap-4"
    >
      <p className="shrink-0 font-semibold text-sm tabular-nums sm:w-28">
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
        <p id={title} className="break-words font-bold text-sm">
          {meeting.title}
        </p>
        <p className="flex flex-wrap gap-x-3 break-words text-[13px] text-muted-foreground">
          {meeting.customer === null ? null : <span>{meeting.customer}</span>}
          {meeting.email === null ? null : (
            <span>
              <span className="sr-only">{t('upcoming.email')} </span>
              {mail === null ? (
                meeting.email
              ) : (
                <a href={mail} className={link}>
                  {meeting.email}
                </a>
              )}
            </span>
          )}
          {meeting.phone === null ? null : (
            <span>
              <span className="sr-only">{t('upcoming.phone')} </span>
              {tel === null ? (
                meeting.phone
              ) : (
                <a href={tel} className={link}>
                  <bdi dir="ltr">{meeting.phone}</bdi>
                </a>
              )}
            </span>
          )}
          {meeting.place === null ? null : (
            <span>
              <span className="sr-only">{t('upcoming.place')} </span>
              {meeting.place}
            </span>
          )}
          {person === undefined ? null : <span>{person}</span>}
        </p>
        <p className="flex flex-wrap gap-1.5">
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
            <p className="whitespace-pre-wrap break-words">{meeting.notes}</p>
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
