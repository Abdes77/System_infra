// "Describe it" (board 25's drawer): a person says in their own words what they want, may stop
// waiting, and is told in words when it does not work. It asks through `store.propose` and writes
// nothing of an answer anywhere: an answer with operations is handed to the builder, one without
// is shown as text. A question is numbered: only the answer of the last one still waited for counts.
import type { BuilderFocus } from '@erp/config';
import { text, useTranslation } from '@erp/i18n';
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Checkbox,
  Label,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  Textarea,
} from '@erp/ui';
import { type FormEvent, type RefObject, useEffect, useId, useRef, useState } from 'react';
import { useBuilder } from '../context.tsx';
import { selectClass } from '../forms/parts.tsx';
import type { DraftState, Proposal, ProposeRequest } from '../source.ts';
import { focusesOf } from './focus.ts';
import { Issues } from './parts.tsx';
import { type RefusalKey, refusalKey } from './refusal.ts';

/** The two texts an app may word for itself (the staff app's). */
export interface AssistTexts {
  reads: string;
  dailyLimit: string;
}

/** The words kept from before, and the state of the page tick. */
export interface KeptRequest {
  request: ProposeRequest;
  onlyPage: boolean;
}

export interface OpenProposal {
  proposal: Proposal;
  base: DraftState;
  request: ProposeRequest;
}

export interface AssistPanelProps {
  kept: KeptRequest | null;
  texts?: Partial<AssistTexts> | undefined;
  /** The page open in the Pages section. */
  openPageId: string | null;
  /** Asks who is signed in; false: another one, and the builder has dropped the drawer. */
  stillMine(): Promise<boolean>;
  /** Where the focus goes when the drawer closes. */
  returnTo: RefObject<HTMLButtonElement | null>;
  onProposal(p: OpenProposal, keep: KeptRequest): void;
  onClose(keep: KeptRequest): void;
}

const MAX = 2000;
const COUNT_FROM = 1800;

type Phase =
  | { kind: 'form' }
  | { kind: 'waiting' }
  | { kind: 'nothing'; proposal: Proposal; base: DraftState }
  | { kind: 'error'; key: RefusalKey };

