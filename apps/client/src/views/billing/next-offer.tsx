// The offer the company can go on with (TOF1S09c): what it holds and what changes, the question before
// it is taken, and making room where more people are here than it allows. Only the person who pays gets
// it (`nextOffer` of `billing.status`). Paying for a plan stays the main action of the page: this is the
// second. Nothing of an offer is written here; every number and name is the server's.
import { type LocalizedText, text, useTranslation } from '@erp/i18n';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  toast,
} from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { configQuery, errorCode, meQuery, queryClient } from '../../api';
import { ownWork } from '../../own-api';
import { billingStatusQuery } from './billing';
import type { BillingStatus } from './end-state';
import { missingLines } from './left-out';
import { MakeRoom } from './make-room';
import { type BillingProblem, offerProblem } from './problems';

export type NextOffer = NonNullable<BillingStatus['nextOffer']>;
type Held = Pick<NextOffer, 'limits' | 'kinds'>;

/** The answers that say by their code what the server did; any other one is a lost answer. */
const REFUSED = new Set(['VALIDATION', 'SEAT_LIMIT', 'FORBIDDEN', 'NOT_FOUND', 'RATE_LIMITED']);
const toTitle = () => document.getElementById('billing-title')?.focus();

/** The button or line that had the keyboard is gone from the page. */
const focusLost = () => {
  const active = document.activeElement;
  return !active?.isConnected || active === document.body;
};

/** What of the status an answer spoke about: once it moves, what was said of it is past. */
const stateSaid = (status: BillingStatus | undefined) =>
  JSON.stringify([
    status?.state,
    status?.subscribed,
    status?.pastDueSince,
    status?.seats.used,
    status?.nextOffer?.id,
    status?.nextOffer?.fits,
    status?.nextOffer?.from,
  ]);

/** What going on does at once, as a catalog key: it ends the offer that runs, or opens a shut workspace. */
type StartsNow = 'next.startsNow' | 'next.opens' | null;
const startsNowOf = (status: BillingStatus): StartsNow =>
  status.locked ? 'next.opens' : status.state === 'trialing' ? 'next.startsNow' : null;

const useWords = () => {
  const { t, i18n } = useTranslation('billing');
  return {
    t,
    lang: i18n.language,
    of: (map: LocalizedText | undefined) => (map ? text(map, i18n.language) : ''),
  };
};

/**
 * The names of the kinds of record an offer names, as the app of this company calls them. `all` is
 * false where it names one this person does not see: the app tells nobody of those.
 */
function useKindNames(kinds: readonly string[] | undefined): { names: string; all: boolean } {
  const { lang } = useWords();
  const wanted = kinds ?? [];
  // A locked workspace has no app to ask for: then it is only said that there are some.
  const me = useQuery(meQuery(), queryClient).data;
  const enabled = wanted.length > 0 && me !== undefined && !me.locked;
  const config = useQuery({ ...configQuery(), enabled }, queryClient).data;
  const types = config?.config.recordTypes ?? [];
  const names = wanted.flatMap((key) => {
    const type = types.find((one) => one.key === key);
    return type ? [text(type.pluralName, lang)] : [];
  });
  return {
    names: new Intl.ListFormat(lang, { type: 'conjunction' }).format(names),
    all: names.length === wanted.length,
  };
}

