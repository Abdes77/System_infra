// The proposal as a person reads it before anything has changed (SPEC C3.3): the AI's summary,
// the list of changes worked out from the operations, never from the summary, and the problems.
// Every word of the model is data: React text only, never markup, a link or code. Under them stands
// the proposed page; "Apply to the draft" is in apply.tsx, the only place that writes.
import { text, useTranslation } from '@erp/i18n';
import { Badge, Button, Checkbox, Label } from '@erp/ui';
import { useEffect, useId, useMemo, useRef } from 'react';
import { useBuilder } from '../context.tsx';
import type { OpenProposal } from './AssistPanel.tsx';
import { type ApplyInput, ApplyNotes, useApply } from './apply.tsx';
import { type ChangedPart, changesOf, type ProposedChange } from './changes.ts';
import { atObjects, issueGroup, uncovers } from './issues.ts';
import { liveObjects } from './objects.ts';
import { ProposedPage } from './ProposedPage.tsx';
import { Issues, plainText, useBlockName, useIssueLine, useSentence } from './parts.tsx';
import { proposedPages } from './proposed-api.ts';
import { settingsIssues } from './validate.ts';

export interface ProposalViewProps extends Omit<ApplyInput, 'issues' | 'onApplied'> {
  /** Who asked. */
  userId: string | null;
  /** "Change the request": the drawer with the same words, or with these. */
  onEdit(description?: string): void;
  onDiscard(): void;
  /** `firstPageId`: the first page the proposal adds or changes. */
  onApplied(firstPageId: string | null): void;
}

/** The longest description the server takes. */
const MAX = 2000;

const LISTS = ['added', 'changed', 'removed'] as const;

