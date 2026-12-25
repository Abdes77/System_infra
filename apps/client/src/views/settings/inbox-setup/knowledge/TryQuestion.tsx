// "Try a question" (TUI18S12): what `knowledge.search` finds for a customer's question. Asked with
// the button or Enter, never while typing. Each new question is numbered and only the latest
// one's answer is taken; the same question pressed again while it is on its way asks once.
import { useTranslation } from '@erp/i18n';
import { Badge, Input } from '@erp/ui';
import { useId, useRef, useState } from 'react';
import { api } from '../../../../api';
import { ActionButton } from '../parts/action-button';
import { FailedCall } from '../parts/failed-call';
import { useFocusAfter } from '../parts/use-focus-after';
import { CATEGORY_WORDS, listed, MAX_ALWAYS } from './FactForm';

/** The server's `KNOWLEDGE_SEARCH_QUERY_MAX`. */
export const QUESTION_MAX = 500;

type Found = Awaited<ReturnType<typeof api.knowledge.search>>['facts'];

type State =
  | { step: 'idle' }
  | { step: 'refused'; reason: 'empty' | 'long' }
  /** `again`: the failure that is tried again, whose notice and button stay until the answer. */
  | { step: 'asking'; query: string; again?: unknown }
  | { step: 'answered'; facts: Found }
  | { step: 'failed'; query: string; error: unknown };

export function TryQuestion() {
  const { t } = useTranslation('channels');
  const id = useId();
  const [text, setText] = useState('');
  const [state, setState] = useState<State>({ step: 'idle' });
  const latest = useRef(0);
  const flying = useRef<string | null>(null);

  const ask = async (query: string, again?: unknown) => {
    if (flying.current === query) return;
    latest.current += 1;
    const mine = latest.current;
    flying.current = query === '' || query.length > QUESTION_MAX ? null : query;
    if (flying.current === null) {
      setState({ step: 'refused', reason: query === '' ? 'empty' : 'long' });
      return;
    }
    setState({ step: 'asking', query, again });
    let next: State;
    try {
      next = { step: 'answered', facts: (await api.knowledge.search({ query })).facts };
    } catch (error) {
      next = { step: 'failed', query, error };
    }
    if (mine !== latest.current) return;
    flying.current = null;
    setState(next);
  };

  const asking = state.step === 'asking';
  const refused = state.step === 'refused';
  const retrying = asking && state.again !== undefined;
  const failure = state.step === 'failed' ? state.error : retrying ? state.again : undefined;
  // "Try again" is gone with its notice: go on from the heading.
  const heading = useRef<HTMLHeadingElement>(null);
  useFocusAfter(retrying, heading);
  return (
    <section
      data-slot="try-question"
      aria-labelledby={`${id}-title`}
      className="flex max-w-3xl flex-col gap-3"
    >
      <div className="flex flex-col gap-0.5">
        <h2
          ref={heading}
          tabIndex={-1}
          id={`${id}-title`}
          className="m-0 text-base font-bold outline-none"
        >
          {t('question.title')}
        </h2>
        <p id={`${id}-help`} className="m-0 text-[13px] text-muted-foreground">
          {t('question.help', { max: QUESTION_MAX })}
        </p>
      </div>
      <form
        noValidate
        className="flex flex-col gap-1.5 sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault();
          void ask(text.trim());
        }}
      >
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <label htmlFor={`${id}-question`} className="text-sm font-semibold">
            {t('question.label')}
          </label>
          <Input
            id={`${id}-question`}
            dir="auto"
            className="max-md:h-11"
            aria-invalid={refused || undefined}
            aria-describedby={`${refused ? `${id}-said ` : ''}${id}-help`}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </div>
        <ActionButton
          type="submit"
          data-action="ask"
          className="mt-auto"
          working={state.step === 'asking' && state.query === text.trim()}
          workingLabel={t('question.asking')}
        >
          {t('question.ask')}
        </ActionButton>
      </form>
      <p id={`${id}-said`} role="status" data-slot="question-said" className="m-0 text-sm">
        {asking
          ? t('question.asking')
          : state.step === 'refused'
            ? t(`question.${state.reason}`, { max: QUESTION_MAX })
            : state.step !== 'answered'
              ? ''
              : state.facts.length === 0
                ? t('question.nothing')
                : t('question.found', { count: state.facts.length })}
      </p>
      {failure !== undefined && 'query' in state ? (
        <FailedCall
          error={failure}
          onRetry={() => void ask(state.query, failure)}
          retrying={retrying}
        />
      ) : null}
      {state.step === 'answered' && state.facts.length > 0 ? (
        <div className="flex flex-col gap-2.5">
          <h3 id={`${id}-facts`} className="m-0 text-sm font-bold">
            {t('question.factsTitle')}
          </h3>
          <p data-slot="question-always" className="m-0 text-[13px] text-muted-foreground">
            {t('question.always', { max: MAX_ALWAYS })}
          </p>
          <ol aria-labelledby={`${id}-facts`} className="m-0 flex list-none flex-col gap-2.5 p-0">
            {state.facts.map((fact) => (
              <li
                key={fact.id}
                data-found={fact.id}
                className="flex min-w-0 flex-col items-start gap-2 rounded-xl border bg-card px-4 py-3.5 text-card-foreground"
              >
                <h4 dir="auto" className="m-0 text-base font-bold break-words">
                  {fact.title}
                </h4>
                <div className="flex flex-wrap gap-2">
                  <Badge variant="outline" className="font-semibold">
                    {t(CATEGORY_WORDS[fact.category])}
                  </Badge>
                  {/* The search answers a member, so it finds what the AI for customers does not
                      get; its answer does not say so, the list of the page does. */}
                  {listed().find((f) => f.id === fact.id)?.audience === 'internal' ? (
                    <Badge variant="outline" data-slot="internal" className="font-semibold">
                      {t('knowledge.internal')}
                    </Badge>
                  ) : null}
                </div>
                <p dir="auto" className="m-0 text-sm break-words whitespace-pre-wrap">
                  {fact.content}
                </p>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </section>
  );
}
