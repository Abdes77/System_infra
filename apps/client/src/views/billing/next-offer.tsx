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
} from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { configQuery, errorCode, meQuery, queryClient } from '../../api';
import { ownWork } from '../../own-api';
import { leftOutNames } from '../signup/offer-terms';
import { billingStatusQuery } from './billing';
import type { BillingStatus } from './end-state';
import { MakeRoom } from './make-room';
import { type BillingProblem, offerProblem } from './problems';

export type NextOffer = NonNullable<BillingStatus['nextOffer']>;
type Held = Pick<NextOffer, 'limits' | 'kinds'>;

/** The answers that say by their code what the server did; any other one is a lost answer. */
const REFUSED = new Set([
  'VALIDATION',
  'SEAT_LIMIT',
  'FORBIDDEN',
  'NOT_FOUND',
  'RATE_LIMITED',
  'SERVICE_UNAVAILABLE',
]);
const toTitle = () => document.getElementById('billing-title')?.focus();

const useWords = () => {
  const { t, i18n } = useTranslation('billing');
  return {
    t,
    lang: i18n.language,
    of: (map: LocalizedText | undefined) => (map ? text(map, i18n.language) : ''),
  };
};

/** The names of the kinds of record an offer names, as the app of this company calls them. */
function useKindNames(kinds: readonly string[] | undefined): string {
  const { lang } = useWords();
  const config = useQuery(configQuery(), queryClient).data;
  const types = config?.config.recordTypes ?? [];
  const names = (kinds ?? []).flatMap((key) => {
    const type = types.find((one) => one.key === key);
    return type ? [text(type.pluralName, lang)] : [];
  });
  return new Intl.ListFormat(lang, { type: 'conjunction' }).format(names);
}

/** The numbers and the kinds of record of an offer, and what it leaves out. */
export function OfferHolds({
  offer,
  leftOut,
}: {
  offer: Held;
  /** The feature keys it lacks; they are named, never shown. */
  leftOut: readonly string[];
}) {
  const { t } = useWords();
  const kinds = useKindNames(offer.kinds);
  const lacks = leftOutNames(leftOut, t);
  return (
    <ul className="m-0 flex list-disc flex-col gap-1 ps-5" data-slot="offer-holds">
      {offer.limits.seats === null ? null : (
        <li>{t('signup.limitSeats', { count: offer.limits.seats })}</li>
      )}
      {offer.limits.records === null ? null : (
        <li>{t('signup.limitRecords', { count: offer.limits.records })}</li>
      )}
      {offer.kinds ? <li>{kinds ? t('next.kinds', { kinds }) : t('signup.limitKinds')}</li> : null}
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
  busy,
  onConfirm,
  onClose,
  onClosed,
}: {
  offer: NextOffer | undefined;
  busy: boolean;
  onConfirm: (offer: NextOffer) => void;
  onClose: () => void;
  onClosed: () => void;
}) {
  const { t, of } = useWords();
  // While it fades out it says what it said.
  const last = useRef(asked);
  if (asked) last.current = asked;
  const offer = last.current;
  const kinds = useKindNames(offer?.kinds);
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
          <DialogDescription>{t('next.free')}</DialogDescription>
        </DialogHeader>
        <ul className="m-0 flex list-disc flex-col gap-1 ps-5 text-sm">
          <li data-point="stays">{t('next.stays')}</li>
          {limits ? <li data-point="limits">{t(limits.key, limits.values)}</li> : null}
          {offer?.kinds ? (
            <li data-point="kinds">
              {kinds ? t('next.stopKinds', { kinds }) : t('signup.limitKinds')}
            </li>
          ) : null}
          <li data-point="plan">{t('next.planLater')}</li>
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
  | { state: 'done'; title: string }
  | { state: 'lost' }
  | { state: 'refused'; problem: BillingProblem };

/** `billing.takeOffer`: one call at a time, and whatever came of it the page is read anew. */
function useTakeOffer(plansKey: readonly string[]) {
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
  /** What the shell and the page hold of the company: what it has, its plans, its app. */
  const readAll = async () => {
    const held = [meQuery().queryKey, configQuery().queryKey, plansKey, ['limits-status']];
    for (const queryKey of held) void work.cache.invalidateQueries({ queryKey });
    await readStatus();
  };

  const take = async (offer: NextOffer, title: string, answered: () => void) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setOutcome(undefined);
    try {
      await work.api.billing.takeOffer({ offerId: offer.id });
      await readAll();
      answered();
      setOutcome({ state: 'done', title });
    } catch (error) {
      if (!work.cache.mine()) return;
      answered();
      if (REFUSED.has(errorCode(error) ?? '')) {
        setOutcome({ state: 'refused', problem: offerProblem(error) });
        await readStatus();
      } else {
        // It may have been taken: what is so now is read, and asking again does it once.
        setOutcome({ state: 'lost' });
        await readAll();
      }
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  return { busy, outcome, take, readStatus, clear: () => setOutcome(undefined) };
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
  const { t, of } = useWords();
  const me = useQuery(meQuery()).data;
  const call = useTakeOffer(plansKey);
  const [asked, setAsked] = useState<NextOffer>();
  const heading = useRef<HTMLHeadingElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const offer = status.nextOffer;
  const { outcome } = call;

  // Where the focus goes once a question closed or a refusal is on the page.
  const refused = outcome?.state === 'refused' ? outcome.problem : undefined;
  useEffect(() => {
    if (!outcome) return;
    const active = document.activeElement;
    if (active?.isConnected && active !== document.body && outcome.state !== 'done') return;
    if (outcome.state !== 'done' && heading.current) heading.current.focus();
    else toTitle();
  }, [outcome]);
  // There is room now: whoever made it goes on with the button, which was not there before.
  const fits = offer?.fits;
  const fitted = useRef(fits);
  useEffect(() => {
    const before = fitted.current;
    fitted.current = fits;
    if (before === false && fits === true) button.current?.focus();
  }, [fits]);

  const title = of(offer?.title);
  const said = of(offer?.description);
  // Compared with now; that going on itself is over afterwards is no loss to tell.
  const loses = (me?.features ?? []).filter(
    (key) => !key.startsWith('billing.') && !(offer?.features ?? []).includes(key),
  );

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
      {refused ? (
        <p role="alert" className="m-0 text-sm text-destructive" data-slot="next-offer-said">
          {t(refused.key, { ...refused.values })}
        </p>
      ) : null}
      {offer ? (
        <section
          aria-labelledby="billing-next-offer"
          className="flex min-w-0 flex-col items-start gap-2 break-words border-t pt-4 text-sm"
          data-slot="next-offer"
        >
          <h2
            ref={heading}
            id="billing-next-offer"
            tabIndex={-1}
            className="m-0 text-base font-semibold outline-none"
          >
            {title ? t('next.heading', { title }) : t('next.headingPlain')}
          </h2>
          {said ? <p className="m-0 text-muted-foreground">{said}</p> : null}
          <p className="m-0">
            {offer.days === undefined ? t('next.noEnd') : t('next.days', { count: offer.days })}{' '}
            {t('next.free')}
          </p>
          <OfferHolds offer={offer} leftOut={loses} />
          {offer.fits || offer.limits.seats === null ? (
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
        busy={call.busy}
        onClose={() => setAsked(undefined)}
        onConfirm={(taken) => void call.take(taken, of(taken.title), () => setAsked(undefined))}
        onClosed={() => {
          const back = button.current ?? heading.current;
          if (back) back.focus();
          else toTitle();
        }}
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