export default function AssistPanel(props: AssistPanelProps) {
  const { kept, texts, openPageId, stillMine, returnTo, onProposal, onClose } = props;
  const { t, i18n } = useTranslation(['builder', 'common']);
  const { store, features } = useBuilder();
  const ids = useId();
  const [description, setDescription] = useState(kept?.request.description ?? '');
  const [chosen, setChosen] = useState<BuilderFocus>(kept?.request.focus ?? 'page');
  const [onlyPage, setOnlyPage] = useState(kept?.onlyPage ?? true);
  const [phase, setPhase] = useState<Phase>({ kind: 'form' });
  const asked = useRef(0);
  const field = useRef<HTMLTextAreaElement>(null);
  const stop = useRef<HTMLButtonElement>(null);

  // Closed, or gone with the builder: the answer still on its way is nobody's.
  useEffect(
    () => () => {
      asked.current += 1;
    },
    [],
  );

  const waiting = phase.kind === 'waiting';
  const before = useRef(waiting);
  useEffect(() => {
    if (before.current === waiting) return;
    before.current = waiting;
    // The button that had the focus is gone.
    (waiting ? stop : field).current?.focus();
  }, [waiting]);

  const focuses = store.state ? focusesOf(store.state.grants, features) : [];
  // A right taken away meanwhile: the words go as they were, and the server says what it says.
  const focus = focuses.includes(chosen) ? chosen : (focuses[0] ?? chosen);
  const page = store.pages.find((p) => p.id === openPageId);
  const tick = page && (focus === 'page' || focus === 'any') ? page : null;
  const blocked = store.invalid.size > 0;
  const ready = !waiting && !blocked && description.trim() !== '';

  const request: ProposeRequest = {
    description,
    focus,
    ...(tick && onlyPage ? { pageId: tick.id } : {}),
  };
  const keep: KeptRequest = { request, onlyPage };

  const ask = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    asked.current += 1;
    const mine = asked.current;
    const late = () => mine !== asked.current;
    setPhase({ kind: 'waiting' });
    // Who is signed in is asked before the words leave and before an answer is shown.
    if (!(await stillMine()) || late()) return;
    try {
      const { proposal, base } = await store.propose(request);
      if (late() || !(await stillMine()) || late()) return;
      if (proposal.ops.length === 0) setPhase({ kind: 'nothing', proposal, base });
      else onProposal({ proposal, base, request }, keep);
    } catch (error) {
      if (late() || !(await stillMine()) || late()) return;
      setPhase({ kind: 'error', key: refusalKey(error) });
    }
  };

  return (
    <Sheet open onOpenChange={(open) => !open && onClose(keep)}>
      <SheetContent
        data-slot="assist-panel"
        className="w-full overflow-y-auto sm:max-w-[480px]"
        closeLabel={t('common:close')}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          returnTo.current?.focus();
        }}
      >
        <SheetHeader>
          <div className="flex flex-wrap items-center gap-2 pe-8">
            <SheetTitle>{t('assist.title')}</SheetTitle>
            <Badge variant="signal">{t('assist.badge')}</Badge>
          </div>
          <SheetDescription>{t('assist.help')}</SheetDescription>
        </SheetHeader>
        <form onSubmit={ask} className="flex flex-1 flex-col gap-4">
          {/* Not the form: a reader may keep back what is announced inside something busy. */}
          <fieldset
            disabled={waiting}
            aria-busy={waiting}
            className="m-0 flex min-w-0 flex-col gap-4 border-0 px-4"
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${ids}-description`}>{t('assist.description')}</Label>
              <Textarea
                ref={field}
                id={`${ids}-description`}
                rows={6}
                // The field grows with its text and then does not follow `rows`: six lines at least.
                className="min-h-40 md:min-h-34"
                maxLength={MAX}
                dir="auto"
                value={description}
                aria-describedby={`${blocked ? `${ids}-invalid ` : ''}${ids}-hint ${ids}-counter`}
                onChange={(e) => setDescription(e.target.value)}
              />
              <p id={`${ids}-hint`} className="m-0 text-sm text-muted-foreground">
                {t('assist.descriptionHint')}
              </p>
              <p id={`${ids}-counter`} className="m-0 text-end text-sm text-muted-foreground">
                {description.length >= COUNT_FROM
                  ? t('assist.counter', { count: description.length, max: MAX })
                  : null}
              </p>
            </div>
            {focuses.length > 1 ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${ids}-focus`}>{t('assist.focus.label')}</Label>
                <select
                  id={`${ids}-focus`}
                  className={selectClass}
                  value={focus}
                  onChange={(e) => setChosen(e.target.value as BuilderFocus)}
                >
                  {focuses.map((f) => (
                    <option key={f} value={f}>
                      {t(`assist.focus.${f}`)}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            {tick ? (
              <div className="flex items-center gap-2">
                <Checkbox
                  id={`${ids}-page`}
                  checked={onlyPage}
                  onCheckedChange={(on) => setOnlyPage(on === true)}
                />
                <Label htmlFor={`${ids}-page`} className="min-w-0 break-words leading-normal">
                  {t('assist.onlyPage', {
                    title: text(tick.body.title, i18n.language) || t('pages.untitled'),
                  })}
                </Label>
              </div>
            ) : null}
            <p data-slot="assist-reads" className="m-0 text-sm text-muted-foreground">
              {texts?.reads ?? t('assist.reads')}
            </p>
          </fieldset>

          <div className="flex flex-col gap-2 px-4 text-sm">
            {blocked ? (
              <p id={`${ids}-invalid`} role="status" className="m-0">
                {t('assist.invalidFirst')}
              </p>
            ) : null}
            {/* Kept in the page, so that what appears in it is announced. */}
            <div role="status">
              {phase.kind === 'waiting' ? <p className="m-0">{t('assist.working')}</p> : null}
              {phase.kind === 'nothing' ? (
                <div data-slot="assist-nothing" className="flex flex-col gap-2">
                  <p className="m-0 font-medium">{t('assist.nothing')}</p>
                  {phase.proposal.summary ? (
                    <div>
                      <p className="m-0 text-muted-foreground">{t('assist.says')}</p>
                      <p dir="auto" className="m-0 break-words whitespace-pre-wrap">
                        {phase.proposal.summary}
                      </p>
                    </div>
                  ) : null}
                  <Issues
                    issues={phase.proposal.issues}
                    base={phase.base}
                    doc={phase.proposal.doc}
                  />
                </div>
              ) : null}
            </div>
            {phase.kind === 'error' ? (
              <Alert variant="destructive" data-slot="assist-error" data-code={phase.key}>
                <AlertDescription>
                  {(phase.key === 'dailyLimit' ? texts?.dailyLimit : undefined) ??
                    t(`assist.error.${phase.key}`)}
                </AlertDescription>
              </Alert>
            ) : null}
          </div>

          <SheetFooter className="flex-row flex-wrap justify-end">
            <Button type="button" variant="outline" onClick={() => onClose(keep)}>
              {t('assist.cancel')}
            </Button>
            {waiting ? (
              <Button
                key="stop"
                ref={stop}
                type="button"
                onClick={(e) => {
                  // The second click of a double click on "Propose" lands here.
                  if (e.detail > 1) return;
                  asked.current += 1;
                  setPhase({ kind: 'form' });
                }}
              >
                {t('assist.stop')}
              </Button>
            ) : (
              <Button
                key="propose"
                type="submit"
                disabled={!ready}
                aria-describedby={blocked ? `${ids}-invalid` : undefined}
                onClick={(e) => {
                  // The second click of a double click on "Stop waiting" lands here.
                  if (e.detail > 1) e.preventDefault();
                }}
              >
                {t('assist.propose')}
              </Button>
            )}
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
