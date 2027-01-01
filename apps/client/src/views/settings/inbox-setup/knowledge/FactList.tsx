// The facts by category (TUI18S11): each with its origin, what a website fact rests on, and the
// actions. "Up" and "Down" move a fact among those of its category and kind (`order.ts`), one write
// after the other. While one action is on its way the others wait, so no two name one version.
import { useTranslation } from '@erp/i18n';
import { type OwnCache, ownCache } from '@erp/runtime';
import {
  Alert,
  AlertDescription,
  Badge,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@erp/ui';
import { type ReactNode, useId, useLayoutEffect, useRef, useState } from 'react';
import { api, errorCode, queryClient } from '../../../../api';
import type { PageMe } from '../../../../page-chunk';
import { ActionButton } from '../parts/action-button';
import { answerLost, refusalsOf, useErrorText } from '../parts/error-text';
import { readAgain } from '../parts/queries';
import { isReadOnly, ReadOnlyNote } from '../parts/read-only';
import {
  BASIC,
  CATEGORIES,
  CATEGORY_WORDS,
  type Category,
  FACTS_KEY,
  type Fact,
  FactForm,
  MAX_ALWAYS,
  putFact,
} from './FactForm';
import { type Direction, movableGroup, moveWrites, type Write } from './order';

/** The address of a page as a link may use it: only `https:`. */
function httpsAddress(url: string): string | undefined {
  try {
    return new URL(url).protocol === 'https:' ? url : undefined;
  } catch {
    return undefined;
  }
}

/** A category's facts as the server orders them: website ones last, then position, then id. */
function inCategory(facts: readonly Fact[], category: Category): Fact[] {
  return facts
    .filter((f) => !f.archived && f.category === category)
    .sort(
      (a, b) =>
        Number(a.origin === 'website') - Number(b.origin === 'website') ||
        a.position - b.position ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
}

/** One write of a move, with the version of its fact as it was when "Up" or "Down" was pressed. */
type Step = Write & { expectedVersion: number };

interface Move {
  fact: Fact;
  direction: Direction;
  steps: Step[];
  /** The website facts this move marks as edited. */
  marks: number;
}

export function FactList({ me, facts }: { me: PageMe; facts: Fact[] }) {
  const { t, i18n } = useTranslation('channels');
  const errorText = useErrorText();
  const id = useId();
  const readOnly = isReadOnly(me);
  const readOnlyId = readOnly ? `${id}-read-only` : undefined;
  const [form, setForm] = useState<{ fact?: Fact } | null>(null);
  const [archiveShown, setArchiveShown] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const flying = useRef(false);
  const [said, setSaid] = useState('');
  const [note, setNote] = useState<{ id: string; text: string } | null>(null);
  const [asked, setAsked] = useState<Move | null>(null);
  // The dialog still fades out once the question is answered: it keeps the words it had.
  const question = useRef<Move | null>(null);
  if (asked !== null) question.current = asked;
  const askedFrom = useRef<HTMLElement | null>(null);
  // Where the focus goes once the list that was just written is the one on the screen (the query
  // client tells its readers a moment after the write).
  const [wanted, setWanted] = useState<{ selectors: string[]; of: unknown } | null>(null);
  useLayoutEffect(() => {
    if (wanted === null || wanted.of !== facts) return;
    setWanted(null);
    for (const selector of wanted.selectors) {
      const target = document.querySelector<HTMLElement>(selector);
      if (target !== null) {
        target.focus();
        return;
      }
    }
  }, [wanted, facts]);

  const active = facts.filter((f) => !f.archived);
  const archived = facts
    .filter((f) => f.archived)
    .sort(
      (a, b) =>
        CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category) ||
        a.position - b.position ||
        (a.id < b.id ? -1 : 1),
    );
  // An internal fact is never given to the AI that answers customers (`replyReader`).
  const always = active.filter(
    (f) => f.audience === 'public' && (f.pinned || BASIC.includes(f.category)),
  ).length;
  const basics = new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(
    BASIC.map((category) => t(CATEGORY_WORDS[category]).toLocaleLowerCase(i18n.language)),
  );

  const reasonOf = (error: unknown) =>
    refusalsOf(error)
      .map(({ code, path }) => errorText(code, path))
      .join(' ');

  const stored = () => queryClient.getQueryData<{ items: Fact[] }>(FACTS_KEY)?.items;
  const focusOn = (...selectors: string[]) => setWanted({ selectors, of: stored() });

  const run = async (key: string, work: (cache: OwnCache) => Promise<void>) => {
    if (flying.current) return;
    // An answer that comes after somebody else signed in is not theirs.
    const cache = ownCache(queryClient);
    flying.current = true;
    setBusy(key);
    setNote(null);
    setSaid('');
    try {
      await work(cache);
    } finally {
      flying.current = false;
      setBusy(null);
    }
  };

  /**
   * Says at the fact why an action failed: the list is long, a text above it would be off the
   * screen. Where the list just read draws the fact elsewhere (another category, the archive, which
   * is then opened) or no more, the text above says it too and the focus follows the fact.
   */
  const tell = (fact: Fact, text: string, above = `${fact.title}: ${text}`) => {
    const now = stored()?.find((f) => f.id === fact.id);
    if (now !== undefined) setNote({ id: fact.id, text });
    if (now?.archived) setArchiveShown(true);
    if (now?.category === fact.category && now.archived === fact.archived) return;
    setSaid(above);
    focusOn(
      `[data-fact="${fact.id}"] [data-slot="fact-title"]`,
      `[data-category="${fact.category}"] h2`,
    );
  };

  /**
   * Says why an action on one fact failed; what may have changed underneath is read first. An
   * answer that got lost says nothing of the action: the list just read does.
   */
  const refused = async (
    fact: Fact,
    error: unknown,
    went: (now: Fact) => boolean,
    done: () => void,
  ) => {
    const code = errorCode(error);
    const lost = answerLost(error);
    const stale =
      lost ||
      code === 'CONFLICT' ||
      code === 'NOT_FOUND' ||
      refusalsOf(error).some((r) => r.code === 'feature_off');
    const wasRead = stale && (await readAgain(FACTS_KEY));
    const now = stored()?.find((f) => f.id === fact.id);
    if (lost && wasRead && now !== undefined && went(now)) return done();
    if (lost && !wasRead) return tell(fact, `${reasonOf(error)} ${t('notKnown')}`);
    tell(fact, code === 'CONFLICT' && wasRead ? t('knowledge.conflictRead') : reasonOf(error));
  };

  const pin = (fact: Fact) =>
    run(`pin ${fact.id}`, async (cache) => {
      const done = () =>
        setSaid(t(fact.pinned ? 'knowledge.unpinnedSaid' : 'knowledge.pinnedSaid', fact));
      try {
        putFact(
          cache,
          await api.knowledge.items.pin({
            id: fact.id,
            expectedVersion: fact.version,
            pinned: !fact.pinned,
          }),
        );
        done();
      } catch (error) {
        if (cache.mine()) await refused(fact, error, (now) => now.pinned !== fact.pinned, done);
      }
    });

  const archive = (fact: Fact) =>
    run(`${fact.archived ? 'restore' : 'archive'} ${fact.id}`, async (cache) => {
      const done = () => {
        setSaid(t(fact.archived ? 'knowledge.restoredSaid' : 'knowledge.archivedSaid', fact));
        focusOn(
          fact.archived
            ? `[data-fact="${fact.id}"] [data-slot="fact-title"]`
            : `[data-category="${fact.category}"] h2`,
        );
      };
      try {
        putFact(
          cache,
          await api.knowledge.items.archive({
            id: fact.id,
            expectedVersion: fact.version,
            archived: !fact.archived,
          }),
        );
        done();
      } catch (error) {
        if (cache.mine()) await refused(fact, error, (now) => now.archived !== fact.archived, done);
      }
    });

  const move = ({ fact, direction, steps }: Move) =>
    run(`${direction} ${fact.id}`, async (cache) => {
      let failed: string | undefined;
      const done = () => {
        const list = inCategory(stored() ?? [], fact.category);
        setSaid(
          t('knowledge.movedSaid', {
            title: fact.title,
            place: list.findIndex((f) => f.id === fact.id) + 1,
            total: list.length,
            category: t(CATEGORY_WORDS[fact.category]),
          }),
        );
      };
      try {
        for (const step of steps) {
          // Nor is the next step to be sent under their session.
          if (!cache.mine()) return;
          putFact(cache, await api.knowledge.items.update(step));
        }
        done();
      } catch (error) {
        if (!cache.mine()) return;
        const lost = answerLost(error);
        const wasRead = await readAgain(FACTS_KEY);
        const isDone = ({ id: of, position }: Step) =>
          stored()?.some((f) => f.id === of && !f.archived && f.position === position);
        // The last answer got lost, but the list just read has the fact where it was to go.
        if (lost && wasRead && steps.every(isDone)) done();
        else {
          const says = wasRead ? 'moveStopped' : lost ? 'moveUnknown' : 'moveFailed';
          failed = t(`knowledge.${says}`, { title: fact.title, reason: reasonOf(error) });
        }
      }
      // The button pressed, or the other one where the fact is now the first or the last.
      const now = stored() ?? [];
      const moved = now.find((f) => f.id === fact.id);
      const group = moved === undefined ? [] : movableGroup(now, moved);
      const at = group.findIndex((f) => f.id === fact.id);
      const there = (to: Direction) => (to === 'up' ? at > 0 : at < group.length - 1);
      const to = there(direction) ? direction : direction === 'up' ? 'down' : 'up';
      focusOn(
        `[data-fact="${fact.id}"] [data-move="${to}"]`,
        `[data-fact="${fact.id}"] [data-slot="fact-title"]`,
      );
      if (failed !== undefined) tell(fact, failed, failed);
    });

  const press = (fact: Fact, direction: Direction) => {
    if (flying.current) return;
    const group = movableGroup(facts, fact);
    const byId = new Map(group.map((f) => [f.id, f]));
    const steps = moveWrites(group, fact.id, direction).map((write) => ({
      ...write,
      expectedVersion: (byId.get(write.id) as Fact).version,
    }));
    const marks = steps.filter((s) => {
      const written = byId.get(s.id) as Fact;
      return written.origin === 'website' && !written.edited;
    }).length;
    const next = { fact, direction, steps, marks };
    if (marks === 0) void move(next);
    else {
      askedFrom.current = document.activeElement as HTMLElement | null;
      setAsked(next);
    }
  };

  const button = (
    fact: Fact,
    action: string,
    label: string,
    onClick: () => void,
    name: string = action,
  ) => (
    <ActionButton
      variant="outline"
      size="sm"
      data-action={action}
      aria-label={t(`knowledge.named.${name}`, { title: fact.title })}
      working={busy !== null}
      workingLabel={busy === `${action} ${fact.id}` ? t('saving') : undefined}
      offBecause={readOnlyId}
      onClick={onClick}
      data-move={action === 'up' || action === 'down' ? action : undefined}
    >
      {label}
    </ActionButton>
  );

  const card = (fact: Fact, actions: ReactNode) => {
    const href = fact.pageUrl === null ? undefined : httpsAddress(fact.pageUrl);
    return (
      <li
        key={fact.id}
        data-fact={fact.id}
        className="flex min-w-0 flex-col gap-2 rounded-xl border bg-card px-4 py-3.5 text-card-foreground"
      >
        <h3
          tabIndex={-1}
          data-slot="fact-title"
          dir="auto"
          className="m-0 text-base font-bold break-words outline-none focus-visible:underline"
        >
          {fact.title}
        </h3>
        <div className="flex flex-wrap gap-2">
          <Badge variant="secondary" data-slot="origin" className="font-semibold">
            {t(`knowledge.origin.${fact.origin}`)}
          </Badge>
          {fact.audience === 'internal' ? (
            <Badge variant="outline" data-slot="internal" className="font-semibold">
              {t('knowledge.internal')}
            </Badge>
          ) : null}
          {fact.edited ? (
            <Badge variant="outline" data-slot="edited" className="font-semibold">
              {t('knowledge.edited')}
            </Badge>
          ) : null}
          {fact.pinned ? (
            <Badge data-slot="pinned" className="font-semibold">
              {t('knowledge.pinned')}
            </Badge>
          ) : null}
          {fact.archived ? (
            <Badge variant="outline" data-slot="category" className="font-semibold">
              {t(CATEGORY_WORDS[fact.category])}
            </Badge>
          ) : null}
        </div>
        <p dir="auto" className="m-0 text-sm break-words whitespace-pre-wrap">
          {fact.content}
        </p>
        {fact.quote === null ? null : (
          <blockquote
            dir="auto"
            className="m-0 border-s-2 ps-2 text-[13px] break-words whitespace-pre-wrap text-muted-foreground"
          >
            {fact.quote}
          </blockquote>
        )}
        {fact.pageUrl === null ? null : (
          <p data-slot="page" className="m-0 text-[13px] break-all">
            {href === undefined ? (
              <span dir="ltr">{fact.pageUrl}</span>
            ) : (
              <a
                dir="ltr"
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline underline-offset-4"
              >
                {fact.pageUrl}
              </a>
            )}
          </p>
        )}
        <div className="flex flex-wrap gap-2">{actions}</div>
        <p
          role="status"
          data-slot="fact-said"
          className="m-0 text-[13px] text-destructive empty:absolute"
        >
          {note?.id === fact.id ? note.text : ''}
        </p>
      </li>
    );
  };

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div data-slot="always" className="flex flex-col gap-2">
        <p className="m-0 text-sm">{t('knowledge.always', { basics, max: MAX_ALWAYS })}</p>
        {always > MAX_ALWAYS ? (
          <Alert data-slot="over-limit">
            <AlertDescription>
              {t('knowledge.overAlways', { total: always, max: MAX_ALWAYS })}
            </AlertDescription>
          </Alert>
        ) : null}
      </div>
      <p data-slot="not-given" className="m-0 text-sm">
        {t('knowledge.notGiven')}
      </p>
      {readOnlyId ? <ReadOnlyNote id={readOnlyId} /> : null}
      <ActionButton
        className="self-start"
        data-slot="add"
        offBecause={readOnlyId}
        onClick={() => setForm({})}
      >
        {t('knowledge.add')}
      </ActionButton>
      <p role="status" data-slot="facts-said" className="m-0 text-sm empty:absolute">
        {said}
      </p>
      {active.length === 0 ? (
        <p data-slot="no-facts" className="m-0 text-sm font-semibold">
          {t('knowledge.empty')}
        </p>
      ) : null}
      {CATEGORIES.map((category) => {
        const list = inCategory(facts, category);
        return (
          <section
            key={category}
            data-category={category}
            aria-labelledby={`${id}-${category}`}
            className="flex flex-col gap-3"
          >
            <div className="flex flex-col gap-0.5">
              <h2
                id={`${id}-${category}`}
                tabIndex={-1}
                className="m-0 text-base font-bold outline-none"
              >
                {t(CATEGORY_WORDS[category])}
              </h2>
              <p data-slot="use" className="m-0 text-[13px] text-muted-foreground">
                {t(BASIC.includes(category) ? 'knowledge.basic' : 'knowledge.lookedUp')}
              </p>
            </div>
            {list.length === 0 ? (
              <p className="m-0 text-[13px] text-muted-foreground">{t('knowledge.noneHere')}</p>
            ) : (
              <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                {list.map((fact) => {
                  const group = movableGroup(list, fact);
                  const at = group.findIndex((f) => f.id === fact.id);
                  return card(
                    fact,
                    <>
                      {at > 0
                        ? button(fact, 'up', t('knowledge.up'), () => press(fact, 'up'))
                        : null}
                      {at < group.length - 1
                        ? button(fact, 'down', t('knowledge.down'), () => press(fact, 'down'))
                        : null}
                      {button(fact, 'edit', t('knowledge.edit'), () => setForm({ fact }))}
                      {button(
                        fact,
                        'pin',
                        t(fact.pinned ? 'knowledge.unpin' : 'knowledge.pin'),
                        () => void pin(fact),
                        fact.pinned ? 'unpin' : 'pin',
                      )}
                      {button(fact, 'archive', t('knowledge.archive'), () => void archive(fact))}
                    </>,
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
      {archived.length === 0 ? null : (
        <section aria-label={t('knowledge.archivedTitle')} className="flex flex-col gap-3">
          <ActionButton
            variant="outline"
            className="self-start"
            data-slot="show-archived"
            aria-expanded={archiveShown}
            onClick={() => setArchiveShown((shown) => !shown)}
          >
            {t(archiveShown ? 'knowledge.hideArchived' : 'knowledge.showArchived', {
              total: archived.length,
            })}
          </ActionButton>
          {archiveShown ? (
            <ul data-slot="archived" className="m-0 flex list-none flex-col gap-2.5 p-0">
              {archived.map((fact) =>
                card(
                  fact,
                  button(fact, 'restore', t('knowledge.restore'), () => void archive(fact)),
                ),
              )}
            </ul>
          ) : null}
        </section>
      )}
      {form === null ? null : (
        <FactForm
          fact={form.fact}
          readOnly={readOnly}
          onSaved={() => {
            // An older refusal ("try once more") does not outlive a save that went through.
            setNote(null);
            setSaid(t(form.fact === undefined ? 'knowledge.addedSaid' : 'knowledge.savedSaid'));
          }}
          onClose={() => setForm(null)}
        />
      )}
      <Dialog open={asked !== null} onOpenChange={(open) => (open ? null : setAsked(null))}>
        <DialogContent
          closeLabel={t('common:close')}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            // Answered with "Move": the move puts the focus itself once it is done.
            if (askedFrom.current?.isConnected) askedFrom.current.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {t('knowledge.mark.title', { title: question.current?.fact.title ?? '' })}
            </DialogTitle>
            <DialogDescription>
              {t('knowledge.mark.text', { count: question.current?.marks ?? 0 })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <ActionButton variant="outline" onClick={() => setAsked(null)}>
              {t('common:cancel')}
            </ActionButton>
            <ActionButton
              data-action="confirm-move"
              onClick={() => {
                if (asked === null) return;
                setAsked(null);
                void move(asked);
              }}
            >
              {t('knowledge.mark.move')}
            </ActionButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
