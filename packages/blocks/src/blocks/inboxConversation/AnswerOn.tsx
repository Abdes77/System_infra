// "Answer on": the lead's conversations, by channel, and where a channel has more than one also by
// the customer's address or the subject.
import { useTranslation } from '@erp/i18n';
import { Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@erp/ui';
import { type RefObject, useId } from 'react';
import { ChannelIcon, channelName } from '../../inbox/channels.tsx';
import type { AnswerChoice } from './reply-model.ts';

/** The words of a choice, as one text. */
export function choiceText(
  { kind, detail, at }: AnswerChoice,
  t: (key: string) => string,
  lang: string,
): string {
  const time =
    at === ''
      ? ''
      : new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }).format(
          Date.parse(at),
        );
  const rest = [detail, time].filter(Boolean).join(', ');
  return [channelName(t, kind), rest].filter(Boolean).join(': ');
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
  const { t, i18n } = useTranslation('inbox');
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
            <SelectItem key={choice.id} value={choice.id}>
              <ChannelIcon kind={choice.kind} />
              {/* Cut off in the control, whole in the list: its end may be what tells it. */}
              <span className="truncate in-[[role=option]]:wrap-anywhere in-[[role=option]]:whitespace-normal">
                {choiceText(choice, t, i18n.language)}
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