export default function ProposalView(props: ProposalViewProps) {
  const { open, userId, phase, onEdit, onDiscard, onApplied } = props;
  const { t, i18n } = useTranslation('builder');
  const { registry } = useBuilder();
  const blockName = useBlockName();
  const sentence = useSentence();
  const ids = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const { proposal, base } = open;

  // The drawer that had the focus is gone.
  useEffect(() => {
    heading.current?.focus();
  }, []);

  const doc = proposal.doc as OpenProposal['base']['doc'];
  const changes = useMemo(() => changesOf(proposal.ops, base, doc), [proposal, base, doc]);
  // The server's problems, the blocks its schema cannot judge and what would be uncovered.
  const issues = useMemo(
    () => [
      ...atObjects(proposal.issues, proposal.ops),
      ...settingsIssues(registry, base, proposal),
      ...uncovers(proposal.ops, base, doc),
    ],
    [registry, proposal, base, doc],
  );
  const applying = useApply({
    ...props,
    issues,
    onApplied: () =>
      onApplied(proposedPages(changes, liveObjects(base.layers, doc))[0]?.id ?? null),
  });
  const { busy } = applying;
  const why = [
    ...(applying.stale || applying.stops ? [`${ids}-why`] : []),
    ...(applying.confirms && !applying.ticked ? [`${ids}-tick-label`] : []),
  ];

  const issueLine = useIssueLine(base, doc);
  /** The words of the question with the problems under them; the person may change them. */
  const askWithProblems = () => {
    const lines = (['stops', 'draft'] as const).flatMap((group) =>
      issues.filter((i) => issueGroup(i.code) === group).map((i) => `- ${plainText(issueLine(i))}`),
    );
    const words = [open.request.description, '', t('assist.problemsText'), ...lines].join('\n');
    // Not in the middle of a character of two units.
    onEdit(words.slice(0, MAX).replace(/[\uD800-\uDBFF]$/, ''));
  };

  const shownName = (name: ProposedChange['name']) => (name ? text(name, i18n.language) : '');
  const said = (change: ProposedChange) =>
    sentence(`assist.op.${change.op}`, {
      kind: t(`assist.kind.${change.kind}`),
      name: shownName(change.name) || change.key || t('pages.untitled'),
    });
  const partName = (part: ChangedPart) =>
    'block' in part
      ? t('assist.part.block', { type: blockName(part.block) })
      : t(`assist.part.${part.part}`);
  /** The names of a list, each once: a page of a hundred texts says "×100", not a hundred names. */
  const partNames = (parts: readonly ChangedPart[]) => {
    const counts = new Map<string, number>();
    for (const name of parts.map(partName)) counts.set(name, (counts.get(name) ?? 0) + 1);
    const number = new Intl.NumberFormat(i18n.language);
    return [...counts]
      .map(([name, n]) => (n > 1 ? `${name} ×${number.format(n)}` : name))
      .join(', ');
  };

  return (
    <section
      data-slot="assist-proposal"
      aria-labelledby={`${ids}-title`}
      className="flex min-w-0 flex-col gap-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 ref={heading} id={`${ids}-title`} tabIndex={-1} className="m-0 text-lg font-semibold">
          {t('assist.proposal.title')}
        </h2>
        <Badge variant="signal">{t('assist.badge')}</Badge>
        <div className="flex w-full flex-col gap-2 sm:ms-auto sm:w-auto sm:flex-row">
          <Button type="button" variant="outline" disabled={busy} onClick={onDiscard}>
            {t('assist.proposal.discard')}
          </Button>
          <Button type="button" variant="ghost" disabled={busy} onClick={() => onEdit()}>
            {t('assist.proposal.edit')}
          </Button>
          <Button
            ref={applying.button}
            type="button"
            disabled={!applying.ready}
            aria-describedby={why.length > 0 ? why.join(' ') : undefined}
            onClick={() => void applying.apply()}
          >
            {t('assist.proposal.apply')}
          </Button>
        </div>
      </div>

      <ApplyNotes
        applying={applying}
        phase={phase}
        id={`${ids}-why`}
        onAskAgain={() => onEdit(open.request.description)}
        onAskWithProblems={askWithProblems}
      />

      {proposal.summary ? (
        <p data-slot="assist-summary" dir="auto" className="m-0 wrap-anywhere whitespace-pre-wrap">
          {proposal.summary}
        </p>
      ) : null}

      <div className="flex min-w-0 flex-col gap-2">
        <h3 id={`${ids}-changes`} className="m-0 text-base font-medium">
          {t('assist.proposal.changes')}
        </h3>
        <ul
          data-slot="assist-changes"
          aria-labelledby={`${ids}-changes`}
          className="m-0 list-disc ps-5"
        >
          {changes.map((change, i) => (
            // The operations of one proposal never change their places.
            <li key={i} data-op={change.op} data-kind={change.kind} className="wrap-anywhere">
              <span>{said(change)}</span>
              {/* The same when only its name in another language changes: then nothing is said. */}
              {change.oldName && shownName(change.oldName) !== shownName(change.name) ? (
                <p data-slot="assist-old-name" className="m-0 text-sm text-muted-foreground">
                  {sentence('assist.op.oldName', { name: shownName(change.oldName) })}
                </p>
              ) : null}
              {change.parts && LISTS.some((list) => change.parts?.[list].length) ? (
                <ul data-slot="assist-parts" className="m-0 ps-5 text-sm text-muted-foreground">
                  {LISTS.map((list) => {
                    const parts = change.parts?.[list] ?? [];
                    return parts.length > 0 ? (
                      <li key={list} data-list={list}>
                        {t(`assist.parts.${list}`, { names: partNames(parts) })}
                      </li>
                    ) : null;
                  })}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      </div>

      <Issues issues={issues} base={base} doc={proposal.doc} />

      {applying.confirms ? (
        <div className="flex items-center gap-2">
          <Checkbox
            id={`${ids}-tick`}
            checked={applying.ticked}
            disabled={busy}
            onCheckedChange={(on) => applying.setTicked(on === true)}
          />
          <Label id={`${ids}-tick-label`} htmlFor={`${ids}-tick`} className="leading-normal">
            {t('assist.confirmTags')}
          </Label>
        </div>
      ) : null}

      <ProposedPage open={open} changes={changes} userId={userId} unsure={applying.unsure} />
    </section>
  );
}
