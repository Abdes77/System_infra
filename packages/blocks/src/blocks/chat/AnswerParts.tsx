// One answer: its text, or why there is none, in the bubble; every other part under the bubble in
// the answer's order, so that a reader sees that it belongs to this answer. This file holds the
// one switch over the kinds of a part and is the only place that knows them.
import { useTranslation } from '@erp/i18n';
import { Skeleton } from '@erp/ui';
import {
  Component,
  type ComponentType,
  type LazyExoticComponent,
  lazy,
  type ReactNode,
  Suspense,
} from 'react';
import type { AskPart } from '../../hooks.ts';
import { AnswerText } from './AnswerText.tsx';
import type { Decisions, ProposalCardProps } from './decisions.ts';
import type { PartChartProps } from './parts/PartChart.tsx';
import { PartTable } from './parts/PartTable.tsx';
import { ProposalCard } from './parts/ProposalCard.tsx';
import { RecordChip } from './parts/RecordChip.tsx';
import type { ProposalPart } from './proposal.ts';
import { answerNotice, type ShownMessage, textOf } from './shown.ts';

// The chart library comes with the first chart of a conversation, not with the chat. The lazy
// component is made with that chart too: no module of the blocks does anything when it is imported.
const charts = new Map<'chart', LazyExoticComponent<ComponentType<PartChartProps>>>();
function chartComponent() {
  let found = charts.get('chart');
  if (!found) {
    found = lazy(() => import('./parts/PartChart.tsx').then((m) => ({ default: m.PartChart })));
    charts.set('chart', found);
  }
  return found;
}

export interface AnswerPartsProps {
  message: ShownMessage;
  /** The question this answer answered: the user's message before it. */
  question: string | null;
  /** Null as long as nothing can be decided, and always without `confirm` in the runner. */
  decisions: Decisions | null;
  /** False once the conversation is kept no more: nothing can be decided, so no card is drawn. */
  kept?: boolean;
}

export function AnswerParts({ message, question, decisions, kept = true }: AnswerPartsProps) {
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
      {others.map((part, i) => (
        // The parts of an answer keep their order.
        <PartBoundary key={`${i}`}>
          {part.kind === 'proposal' && !kept ? (
            <CardGone state={decisions?.of(part.proposalId)?.settled ?? part.state} />
          ) : (
            <Part part={part} seq={message.seq} question={question} decisions={decisions} />
          )}
        </PartBoundary>
      ))}
    </>
  );
}

function Unknown() {
  const { t } = useTranslation('records');
  return <p className="text-muted-foreground text-sm">{t('chat.parts.unknown')}</p>;
}

/** In the place of a card in a session that keeps nothing any more; it names nothing. */
function CardGone({ state }: { state: ProposalPart['state'] }) {
  const { t } = useTranslation('records');
  const decided = state === 'confirmed' || state === 'dismissed';
  return (
    <p data-slot="proposal-decided" className="text-sm">
      {t(decided ? `chat.proposal.state.${state}` : 'chat.proposal.error.notOpen')}
    </p>
  );
}

// Part 46 (TAS5, TAS7): a part of the kind of a screen is drawn here with `AnswerScreen` of the
// runtime; not built.
function Part({
  part,
  seq,
  question,
  decisions,
}: { part: AskPart } & Omit<ProposalCardProps, 'part'>) {
  switch (part.kind) {
    case 'text': {
      const { text }: Extract<AskPart, { kind: 'text' }> = part;
      return <AnswerText text={text} />;
    }
    case 'record': {
      const { typeId, id }: Extract<AskPart, { kind: 'record' }> = part;
      return <RecordChip typeId={typeId} id={id} />;
    }
    case 'table': {
      const { typeId, ids, fieldIds }: Extract<AskPart, { kind: 'table' }> = part;
      return <PartTable typeId={typeId} ids={ids} fieldIds={fieldIds} />;
    }
    case 'chart': {
      const { typeId, query, chart }: Extract<AskPart, { kind: 'chart' }> = part;
      const PartChart = chartComponent();
      return (
        <Suspense fallback={<Skeleton className="h-70 w-full" />}>
          <PartChart typeId={typeId} query={query} chart={chart} />
        </Suspense>
      );
    }
    case 'proposal':
      return (
        <ProposalCard
          key={part.proposalId}
          part={part}
          seq={seq}
          question={question}
          decisions={decisions}
        />
      );
    default:
      return <Unknown />;
  }
}

/** A part that fails to draw says so and leaves the rest of the answer. */
class PartBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    return this.state.failed ? <Unknown /> : this.props.children;
  }
}
