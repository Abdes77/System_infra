// Reads what a report block asks, one child component per ask: a block with one to four totals and
// the names they hold keeps the order of its hooks, whatever it asks next time. All are asked in the
// same drawing, none waits for another. The children get the answers so far, also the missing ones.
import type { ReactNode } from 'react';
import { useLabels, useMoney, usePeopleNamesState, useTotals } from '../hooks.ts';
import {
  NO_ANSWERS,
  needKey,
  type ReportAnswers,
  type ReportAsk,
  totalsQueryOf,
  useReportPage,
} from './context.ts';

export interface LoadProps {
  asks: readonly ReportAsk[];
  /** Answers that are here already; they are handed on with the new ones. */
  got?: ReportAnswers;
  children: (answers: ReportAnswers) => ReactNode;
}

export function Load({ asks, got = NO_ANSWERS, children }: LoadProps): ReactNode {
  const [ask, ...rest] = asks;
  if (!ask) return children(got);
  const next = (more: Partial<ReportAnswers>) => (
    <Load asks={rest} got={{ ...got, ...more, naming: got.naming || more.naming === true }}>
      {children}
    </Load>
  );
  switch (ask.as) {
    case 'totals':
      return <Totals ask={ask} got={got} next={next} />;
    case 'labels':
      return <Labels ask={ask} got={got} next={next} />;
    case 'people':
      return <People ask={ask} next={next} />;
    case 'entities':
      return <Entities next={next} />;
  }
}

type AskOf<K extends ReportAsk['as']> = Extract<ReportAsk, { as: K }>;
type Next = (more: Partial<ReportAnswers>) => ReactNode;

function Totals({ ask, got, next }: { ask: AskOf<'totals'>; got: ReportAnswers; next: Next }) {
  const { scope } = useReportPage();
  const state = useTotals(totalsQueryOf(ask.need, scope));
  return next({ totals: new Map(got.totals).set(needKey(ask.need), state) });
}

function Labels({ ask, got, next }: { ask: AskOf<'labels'>; got: ReportAnswers; next: Next }) {
  const { status, labels } = useLabels(ask.typeId, ask.ids);
  return next({
    labels: { ...got.labels, [ask.typeId]: { ...got.labels[ask.typeId], ...labels } },
    naming: status === 'pending',
  });
}

function People({ ask, next }: { ask: AskOf<'people'>; next: Next }) {
  const { status, names } = usePeopleNamesState(ask.ids);
  return next({ people: names, naming: status === 'pending' });
}

function Entities({ next }: { next: Next }) {
  const { status, context } = useMoney();
  const entities = Object.fromEntries(
    (context?.entities ?? []).map((e) => [e.id.toLowerCase(), e.name]),
  );
  return next({ entities, naming: status === 'loading' });
}
