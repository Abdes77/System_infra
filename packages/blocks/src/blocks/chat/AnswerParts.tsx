// One answer: its text, or why there is none, in the bubble; every other part under the bubble in
// the answer's order, so that a reader sees that it belongs to this answer.
import { useTranslation } from '@erp/i18n';
import { AnswerText } from './AnswerText.tsx';
import type { Decisions } from './decisions.ts';
import { answerNotice, type ShownMessage, textOf } from './shown.ts';

export interface AnswerPartsProps {
  message: ShownMessage;
  /** The question this answer answered: the user's message before it. */
  question: string | null;
  /** Null as long as nothing can be decided, and always without `confirm` in the runner. */
  decisions: Decisions | null;
}

export function AnswerParts({ message }: AnswerPartsProps) {
  const { t } = useTranslation('records');
  const notice = answerNotice(message);
  const text = textOf(message.parts);
  const others = message.parts.filter((p) => p.kind !== 'text');
  return (
    <>
      {notice || text ? (
        <div className="bg-secondary text-secondary-foreground flex max-w-[85%] min-w-0 flex-col gap-2 rounded-xl rounded-es-sm px-3.5 py-2.5 text-sm wrap-anywhere">
          {notice ? <p>{t(`chat.${notice}`)}</p> : null}
          {text ? <AnswerText text={text} /> : null}
        </div>
      ) : null}
      {others.map((_, i) => (
        <p
          // The parts of an answer keep their order.
          key={`${i}`}
          className="text-muted-foreground text-sm"
        >
          {t('chat.parts.unknown')}
        </p>
      ))}
    </>
  );
}
