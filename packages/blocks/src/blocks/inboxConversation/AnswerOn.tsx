// "Answer on": the lead's conversations, by channel, and where a channel has more than one also by
// the customer's address or the subject.
import { useTranslation } from '@erp/i18n';
import { Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@erp/ui';
import { type RefObject, useId } from 'react';
import { ChannelIcon, channelName } from '../../inbox/channels.tsx';
import type { AnswerChoice } from './reply-model.ts';

/**
 * The words of a choice. The customer's address or subject has a direction of its own: a phone
 * number would be turned round in a page that is read from right to left.
 */
export function ChoiceText({ choice: { kind, detail, at } }: { choice: AnswerChoice }) {
  const { t, i18n } = useTranslation('inbox');
  const time =
    at === ''
      ? ''
      : new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(
          Date.parse(at),
        );
  const name = channelName(t, kind);
  return (
    <>
      {name}
      {name && (detail || time) ? ': ' : null}
      {detail ? <bdi>{detail}</bdi> : null}
      {detail && time ? ', ' : null}
      {time}
    </>
  );
}

export function AnswerOn({
  choices,
  chosen,
  onChoose,
  isLoading,
  control,
  problemId,
}: {
  choices: readonly AnswerChoice[];
  chosen: string | null;
  onChoose(id: string): void;
  isLoading: boolean;
  control: RefObject<HTMLButtonElement | null>;
  /** The sentence that asks to choose, while it stands there. */
  problemId: string | undefined;
}) {
  const { t } = useTranslation('inbox');
  const id = useId();
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <Label htmlFor={id} className="font-semibold">
        {t('reply.answerOn')}
      </Label>
      <Select value={chosen ?? ''} onValueChange={onChoose}>
        <SelectTrigger
          ref={control}
          id={id}
          aria-invalid={problemId !== undefined}
          aria-describedby={problemId}
          className="max-w-full min-w-0 max-md:w-full max-md:data-[size=default]:h-11"
        >
          <SelectValue placeholder={t(isLoading ? 'loading' : 'reply.choose')} />
        </SelectTrigger>
        <SelectContent position="popper" className="max-w-(--radix-select-content-available-width)">
          {choices.map((choice) => (
            <SelectItem key={choice.id} value={choice.id} className="max-md:min-h-11">
              <ChannelIcon kind={choice.kind} />
              {/* Cut off in the control, whole in the list: its end may be what tells it. */}
              <span className="truncate in-[[role=option]]:wrap-anywhere in-[[role=option]]:whitespace-normal">
                <ChoiceText choice={choice} />
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
