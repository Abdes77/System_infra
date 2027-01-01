// A condition in words, as nested lists (autobuild/steps/TUI02-CONDITION.md, "Components"). The
// client's access page loads this without the editor: nothing here reaches `react-querybuilder`.
import { useTranslation } from '@erp/i18n';
import { createContext, useContext } from 'react';
import { roleVariables } from './model.ts';
import type { ConditionNames, ConditionVariable, WordsNode } from './types.ts';
import { reachAllBy, sentenceOf } from './words.ts';

export interface ConditionWordsProps {
  node: WordsNode;
  names: ConditionNames;
  /** Words the caller adds behind a line. */
  mark?(line: Extract<WordsNode, { kind: 'line' }>): string | null;
  /** The caller says itself whom the condition reaches every record for. */
  noReachAll?: boolean | undefined;
}

/** Variables of the caller's own server, so the note knows which of them may be empty. */
export const WordsVariables = createContext<readonly ConditionVariable[] | undefined>(undefined);

type Say = (node: WordsNode) => string;

function Node({
  node,
  say,
  mark,
}: {
  node: WordsNode;
  say: Say;
  mark: ConditionWordsProps['mark'];
}) {
  const { t } = useTranslation('builder');
  const line =
    node.kind === 'line'
      ? node
      : node.kind === 'not' && node.item.kind === 'line' && node.item.op === 'empty'
        ? node.item
        : undefined;
  if (line) {
    const added = mark?.(line);
    return (
      <span data-slot="condition-line">
        {say(node)}
        {added ? <span className="text-muted-foreground"> {added}</span> : null}
      </span>
    );
  }
  if (node.kind === 'not') {
    return (
      <div>
        <span>{t('condition.words.not')}</span>
        <ul className="list-disc ps-6">
          <li>
            <Node node={node.item} say={say} mark={mark} />
          </li>
        </ul>
      </div>
    );
  }
  if (node.kind === 'all' || node.kind === 'any') {
    const [only] = node.items;
    if (node.items.length === 1 && only) return <Node node={only} say={say} mark={mark} />;
    if (node.items.length > 1) {
      return (
        <div>
          <span>{t(node.kind === 'all' ? 'condition.words.all' : 'condition.words.any')}</span>
          <ul className="list-disc ps-6">
            {node.items.map((item, i) => (
              // The parts of a stored condition have no identity but their place.
              <li key={i}>
                <Node node={item} say={say} mark={mark} />
              </li>
            ))}
          </ul>
        </div>
      );
    }
  }
  return <span>{say(node)}</span>;
}

/** Who reaches every record with this condition, because a variable of theirs is empty. */
export function ReachAll({
  node,
  variables,
}: {
  node: WordsNode;
  variables: readonly ConditionVariable[];
}) {
  const { t } = useTranslation('builder');
  const { unit, portal } = reachAllBy(node, variables);
  return (
    <>
      {unit ? <p data-slot="condition-reach-all">{t('condition.reachAll')}</p> : null}
      {portal ? <p data-slot="condition-reach-all">{t('condition.reachAllPortal')}</p> : null}
    </>
  );
}

export function ConditionWords({ node, names, mark, noReachAll = false }: ConditionWordsProps) {
  const { t, i18n } = useTranslation('builder');
  const given = useContext(WordsVariables);
  const variables = given ?? roleVariables((key) => key);
  const say: Say = (part) =>
    sentenceOf(part, names, (key, values) => String(t(key, values ?? {})), i18n.language);
  return (
    <div data-slot="condition-words" className="flex min-w-0 flex-col gap-2 text-sm break-words">
      <Node node={node} say={say} mark={mark} />
      {noReachAll ? null : <ReachAll node={node} variables={variables} />}
    </div>
  );
}