/** The numbers and the kinds of record of an offer, and what it leaves out. */
export function OfferHolds({
  offer,
  lacks,
}: {
  offer: Held;
  /** What it does not hold, in words (`missingLines`). */
  lacks: readonly string[];
}) {
  const { t } = useWords();
  const { names: kinds, all } = useKindNames(offer.kinds);
  return (
    <ul className="m-0 flex list-disc flex-col gap-1 ps-5" data-slot="offer-holds">
      {offer.limits.seats === null ? null : (
        <li>{t('signup.limitSeats', { count: offer.limits.seats })}</li>
      )}
      {offer.limits.records === null ? null : (
        <li>{t('signup.limitRecords', { count: offer.limits.records })}</li>
      )}
      {offer.kinds ? (
        <li>
          {kinds ? t(all ? 'next.kinds' : 'next.kindsSeen', { kinds }) : t('next.stopSomeKinds')}
        </li>
      ) : null}
      {lacks.length > 0 ? (
        <li>
          {t('signup.leftOut')}
          <ul className="list-disc ps-5 text-muted-foreground">
            {lacks.map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        </li>
      ) : null}
    </ul>
  );
}

/**
 * Before a subscription is ended (`offerAfterEnd`): that the company could go on with an offer afterwards, as things
 * stand now, with what it holds. It promises nothing and leads nowhere.
 */
export function AfterEnd({ offer, used }: { offer: NextOffer; used: number }) {
  const { t, of } = useWords();
  const me = useQuery(meQuery(), queryClient).data;
  const title = of(offer.title);
  const { seats } = offer.limits;
  return (
    <>
      {title ? t('end.next', { title }) : t('end.nextPlain')}
      <OfferHolds offer={offer} lacks={lacksOf(me?.features, offer, t)} />
      {!offer.fits && seats !== null
        ? `${t('next.tooMany', { used, limit: seats })} ${t('next.roomBefore')}`
        : null}
    </>
  );
}

/** What is there now and not in the offer, and what staff left out of it: a read-only workspace may have less now. */
const lacksOf = (
  features: readonly string[] | undefined,
  offer: NextOffer | undefined,
  t: Parameters<typeof missingLines>[2],
): string[] =>
  missingLines([...(features ?? []), ...(offer?.featuresOff ?? [])], offer?.features ?? [], t);

/** What is said of the numbers in the question: at most one line. */
function limitsLine(
  limits: NextOffer['limits'],
): { key: string; values: Record<string, number> } | null {
  const { seats, records } = limits;
  if (seats !== null && records !== null)
    return { key: 'next.stopBoth', values: { seats, records } };
  if (seats !== null) return { key: 'next.stopSeats', values: { seats } };
  return records === null ? null : { key: 'next.stopRecords', values: { records } };
}

/** The question, held as it was when it opened: that version is the one that is asked for. */
function TakeDialog({
  offer: asked,
  startsNow,
  loses,
  busy,
  onConfirm,
  onClose,
  onClosed,
}: {
  offer: NextOffer | undefined;
  /** What the press does at once (`startsNowOf`). */
  startsNow: StartsNow;
  /** The page names something that is there now and not in this offer. */
  loses: boolean;
  busy: boolean;
  onConfirm: (offer: NextOffer) => void;
  onClose: () => void;
  onClosed: () => void;
}) {
  const { t, of } = useWords();
  // It says what it said when it opened, while the page moves on and while it fades out.
  const last = useRef({ open: false, offer: asked, startsNow, loses });
  if (asked && !last.current.open) last.current = { open: true, offer: asked, startsNow, loses };
  if (!asked) last.current.open = false;
  const { offer } = last.current;
  const { names: kinds, all } = useKindNames(offer?.kinds);
  const title = of(offer?.title);
  const limits = offer ? limitsLine(offer.limits) : null;
  return (
    <Dialog open={asked !== undefined} onOpenChange={(open) => (open || busy ? null : onClose())}>
      <DialogContent
        showCloseButton={false}
        className="max-h-[90svh] overflow-y-auto rtl:translate-x-[50%]"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onClosed();
        }}
      >
        <DialogHeader>
          <DialogTitle>
            {title ? t('next.question', { title }) : t('next.questionPlain')}
          </DialogTitle>
          <DialogDescription>
            {t('next.free')}
            {last.current.startsNow ? (
              <span className="block">{t(last.current.startsNow)}</span>
            ) : null}
          </DialogDescription>
        </DialogHeader>
        <ul className="m-0 flex list-disc flex-col gap-1 ps-5 text-sm">
          <li data-point="stays">{t(last.current.loses ? 'next.staysWithout' : 'next.stays')}</li>
          {limits ? <li data-point="limits">{t(limits.key, limits.values)}</li> : null}
          {offer?.kinds ? (
            <li data-point="kinds">
              {kinds
                ? t(all ? 'next.stopKinds' : 'next.stopKindsSeen', { kinds })
                : t('next.stopSomeKinds')}
            </li>
          ) : null}
          <li data-point="plan">
            {t(
              offer?.features.includes('billing.self_service')
                ? 'next.planLater'
                : 'next.planWrite',
            )}
          </li>
        </ul>
        <p role="status" className="m-0 text-sm">
          {busy ? t('change.changing') : ''}
        </p>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            className="max-md:min-h-11 aria-disabled:opacity-50"
            aria-disabled={busy || undefined}
            onClick={() => (busy ? null : onClose())}
          >
            {t('page.cancel')}
          </Button>
          <Button
            type="button"
            className="h-auto whitespace-normal max-md:min-h-11 aria-disabled:opacity-50"
            aria-disabled={busy || undefined}
            onClick={() => (asked ? onConfirm(asked) : null)}
          >
            {title ? t('next.action', { title }) : t('next.actionPlain')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type Outcome =
  /** `said`: what was so when it was told (`stateSaid`), once that was read. */
  | { state: 'done'; title: string; said?: string }
  | { state: 'lost'; said?: string }
  | { state: 'refused'; problem: BillingProblem; said?: string };

/** `billing.takeOffer`: one call at a time, and whatever came of it the page is read anew. */
function useTakeOffer(plansKey: readonly string[]) {
  const { t, of } = useWords();
  // Of the person who opened the page: nothing is sent or kept once somebody else is signed in.
  const [work] = useState(ownWork);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>();
  /** Set in the same moment as the call, before the page is drawn again. */
  const sending = useRef(false);

  const readStatus = async () => {
    const { queryKey } = billingStatusQuery();
    try {
      await work.cache.cancelQueries({ queryKey });
      const now = await work.ask(() => work.api.billing.status());
      work.cache.setQueryData<BillingStatus>(queryKey, now);
    } catch {
      // The page asks again by itself within seconds.
      void work.cache.invalidateQueries({ queryKey });
    }
  };
  /** From here on what was told holds only while the status stays as it is now. */
  const holdTo = (told: Outcome) => {
    const said = stateSaid(work.cache.getQueryData<BillingStatus>(billingStatusQuery().queryKey));
    setOutcome((current) => (current === told ? { ...told, said } : current));
  };
  // Judged by what was read last, which a page that is drawn a moment later does not show yet.
  const clearIfPast = useCallback(
    (said: string) => {
      const now = work.cache.getQueryData<BillingStatus>(billingStatusQuery().queryKey);
      if (stateSaid(now) !== said) setOutcome(undefined);
    },
    [work],
  );
  /** What the shell and the page hold of the company: what it has, its plans, its app. */
  const readAll = async () => {
    const held = [meQuery().queryKey, configQuery().queryKey, plansKey, ['limits-status']];
    for (const queryKey of held) void work.cache.invalidateQueries({ queryKey });
    await readStatus();
  };

  const statusNow = () => work.cache.getQueryData<BillingStatus>(billingStatusQuery().queryKey);
  /**
   * `opens`: the workspace is shut, and the shell goes to its first page as soon as it is open, so this page cannot
   * say that it was done; the app does. This page says it too while the server still calls the workspace shut, which
   * it may for half a minute: nobody is to buy a plan because of that.
   */
  const take = async (offer: NextOffer, title: string, opens: boolean, answered: () => void) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setOutcome(undefined);
    const sayDone = () =>
      opens && work.cache.mine()
        ? toast.success(title ? t('next.done', { title }) : t('next.donePlain'))
        : null;
    try {
      await work.api.billing.takeOffer({ offerId: offer.id });
      sayDone();
      await readAll();
      answered();
      if (opens && statusNow()?.locked === false) return;
      const told: Outcome = { state: 'done', title };
      setOutcome(told);
      holdTo(told);
    } catch (error) {
      if (!work.cache.mine()) return;
      answered();
      const refused = REFUSED.has(errorCode(error) ?? '');
      const told: Outcome = refused
        ? { state: 'refused', problem: offerProblem(error) }
        : { state: 'lost' };
      setOutcome(told);
      // Without an answer it may have been taken: then the shell's own is read too, and asking again
      // does it once.
      await (refused ? readStatus() : readAll());
      const now = statusNow();
      // Only of that offer: something else may have been bought meanwhile.
      const on = now && !now.locked ? endlessOf(now) : null;
      if (!refused && on && of(on.title) === title) sayDone();
      holdTo(told);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  const clear = () => setOutcome(undefined);
  return { busy, outcome, take, readStatus, clear, clearIfPast };
}

/**
 * The part of the page; it stays while no offer follows, to say what came of the press that took one.
 */
export function NextOfferPart({
  status,
  plansKey,
}: {
  status: BillingStatus;
  /** Where the page keeps the plans: they are read anew with everything else. */
  plansKey: readonly string[];
}) {
  const { t, of, lang } = useWords();
  const me = useQuery(meQuery()).data;
  const call = useTakeOffer(plansKey);
  const [asked, setAsked] = useState<NextOffer>();
  const heading = useRef<HTMLHeadingElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const numbers = useRef<HTMLParagraphElement>(null);
  /** The keyboard was in this part: only then is it looked after here. */
  const worked = useRef(false);
  const offer = status.nextOffer;
  const { outcome, clearIfPast } = call;
  const fits = offer?.fits;

  // What was told of a state that has moved on since would be wrong now.
  const now = stateSaid(status);
  const said = outcome?.said;
  useEffect(() => {
    if (said !== undefined && said !== now) clearIfPast(said);
  }, [said, now, clearIfPast]);

  // Where the keyboard goes on. An answer, the next reading of the status and the end of the question
  // come in any order, and each can take away the button that had it.
  const done = outcome?.state === 'done';
  const toNext = (from: 'answer' | 'closed') => {
    // Who works elsewhere on the page keeps the keyboard.
    if (from === 'answer' && !focusLost()) return;
    if (done) toTitle();
    else {
      const to = button.current ?? numbers.current ?? heading.current;
      if (to) to.focus();
      else toTitle();
    }
  };
  const next = useRef(toNext);
  next.current = toNext;
  useEffect(() => {
    if (worked.current && !asked) next.current('answer');
  }, [outcome?.state, offer?.id, fits]);

  const title = of(offer?.title);
  const about = of(offer?.description);
  const loses = lacksOf(me?.features, offer, t);
  // Cancelled and still open: the day is told and nothing can be pressed before it.
  const from = offer?.from
    ? new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }).format(new Date(offer.from))
    : null;
  const startsNow = from ? null : startsNowOf(status);
  const refused = outcome?.state === 'refused' ? outcome.problem : undefined;
  // The part that makes room says the same two numbers, as they are now.
  const makesRoom = offer !== undefined && !offer.fits && offer.limits.seats !== null;

  return (
    <>
      {outcome?.state === 'done' ? (
        <p role="status" className="m-0 text-sm font-medium" data-slot="next-offer-said">
          {outcome.title ? t('next.done', { title: outcome.title }) : t('next.donePlain')}
        </p>
      ) : null}
      {outcome?.state === 'lost' ? (
        <p role="status" className="m-0 text-sm" data-slot="next-offer-said">
          {t(offer ? 'next.lostAgain' : 'end.lostRead')}
        </p>
      ) : null}
      {refused && !(refused.key === 'next.tooMany' && makesRoom) ? (
        <p role="alert" className="m-0 text-sm text-destructive" data-slot="next-offer-said">
          {t(refused.key, { ...refused.values })}
        </p>
      ) : null}
      {offer ? (
        <section
          aria-labelledby="billing-next-offer"
          className="flex min-w-0 flex-col items-start gap-2 break-words border-t pt-4 text-sm"
          data-slot="next-offer"
          onFocus={() => {
            worked.current = true;
          }}
          onBlur={(event) => {
            // To something outside on purpose; a button that is taken away leaves to nothing.
            const to = event.relatedTarget;
            if (to && !event.currentTarget.contains(to)) worked.current = false;
          }}
        >
          <h2
            ref={heading}
            id="billing-next-offer"
            tabIndex={-1}
            className="m-0 text-base font-semibold outline-none"
          >
            {title ? t('next.heading', { title }) : t('next.headingPlain')}
          </h2>
          {about ? <p className="m-0 text-muted-foreground">{about}</p> : null}
          <p className="m-0">
            {offer.days === undefined ? t('next.noEnd') : t('next.days', { count: offer.days })}{' '}
            {t('next.free')}
            {startsNow ? ` ${t(startsNow)}` : ''}
          </p>
          <OfferHolds offer={offer} lacks={loses} />
          {from ? (
            <>
              <p className="m-0 font-medium">{t('next.from', { date: from })}</p>
              {makesRoom ? (
                <p className="m-0">
                  {t('next.tooMany', { used: status.seats.used, limit: offer.limits.seats })}{' '}
                  {t('next.roomBefore')}
                </p>
              ) : null}
            </>
          ) : !makesRoom || offer.limits.seats === null ? (
            <Button
              ref={button}
              type="button"
              variant="outline"
              className="h-auto whitespace-normal text-start max-md:min-h-11"
              onClick={() => {
                call.clear();
                setAsked(offer);
              }}
            >
              {title ? t('next.action', { title }) : t('next.actionPlain')}
            </Button>
          ) : (
            <MakeRoom
              numbers={numbers}
              used={status.seats.used}
              limit={offer.limits.seats}
              mayManage={me?.grants?.manageMembers === true}
              userId={me?.user.id}
              onChanged={call.readStatus}
            />
          )}
        </section>
      ) : null}
      <TakeDialog
        offer={asked}
        startsNow={startsNow}
        loses={loses.length > 0}
        busy={call.busy}
        onClose={() => setAsked(undefined)}
        onConfirm={(taken) =>
          void call.take(taken, of(taken.title), status.locked, () => setAsked(undefined))
        }
        onClosed={() => next.current('closed')}
      />
    </>
  );
}

/** An offer without an end that is in force: not a trial, and nothing is due. */
export const endlessOf = (status: BillingStatus): NonNullable<BillingStatus['offer']> | null =>
  status.offer &&
  status.offer.days === undefined &&
  status.state === 'active' &&
  !status.pastDueSince
    ? status.offer
    : null;
