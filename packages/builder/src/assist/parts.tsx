// The problems of a proposal in words: grouped as `issueGroup` says, each with the name of its
// object, and the words for names and block types that the proposal's view shares. Every name,
// code and message comes from a model or a server: text only, never markup.
import { text, useTranslation } from '@erp/i18n';
import { Fragment, isValidElement, type ReactNode, useMemo } from 'react';
import { useBuilder } from '../context.tsx';
import type { DraftIssue, DraftState, Proposal } from '../source.ts';
import { type IssueGroup, issueGroup } from './issues.ts';
import { blocksOf, type Entry, liveObjects, nameOf, textOf } from './objects.ts';

const GROUPS: readonly IssueGroup[] = ['stops', 'confirm', 'left', 'draft'];

/** The name of an object as the proposal or the draft has it, else its key; '' for neither. */
function calledBy(entry: Entry | undefined, language: string): string {
  if (!entry) return '';
  const name = nameOf(entry.body);
  return (name ? text(name, language) : '') || entry.key;
}

const HOLE = /\uE000(\w+)\uE001/;

/**
 * A text of the catalog with each value in an element of its own, so that a name written in the
 * other direction, or holding quotes, does not run into the sentence. The values never pass
 * through the translation: nothing in them is read as a part of it.
 */
export function useSentence(): (key: string, values: Record<string, ReactNode>) => ReactNode {
  const { t } = useTranslation('builder');
  return (key, values) => {
    const holes = Object.fromEntries(Object.keys(values).map((k) => [k, `\uE000${k}\uE001`]));
    return String(t(key, holes))
      .split(HOLE)
      .map((piece, i) =>
        // The pieces of one split never change their places.
        i % 2 === 0 ? (
          piece
        ) : typeof values[piece] === 'string' ? (
          <bdi key={i}>{values[piece]}</bdi>
        ) : (
          // Its names stand in elements of their own already.
          <Fragment key={i}>{values[piece]}</Fragment>
        ),
      );
  };
}

/**
 * What a block type is called; one this build has no block for is named in general words.
 */
export function useBlockName(): (type: string) => string {
  const { registry } = useBuilder();
  const { t } = useTranslation('builder');
  return (type) =>
    registry.get(type) ? t(`pages.block.${type}`, { defaultValue: type }) : t('assist.unknownType');
}

/** A problem in words, with the name of its object. */
export function useIssueLine(
  base: DraftState,
  doc: Proposal['doc'],
): (issue: DraftIssue) => ReactNode {
  const { t, i18n } = useTranslation('builder');
  const blockName = useBlockName();
  const sentence = useSentence();
  const [before, after] = useMemo(
    () => [liveObjects(base.layers, base.doc), liveObjects(base.layers, doc as DraftState['doc'])],
    [base, doc],
  );
  return (issue) => {
    // `objects.<id>` or `objects.<page>.nodes.<node>`
    const [, id = '', , node = ''] = issue.path.split('.');
    const entry = after.get(id) ?? before.get(id);
    const block = blocksOf(entry?.body).get(node)?.node;
    const type = blockName(textOf(block?.type));
    const named = (of: Entry | undefined) => calledBy(of, i18n.language) || t('assist.kind.other');
    // A problem of one block says which: only its own sentence names it already.
    const where =
      block && issue.code !== 'block_settings' ? (
        <>
          <bdi>{named(entry)}</bdi> · {sentence('assist.part.block', { type })}
        </>
      ) : (
        named(entry)
      );
    // The problem carries role ids; a person reads names, and the id of a role nobody has.
    const roles =
      'roles' in issue && Array.isArray(issue.roles) ? [...new Set(issue.roles.map(String))] : [];
    // Every code that `issues.ts` puts into a group of its own has a text of its own.
    const own = issueGroup(issue.code) === 'draft' ? 'other' : issue.code;
    return sentence(`assist.issue.${own}`, {
      name: where,
      block: type,
      code: issue.code,
      roles: roles.map((r, i) => (
        <Fragment key={r}>
          {i > 0 ? ', ' : null}
          <bdi>{calledBy(after.get(r) ?? before.get(r), i18n.language) || r}</bdi>
        </Fragment>
      )),
    });
  };
}

/** The words of a line without its elements, for a text field. */
export function plainText(node: ReactNode): string {
  if (Array.isArray(node)) return node.map(plainText).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) return plainText(node.props.children);
  return typeof node === 'string' || typeof node === 'number' ? String(node) : '';
}

export interface IssuesProps {
  issues: readonly DraftIssue[];
  base: DraftState;
  doc: Proposal['doc'];
}

export function Issues({ issues, base, doc }: IssuesProps) {
  const { t } = useTranslation('builder');
  const line = useIssueLine(base, doc);
  if (issues.length === 0) return null;
  return (
    <div data-slot="assist-issues" className="flex flex-col gap-2">
      <p className="m-0 font-medium">{t('assist.proposal.problems')}</p>
      {GROUPS.map((group) => {
        const own = issues.filter((i) => issueGroup(i.code) === group);
        if (own.length === 0) return null;
        return (
          <div key={group} data-group={group}>
            <p className="m-0 text-muted-foreground">{t(`assist.group.${group}`)}</p>
            <ul className="m-0 list-disc ps-5">
              {own.map((issue, i) => (
                <li key={i} className="wrap-anywhere">
                  {line(issue)}
                  {issue.message ? (
                    <details>
                      <summary>{t('assist.proposal.detail')}</summary>
                      <p lang="en" dir="ltr" className="m-0 whitespace-pre-wrap">
                        {issue.message}
                      </p>
                    </details>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
