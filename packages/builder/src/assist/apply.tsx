// "Apply to the draft": the one place where something of a proposal is written, and only from the
// person's own press. Before anything is sent it is asked who is signed in; the store then writes
// only on the draft the proposal was made on, in one call, all of it or nothing.
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, Button } from '@erp/ui';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { useBuilder } from '../context.tsx';
import { type DraftIssue, sameDocument } from '../source.ts';
import type { OpenProposal } from './AssistPanel.tsx';
import { issueGroup } from './issues.ts';
import { useSentence } from './parts.tsx';
import { raiseOps } from './raise-ops.ts';

/**
 * Where a proposal stands: `unasked` could not be sent, because nobody answered who is signed in;
 * `stale` was made on another draft; `refused` was not taken, or no answer said that it was.
 */
export type ApplyPhase = 'open' | 'applying' | 'unasked' | 'stale' | 'refused';

export interface ApplyInput {
  open: OpenProposal;
  /** Everything that is wrong with the proposal, or to be read first. */
  issues: readonly DraftIssue[];
  phase: ApplyPhase;
  onPhase(phase: ApplyPhase): void;
  /**
   * Asks who is signed in: true, still the one who asked; false, another one, and the proposal is
   * dropped; null, no answer.
   */
  isAsker(): Promise<boolean | null>;
  /** The proposal is in the draft. */
  onApplied(): void;
  /** The draft may hold it, or does, and this view does not say so. Called after it is gone, too. */
  onUnsure(): void;
}

export interface Applying {
  /** Something stops it: "Apply" stays off whatever is ticked. */
  stops: boolean;
  /** Something is uncovered: it needs the tick. */
  confirms: boolean;
  ticked: boolean;
  setTicked(on: boolean): void;
  busy: boolean;
  /** The draft is another one by now: this proposal can never be applied. */
  stale: boolean;
  /** The draft may hold the proposal although no answer said so. */
  unsure: boolean;
  ready: boolean;
  apply(): Promise<void>;
  /** "Apply", and "Ask again": where the focus goes when an apply did not work. */
  button: RefObject<HTMLButtonElement | null>;
  again: RefObject<HTMLButtonElement | null>;
}

export function useApply(input: ApplyInput): Applying {
  const { open, issues, phase, onPhase, isAsker, onApplied, onUnsure } = input;
  const { store, source, registry } = useBuilder();
  const { base, proposal } = open;
  const [ticked, setTicked] = useState(false);
  const [unsure, setUnsure] = useState(false);
  const pressed = useRef(false);
  const button = useRef<HTMLButtonElement>(null);
  const again = useRef<HTMLButtonElement>(null);

  // Dropped (another person, a newer answer, the builder left): nothing more is sent or said.
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  const busy = phase === 'applying';
  const stops = issues.some((i) => issueGroup(i.code) === 'stops');
  const confirms = issues.some((i) => issueGroup(i.code) === 'confirm');
  // An apply on its way changes the draft itself: that is no "changed since".
  const stale = !busy && (phase === 'stale' || store.state !== base);
  const ready = !stops && (!confirms || ticked) && !stale && !busy && !store.saving;

  // The button that had the focus was off while the answer was awaited.
  const wasBusy = useRef(busy);
  useEffect(() => {
    if (wasBusy.current && !busy) (stale ? again : button).current?.focus();
    wasBusy.current = busy;
  }, [busy, stale]);

  /** Whether the stored draft is still the one the proposal was made on; false: not known. */
  const untouched = () =>
    source.load().then(
      (now) => now.rev === base.rev && sameDocument(now.doc, base.doc),
      () => false,
    );

  const send = async (): Promise<ApplyPhase | null> => {
    const asker = await isAsker();
    if (asker === null) return 'unasked';
    if (!asker || !here.current) return null;
    const ops = raiseOps(registry, proposal.ops, base);
    const answer = await store.applyProposal({ ops, base });
    if (answer === 'applied') {
      // Dropped while the write was on its way: what was open behind it holds old values all the same.
      if (here.current) onApplied();
      else onUnsure();
      return null;
    }
    // A write whose answer was lost is refused here too, and the draft holds it.
    if (answer === 'refused') {
      const changed = !(await untouched());
      setUnsure(changed);
      if (changed) onUnsure();
    }
    return answer;
  };

  const apply = async () => {
    if (!ready || pressed.current) return;
    pressed.current = true;
    onPhase('applying');
    try {
      const next = await send();
      if (next && here.current) onPhase(next);
    } finally {
      pressed.current = false;
    }
  };

  return { stops, confirms, ticked, setTicked, busy, stale, unsure, ready, apply, button, again };
}

export interface ApplyNotesProps {
  applying: Applying;
  phase: ApplyPhase;
  /** The id of the reason why "Apply" is off. */
  id: string;
  onAskAgain(): void;
  onAskWithProblems(): void;
}

/** Why it cannot be applied, or was not; nothing when it can. */
export function ApplyNotes({
  applying,
  phase,
  id,
  onAskAgain,
  onAskWithProblems,
}: ApplyNotesProps) {
  const { t } = useTranslation(['builder', 'common']);
  const { store } = useBuilder();
  const sentence = useSentence();
  const { stale, unsure, stops } = applying;
  const reason = phase === 'unasked' ? t('common:serviceUnavailable') : (store.error ?? '');
  if (stale) {
    return (
      <Alert variant="destructive" data-slot="assist-stale">
        <AlertDescription id={id}>
          <p className="m-0">{t('assist.stale')}</p>
          {unsure ? <p className="m-0">{t('assist.unsure')}</p> : null}
          <Button ref={applying.again} type="button" variant="outline" onClick={onAskAgain}>
            {t('assist.proposal.askAgain')}
          </Button>
        </AlertDescription>
      </Alert>
    );
  }
  return (
    <>
      {phase === 'refused' || phase === 'unasked' ? (
        <Alert variant="destructive" data-slot="assist-refused">
          <AlertDescription className="break-words">
            {phase === 'refused' && unsure ? (
              <>
                <p className="m-0">{t('assist.unsure')}</p>
                <p dir="auto" className="m-0">
                  {reason}
                </p>
              </>
            ) : (
              <p className="m-0">{sentence('assist.refused', { reason })}</p>
            )}
          </AlertDescription>
        </Alert>
      ) : null}
      {stops ? (
        <div data-slot="assist-blocked" className="flex flex-wrap items-center gap-2 text-sm">
          <p id={id} className="m-0 text-destructive">
            {t('assist.blocked')}
          </p>
          <Button type="button" variant="outline" size="sm" onClick={onAskWithProblems}>
            {t('assist.proposal.askWithProblems')}
          </Button>
        </div>
      ) : null}
    </>
  );
}
