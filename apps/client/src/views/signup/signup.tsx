// `/signup` on `app.<domain>`: email and code, then workspace name, subdomain and seats; the
// visitor is then sent to Checkout. A failed payment comes back here with `?cancelled=1`.
// A link may name an offer, a plan and seats. Before any button that confirms, the terms of
// `signup.terms` are shown (`terms.ts`, `terms-section.tsx`); `start` is told what was seen. A
// trial without a card is confirmed with a code (`trial-code.tsx`). `?withoutOffer`: the trial of an
// offer with a price of its own was refused; `terms` and `start` are then asked without any offer.
// Where signing up is switched off a sentence says so instead of the form (`signup-off.tsx`).
import { newId } from '@erp/db/id';
import { LanguageSwitch, useTranslation } from '@erp/i18n';
import { AuthLayout, Button, Input, Label } from '@erp/ui';
import { useRouter } from '@tanstack/react-router';
import { type FormEvent, type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { api, emitAppEvent, forgetFetched, needsSecondFactor } from '../../api';
import { secondFactorTo } from '../../next-path';
import { goTo } from '../../outgoing';
import { showSwitch } from '../show-switch';
import { AccountForm } from './account-form';
import { type Asked, askedOf } from './asked';
import { TermsView } from './offer-terms';
import { useIdleWhenRestored } from './restored';
import {
  boundOf,
  forgetAsked,
  issuesOf,
  keepAsked,
  keptByAnother,
  type NextStep,
  nextStepOf,
  readAsked,
  signupHref,
  subdomainProblem,
  suggestSubdomain,
} from './rules';
import { SignedInAs } from './signed-in-as';
import { SignupOff, saysSignupOff } from './signup-off';
import { mayConfirm, seenOf, type Terms, useTerms } from './terms';
import { TermsSection } from './terms-section';
import { type Resent, TrialCode } from './trial-code';
import { type Account, mustSignIn, onOtherTabs, sessionAccount } from './who';

type Step = 'checking' | 'unreachable' | 'signin' | 'workspace';
/** What follows the workspace step when there is something to read or confirm first. */
type After = (Exclude<NextStep, { step: 'pay' }> & { shown: Terms }) | null;
type FieldName = 'name' | 'subdomain' | 'seats';
type Problem =
  | 'generic'
  | 'nameRequired'
  | 'subdomainInvalid'
  | 'subdomainReserved'
  | 'subdomainTaken'
  | 'seatsInvalid'
  | 'seatsTooFew'
  | 'seatsTooMany'
  | 'seatsOfOffer'
  | 'tooManyCodes'
  | 'tooManyTries'
  | 'tooManyUnfinished'
  | 'selfSignupOff'
  | 'userChanged'
  | 'signedOut'
  | 'planRefused'
  | 'planRefusedOffer'
  | 'planNeedsOffer'
  | 'standardUnavailable'
  | 'planUnpayable'
  | 'termsChanged'
  | null;

const ISSUE_PROBLEMS: Record<string, Problem> = {
  'workspaceName:required': 'nameRequired',
  'workspaceName:too_long': 'nameRequired',
  'subdomain:invalid': 'subdomainInvalid',
  'subdomain:reserved': 'subdomainReserved',
  'subdomain:taken': 'subdomainTaken',
  'seats:out_of_range': 'seatsInvalid',
  'seats:too_few': 'seatsTooFew',
  'seats:too_many': 'seatsTooMany',
  'seats:offer_seats': 'seatsOfOffer',
  'planKey:standard_unavailable': 'standardUnavailable',
  'email:too_many_codes': 'tooManyCodes',
  'signup:too_many_tries': 'tooManyTries',
  'signup:too_many_unfinished': 'tooManyUnfinished',
  'signup:self_signup_off': 'selfSignupOff',
  'seen:terms_changed': 'termsChanged',
};

/** The field a refusal belongs to; the others are said above the button. */
const FIELD_OF: Partial<Record<NonNullable<Problem>, FieldName>> = {
  nameRequired: 'name',
  subdomainInvalid: 'subdomain',
  subdomainReserved: 'subdomain',
  subdomainTaken: 'subdomain',
  seatsInvalid: 'seats',
  seatsTooFew: 'seats',
  seatsTooMany: 'seats',
  seatsOfOffer: 'seats',
};

/** The refusals of seats whose text names a number. */
const BOUNDED: readonly Problem[] = ['seatsTooFew', 'seatsTooMany', 'seatsOfOffer'];

/** What `start` refused, and for seats the bound of the plan, which the text names. */
type Refusal = { found: NonNullable<Problem>; limit?: string };

/** Another tab has signed somebody else in: nothing of the user before is sent or shown. */
class UserChanged extends Error {}

/** Nobody is signed in any more: the visitor signs in on this page, and the entries stay. */
class SignedOut extends Error {}

/** `offerAsked`: a code was sent; `refused`: nothing was asked of an offer, because it was refused. */
function refusalOfStart(
  error: unknown,
  planAsked: boolean,
  offerAsked: boolean | 'refused',
): Refusal {
  if (error instanceof UserChanged) return { found: 'userChanged' };
  if (error instanceof SignedOut) return { found: 'signedOut' };
  const issue = issuesOf(error)[0];
  if (!issue) return { found: 'generic' };
  const found = ISSUE_PROBLEMS[`${issue.path}:${issue.code}`];
  if (found && BOUNDED.includes(found)) {
    const limit = boundOf(issue);
    return limit === null ? { found: 'generic' } : { found, limit };
  }
  if (found) return { found };
  if (issue.path !== 'planKey') return { found: 'generic' };
  if (!planAsked) return { found: 'planUnpayable' };
  if (issue.code !== 'unknown' || offerAsked === false) return { found: 'planRefused' };
  // A plan that is not public was opened by the offer alone. Else the answer does not say that the code
  // is wrong: the visitor may look at it again.
  return { found: offerAsked === 'refused' ? 'planNeedsOffer' : 'planRefusedOffer' };
}

/**
 * Whether a session exists. The answer comes from a plain request: a visitor who is not signed in
 * is expected here, and the API client would send them to `/login` for it. Null: no answer that
 * says it. A 403 is a session that must sign in again (`SIGNIN_REQUIRED`), so it is none here; one
 * that lacks only its second factor is `'second-factor'`: signing in here again would end the same.
 */
async function signedIn(): Promise<boolean | 'second-factor' | null> {
  try {
    const res = await fetch('/api/rpc/tenants/mine', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-build-id': __BUILD_ID__ },
      body: JSON.stringify({ json: {} }),
    });
    if (res.ok) return true;
    // The build check: this page is too old, and only the refresh prompt helps.
    if (res.status === 409) emitAppEvent('refresh-required');
    if (res.status === 403) {
      // The answer of the API as it is sent, without its client: the error stands under `json`.
      const read = async () => (await res.json()) as { json?: unknown } | null;
      const answer = await read().catch(() => null);
      return needsSecondFactor(answer?.json) ? 'second-factor' : false;
    }
    return res.status === 401 ? false : null;
  } catch {
    return null;
  }
}

/**
 * Whether signing up is switched off here. `signup.status` says so to anybody signed in before it
 * looks at the id, so it is asked with one that no signup has: "not found" is the answer while it is
 * on. Any other failure says nothing of it, and `start` answers for itself.
 */
async function askSignupOff(): Promise<boolean> {
  try {
    await api.signup.status({ signupId: newId() });
    return false;
  } catch (error) {
    return saysSignupOff(error);
  }
}

export function SignupPage({
  cancelled,
  asked,
  onVerified,
}: {
  cancelled: boolean;
  /** What the address names. */
  asked: Asked;
  /** The code of a trial was right: on to `/signup/done`. */
  onVerified: (signupId: string) => void;
}) {
  const { t } = useTranslation(['billing', 'auth']);
  const router = useRouter();
  // The server's way back from payment names none of them: then what this user kept counts. So it does
  // after an offer that was refused, which is all that the address says then.
  const named = Object.keys(asked).some((key) => key !== 'withoutOffer');
  const [link, setLink] = useState<Asked>(asked);
  const { withoutOffer } = link;
  const [step, setStep] = useState<Step>('checking');
  const [name, setName] = useState('');
  const [subdomain, setSubdomain] = useState('');
  const [subdomainEdited, setSubdomainEdited] = useState(false);
  const [seats, setSeats] = useState(String(link.seats ?? 1));
  const [offer, setOffer] = useState(link.offer ?? '');
  const [plan, setPlan] = useState(link.plan);
  const [after, setAfter] = useState<After>(null);
  /** Whether signing up is on here: asked once, when the workspace step first opens. */
  const [signup, setSignup] = useState<'unasked' | 'on' | 'off'>('unasked');
  const asking = useRef(false);
  const [problem, setProblem] = useState<Problem>(null);
  const [limit, setLimit] = useState<string>();
  const [busy, setBusy] = useState(false);
  useIdleWhenRestored(setBusy);
  /** `start` found other terms than those shown: said until the visitor decides again. */
  const [changed, setChanged] = useState(false);
  const termsSection = useRef<HTMLElement>(null);
  /** The new terms take the focus once, when they are there. */
  const focusTerms = useRef(false);
  const seatCount = Number(seats);
  const wantedOffer = offer.trim();
  const read = useTerms(
    Number.isInteger(seatCount) && seatCount >= 1
      ? {
          ...(plan ? { planKey: plan } : {}),
          ...(wantedOffer ? { offer: wantedOffer } : {}),
          ...(withoutOffer ? { withoutOffer } : {}),
          seats: seatCount,
        }
      : null,
    step === 'workspace' && signup === 'on' && !after,
  );
  const { terms, reset: resetTerms } = read;
  const offerAsked = withoutOffer ? 'refused' : wantedOffer !== '';
  const readRefusal =
    read.error === undefined ? null : refusalOfStart(read.error, plan !== undefined, offerAsked);
  const fields = {
    name: useRef<HTMLInputElement>(null),
    subdomain: useRef<HTMLInputElement>(null),
    seats: useRef<HTMLInputElement>(null),
  };
  const submit = useRef<HTMLButtonElement>(null);
  /** Where a sign-in in two steps comes back to: this page, with what its address names. */
  const here = signupHref(asked, cancelled);
  const reading = useRef<HTMLDivElement>(null);
  const offText = useRef<HTMLParagraphElement>(null);
  const returning = useRef(false);
  /** What takes the focus when the form is back: its button, or the field that was refused. */
  const returnTo = useRef<RefObject<HTMLElement | null>>(submit);

  /** Whose form this is: the user who was signed in when the workspace step opened. */
  const owner = useRef<string>(undefined);
  /** The address of that user, as the session names it: read before anything is paid. */
  const [email, setEmail] = useState<string | null>(null);
  /** Signed out by the button on this page: the focus goes into the sign-in. */
  const [left, setLeft] = useState(false);
  /** The newest question who is signed in: an answer to an older one says nothing any more. */
  const question = useRef(0);
  /** What the address names now; the callbacks below stay the same when it is drawn again. */
  const address = useRef(asked);
  const way = useRef(here);
  useEffect(() => {
    address.current = asked;
    way.current = here;
  });

  const fill = useCallback((values: Asked) => {
    setLink(values);
    setOffer(values.offer ?? '');
    setPlan(values.plan);
    setSeats(String(values.seats ?? 1));
  }, []);

  /**
   * The form for `user`, or for nobody yet, instead of the one before: of theirs nothing stays, the
   * address does. Not an offer that was refused: that was to the one before, and the next one may have it.
   */
  const handOver = useCallback(
    (user: Account | undefined) => {
      owner.current = user?.id;
      setEmail(user?.email ?? null);
      question.current += 1;
      forgetAsked();
      const { withoutOffer: refused, ...others } = address.current;
      if (refused) {
        address.current = others;
        router.history.replace(signupHref(others, false));
      }
      fill(others);
      setName('');
      setSubdomain('');
      setSubdomainEdited(false);
      setAfter(null);
      setChanged(false);
      resetTerms();
    },
    [fill, resetTerms, router],
  );

  /**
   * Opens the workspace step for `user`; without knowing who it is, only "Try again". Who signs in
   * again in the middle of the form finds the entries, anybody else an empty form.
   */
  const enter = useCallback(
    (user: Account | null | undefined) => {
      if (!user) return setStep('unreachable');
      if (owner.current === undefined && keptByAnother(user.id)) {
        handOver(user);
      } else if (owner.current === undefined) {
        owner.current = user.id;
        setEmail(user.email);
        if (!named) fill(askedOf({ ...readAsked(user.id), ...address.current }));
      } else if (owner.current !== user.id) {
        handOver(user);
        setProblem('userChanged');
      }
      setStep('workspace');
    },
    [named, fill, handOver],
  );

  // A visitor who is signed in already goes straight to the workspace step.
  const check = useCallback(() => {
    setStep('checking');
    // Neither rejects: a failed request is "nobody can say".
    void Promise.all([signedIn(), sessionAccount()]).then(([yes, user]) => {
      if (yes === 'second-factor') return router.history.replace(secondFactorTo(way.current));
      if (yes) return enter(user);
      // Nobody is signed in: a copy kept in this tab is not shown. It stays until somebody is, for
      // the session of the one who paid may have ended meanwhile; `readAsked` gives it to nobody else.
      setStep(yes === null ? 'unreachable' : 'signin');
    });
  }, [enter, router]);
  useEffect(check, [check]);

  /** Asks who is signed in, for what the other tabs tell; `left`: one of them told of a sign-out. */
  const told = useRef((_left: boolean) => {});
  // Somebody comes back to this tab, the browser shows the page again as it was left, or another
  // tab tells of a sign-in or a sign-out: when another user signed in meanwhile, the entries, terms
  // and payment page before are not theirs; and when nobody is signed in any more, the terms and the
  // code step ask for the sign-in.
  useEffect(() => {
    const ask = async (left: boolean) => {
      if (owner.current === undefined) return;
      question.current += 1;
      const mine = question.current;
      const user = await sessionAccount();
      if (user === undefined || mine !== question.current) return;
      if (user === null) {
        // A sign-out in another tab: as by the button here, nothing stays.
        if (left) return signedOutHere();
        // The session only ended: past the form, no address, payment or code field of the one
        // before stays. What they typed does, for them alone (`enter`). The form itself stays open,
        // without the address: it leads to no payment, and sending it asks who is signed in.
        if (step !== 'workspace') return;
        return after ? refuse('signedOut') : setEmail(null);
      }
      if (user.id !== owner.current) return enter(user);
      // Signed in again in another tab, while this one asks for it: the form is back.
      if (step === 'workspace') return setEmail(user.email);
      setProblem(null);
      setStep('workspace');
    };
    const look = () => {
      if (document.visibilityState === 'visible') void ask(false);
    };
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) look();
    };
    // The sign-in step shows nobody, and somebody may be typing there: it waits until it is looked
    // at again. A tab that is not looked at asks too: it would show the one before when it is.
    told.current = (left) => void (step === 'workspace' && ask(left));
    document.addEventListener('visibilitychange', look);
    window.addEventListener('pageshow', restored);
    return () => {
      document.removeEventListener('visibilitychange', look);
      window.removeEventListener('pageshow', restored);
    };
  });
  useEffect(() => onOtherTabs((left) => told.current(left)), []);

  useEffect(() => {
    if (step !== 'workspace' || asking.current) return;
    asking.current = true;
    // A refusal of `start` that came first stays.
    void askSignupOff().then((off) =>
      setSignup((now) => (now === 'unasked' ? (off ? 'off' : 'on') : now)),
    );
  }, [step]);

  // The focus follows: to the terms or the message when they appear, back to the button after, and
  // into the form when the visitor signed in on this page.
  const afterStep = after?.step;
  useEffect(() => {
    if (step !== 'workspace' || signup === 'unasked') return;
    if (signup === 'off') {
      // Not at a first opening, which moves nothing.
      if (returning.current) offText.current?.focus();
      returning.current = false;
    } else if (afterStep) {
      returning.current = true;
      reading.current?.focus();
    } else if (returning.current) {
      returning.current = false;
      returnTo.current.current?.focus();
      returnTo.current = submit;
    }
  }, [step, signup, afterStep]);

  // The button is disabled while `start` runs, which drops its focus: a refusal gives it back.
  useEffect(() => {
    if (problem && !busy && document.activeElement === document.body) {
      submit.current?.focus();
    }
  }, [problem, busy]);

  /** Switched off since the form opened: nothing of it can be sent any more. */
  const turnOff = useCallback(() => {
    returning.current = true;
    setProblem(null);
    setAfter(null);
    setSignup('off');
  }, []);

  // A session that ended or lacks its second factor shows itself at this question first, and so
  // does a sign-up that was switched off.
  useEffect(() => {
    if (read.error === undefined) return;
    if (needsSecondFactor(read.error)) router.history.replace(secondFactorTo(way.current));
    else if (saysSignupOff(read.error)) turnOff();
    else if (mustSignIn(read.error)) {
      setProblem('signedOut');
      setStep('signin');
    }
  }, [read.error, router, turnOff]);

  // New terms after a refusal take the focus, so they are read before the next decision; so does
  // the message that they could not be read, for the button lost the focus while `start` ran.
  const answered = terms !== undefined || read.error !== undefined;
  const changedTerms = changed && answered && !busy && step === 'workspace' && !after;
  useEffect(() => {
    if (!changedTerms || !focusTerms.current) return;
    focusTerms.current = false;
    termsSection.current?.focus();
  }, [changedTerms]);

  const liveProblem = subdomain === '' ? null : subdomainProblem(subdomain);

  /** The visitor signed in on this page: the form is theirs, or it is who it was before. */
  async function signedInHere() {
    // The kept copy stays: `readAsked` gives it to nobody but the user it names.
    forgetFetched();
    returning.current = true;
    returnTo.current = fields.name;
    setProblem(null);
    const [yes, user] = await Promise.all([signedIn(), sessionAccount()]);
    if (yes === 'second-factor') return router.history.replace(secondFactorTo(here));
    // What the address named stays in the form: from here on it is this user's.
    enter(user);
  }

  /** Signed out by the button: another one may be next, so nothing of the form stays. */
  function signedOutHere() {
    handOver(undefined);
    setProblem(null);
    setLeft(true);
    setStep('signin');
  }

  function refuse(found: NonNullable<Problem>, bound?: string) {
    if (found === 'selfSignupOff') return turnOff();
    if (found === 'termsChanged') {
      setProblem(null);
      setChanged(true);
      focusTerms.current = true;
      read.reload();
      return;
    }
    setProblem(found);
    setLimit(bound);
    if (found === 'signedOut') setStep('signin');
    const field = FIELD_OF[found];
    if (field) fields[field].current?.focus();
  }

  const refusalOf = (error: unknown) => refusalOfStart(error, plan !== undefined, offerAsked);

  /**
   * Calls `start` with the entries of the form; throws what the server refuses, `UserChanged` when
   * the form was filled in by another user than the one signed in now (theirs starts empty), and
   * `SignedOut` when nobody is.
   */
  async function start(shown: Terms): Promise<NextStep> {
    const seatCount = Number(seats);
    const wanted = offer.trim();
    /** Whose entries these are; `owner` may be somebody else's by the time of an answer. */
    const mine = owner.current;
    const user = await sessionAccount();
    if (user === undefined) throw new Error('signup: no answer about the session');
    // The form has changed hands while the answer was awaited: whatever it says, it is too old.
    if (mine === undefined || owner.current !== mine) throw new UserChanged();
    if (user !== null && user.id !== mine) {
      handOver(user);
      throw new UserChanged();
    }
    keepAsked(mine, {
      ...(wanted ? { offer: wanted } : {}),
      ...(plan ? { plan } : {}),
      ...(withoutOffer ? { withoutOffer } : {}),
      seats: seatCount,
    });
    if (user === null) throw new SignedOut();
    const answer = await api.signup
      .start({
        workspaceName: name.trim(),
        subdomain,
        seats: seatCount,
        ...(wanted ? { offer: wanted } : {}),
        ...(plan ? { planKey: plan } : {}),
        ...(withoutOffer ? { withoutOffer } : {}),
        seen: seenOf(shown),
      })
      .catch((error: unknown) => {
        // What was refused are the entries of the one before.
        if (owner.current !== mine) throw new UserChanged();
        // Signed in, but not with the second factor that is asked for: signing in here again would
        // end at the same refusal.
        if (needsSecondFactor(error)) router.history.replace(secondFactorTo(here));
        throw mustSignIn(error) ? new SignedOut() : error;
      });
    if (owner.current !== mine) throw new UserChanged();
    // An offer that was shown and is not given any more is gone, also without a code.
    const next = nextStepOf(answer, wanted !== '' || shown.offer !== null);
    if (!next) throw new Error('signup: unexpected answer');
    return next;
  }

  /** To the payment page; an address the browser is not sent to is an answer that fits no way. */
  function leaveFor(checkoutUrl: string) {
    if (!goTo(checkoutUrl)) throw new Error('signup: refused address');
  }

  async function submitWorkspace(event: FormEvent) {
    event.preventDefault();
    if (name.trim() === '') return refuse('nameRequired');
    const local = subdomainProblem(subdomain);
    if (local) return refuse(local === 'invalid' ? 'subdomainInvalid' : 'subdomainReserved');
    if (!Number.isInteger(seatCount) || seatCount < 1) return refuse('seatsInvalid');
    // Only on terms that are on the screen and belong to these entries.
    if (!terms || !mayConfirm(terms)) return read.askNow();
    setBusy(true);
    setProblem(null);
    setChanged(false);
    try {
      const next = await start(terms);
      if (next.step === 'pay') return leaveFor(next.checkoutUrl);
      setAfter({ ...next, shown: terms });
    } catch (error) {
      const refusal = refusalOf(error);
      refuse(refusal.found, refusal.limit);
    }
    setBusy(false);
  }

  async function resend(shown: Terms): Promise<Resent> {
    try {
      const next = await start(shown);
      if (next.step === 'pay') {
        leaveFor(next.checkoutUrl);
        return 'left';
      }
      setAfter({ ...next, shown });
      return next.step === 'terms-code' ? 'sent' : 'left';
    } catch (error) {
      const { found, limit: bound } = refusalOf(error);
      if (found === 'tooManyCodes' || found === 'tooManyTries') return found;
      if (found === 'generic') return found;
      // A refusal of an entry is shown where the entry can be changed.
      const field = FIELD_OF[found];
      if (field) returnTo.current = fields[field];
      setAfter(null);
      refuse(found, bound);
      return 'left';
    }
  }

  // What `start` refused comes first; else what `terms` refused, with the same texts.
  const shownProblem = problem ?? readRefusal?.found ?? null;
  const shownLimit = problem ? limit : readRefusal?.limit;
  const formProblem = problem && !FIELD_OF[problem] ? problem : null;
  const message = formProblem ? (
    <p role="alert" className="text-sm text-destructive">
      {t(`billing:signup.${formProblem}`)}
    </p>
  ) : null;
  const fieldMessage = (field: FieldName) =>
    shownProblem && FIELD_OF[shownProblem] === field ? (
      <p id={`${field}-error`} role="alert" className="text-sm text-destructive">
        {t(`billing:signup.${shownProblem}`, { limit: shownLimit })}
      </p>
    ) : null;
  const invalid = (field: FieldName) => shownProblem !== null && FIELD_OF[shownProblem] === field;
  // The other refusals of `terms` are said where the terms would stand.
  const sectionProblem =
    readRefusal && !FIELD_OF[readRefusal.found] && readRefusal.found !== 'signedOut'
      ? readRefusal.found
      : null;
  const planRefused = [problem, sectionProblem].some(
    (found) => found === 'planRefused' || found === 'planRefusedOffer',
  );
  const validSeats = Number.isInteger(seatCount) && seatCount >= 1;
  /** Not available while there is nothing to agree to; entries that are refused here still are. */
  const unavailable = validSeats && (terms === undefined || !mayConfirm(terms));
  // With a code, or before a mailed code, it is not said that a payment page follows.
  const codeFollows = terms?.offer != null && !terms.offer.cardRequired;
  const loading = (
    <p role="status" className="text-sm text-muted-foreground">
      {t('billing:signup.loading')}
    </p>
  );

  function content() {
    if (step === 'checking') return loading;
    if (step === 'unreachable') {
      return (
        <div className="flex flex-col gap-4">
          <p role="alert" className="text-sm text-destructive">
            {t('billing:signup.loadFailed')}
          </p>
          <Button type="button" className="max-md:h-11" onClick={check}>
            {t('billing:signup.tryAgain')}
          </Button>
        </div>
      );
    }
    if (step === 'workspace' && signup === 'unasked') return loading;
    if (step === 'workspace' && signup === 'off') return <SignupOff textRef={offText} />;
    if (step === 'workspace' && after) {
      if (after.step === 'terms-code') {
        return (
          <TrialCode
            days={after.days}
            terms={after.shown}
            signupId={after.signupId}
            onVerified={onVerified}
            onResend={() => resend(after.shown)}
            onBack={() => setAfter(null)}
            onSignedOut={() => refuse('signedOut')}
            onSignupOff={turnOff}
          />
        );
      }
      const { checkoutUrl, shown } = after;
      return (
        <div className="flex flex-col gap-4">
          {/* Takes the focus when it appears, so a screen reader reads it. */}
          <div ref={reading} tabIndex={-1} className="flex flex-col gap-4 rounded-sm">
            {after.step === 'terms-card' ? (
              <TermsView id="trial-terms" terms={shown} trial={{ days: after.days, card: true }} />
            ) : (
              <>
                <p role="alert" className="text-sm text-destructive">
                  {t('billing:signup.offerGone')}
                </p>
                {/* What is paid without the offer; with no price read, that the next page says it. */}
                {shown.price ? (
                  <TermsView
                    id="signup-terms-without"
                    terms={{ ...shown, offer: null, after: null }}
                  />
                ) : (
                  <p className="text-sm">{t('billing:signup.trialRefused')}</p>
                )}
              </>
            )}
          </div>
          <Button
            type="button"
            className="max-md:h-11"
            onClick={() => {
              if (goTo(checkoutUrl)) return;
              // The entries can be sent again there, for another payment page.
              setAfter(null);
              refuse('generic');
            }}
          >
            {t(
              after.step === 'terms-card'
                ? 'billing:signup.continueToPayment'
                : 'billing:signup.continueWithoutOffer',
            )}
          </Button>
          <Button
            type="button"
            variant="link"
            className="max-md:h-11"
            onClick={() => setAfter(null)}
          >
            {t('billing:signup.changeEntries')}
          </Button>
          <LanguageSwitch appEnv={showSwitch} />
        </div>
      );
    }
    if (step === 'workspace') return workspaceForm();
    return (
      <AccountForm
        notice={problem === 'signedOut' ? t('billing:signup.signedOut') : undefined}
        takesFocus={problem === 'signedOut' || left}
        here={here}
        onSignedIn={signedInHere}
      />
    );
  }

  function workspaceForm() {
    return (
      <form onSubmit={submitWorkspace} className="flex flex-col gap-4">
        <fieldset className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="workspace-name">{t('billing:signup.workspaceName')}</Label>
            <Input
              id="workspace-name"
              ref={fields.name}
              className="max-md:h-11"
              required
              value={name}
              aria-invalid={invalid('name')}
              aria-describedby={invalid('name') ? 'name-error' : undefined}
              onChange={(e) => {
                setName(e.target.value);
                if (!subdomainEdited) setSubdomain(suggestSubdomain(e.target.value));
              }}
            />
            {fieldMessage('name')}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="subdomain">{t('billing:signup.subdomain')}</Label>
            <Input
              id="subdomain"
              ref={fields.subdomain}
              className="max-md:h-11"
              required
              autoCapitalize="none"
              spellCheck={false}
              value={subdomain}
              aria-invalid={liveProblem !== null || invalid('subdomain')}
              aria-describedby={
                invalid('subdomain') ? 'subdomain-error subdomain-note' : 'subdomain-note'
              }
              onChange={(e) => {
                setSubdomainEdited(true);
                setSubdomain(e.target.value.toLowerCase());
              }}
            />
            <p
              id="subdomain-note"
              role="status"
              className={`text-sm ${liveProblem ? 'text-destructive' : 'text-muted-foreground'}`}
            >
              {subdomain === ''
                ? t('billing:signup.subdomainHint')
                : liveProblem === 'invalid'
                  ? t('billing:signup.subdomainInvalid')
                  : liveProblem === 'reserved'
                    ? t('billing:signup.subdomainReserved')
                    : t('billing:signup.subdomainOk', { subdomain })}
            </p>
            {fieldMessage('subdomain')}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="seats">{t('billing:signup.seats')}</Label>
            <Input
              id="seats"
              ref={fields.seats}
              className="max-md:h-11"
              type="number"
              min={1}
              step={1}
              required
              value={seats}
              // Not while `start` runs: a new code is asked for with the seats of the terms shown.
              readOnly={busy}
              aria-invalid={invalid('seats')}
              aria-describedby={invalid('seats') ? 'seats-error' : undefined}
              onChange={(e) => {
                setSeats(e.target.value);
                setChanged(false);
              }}
              onBlur={read.askNow}
            />
            {fieldMessage('seats')}
          </div>
          {link.offer ? (
            <div className="flex flex-col gap-2">
              <Label htmlFor="offer">{t('billing:signup.offer')}</Label>
              <Input
                id="offer"
                className="max-md:h-11"
                maxLength={40}
                autoCapitalize="none"
                spellCheck={false}
                value={offer}
                // Not while `start` runs: nothing typed now would be sent, and the field of the
                // mailed code, whose name also holds "code", comes next.
                readOnly={busy}
                onChange={(e) => {
                  setOffer(e.target.value);
                  setChanged(false);
                  if (e.target.value.trim() === '') forgetAsked();
                }}
                onBlur={read.askNow}
              />
            </div>
          ) : null}
        </fieldset>
        <TermsSection
          ref={termsSection}
          terms={terms}
          problem={sectionProblem}
          waiting={validSeats && terms === undefined && read.error === undefined}
          invalidSeats={!validSeats}
          changed={changed}
          onRetry={() => {
            // The button goes away while they are read: the focus stays in the section.
            termsSection.current?.focus();
            read.reload();
          }}
        />
        {message}
        {planRefused ? (
          <Button
            type="button"
            variant="outline"
            className="max-md:h-11"
            onClick={() => {
              setPlan(undefined);
              setChanged(false);
              setProblem(null);
              submit.current?.focus();
            }}
          >
            {t('billing:signup.useStandardPlan')}
          </Button>
        ) : null}
        {/* `aria-disabled` while the terms are read: the button keeps its place for the keyboard. */}
        <Button
          type="submit"
          ref={submit}
          className="aria-disabled:opacity-50 max-md:h-11"
          disabled={busy}
          aria-disabled={unavailable || undefined}
          aria-describedby={
            unavailable ? (invalid('seats') ? 'seats-error' : 'signup-terms') : undefined
          }
        >
          {/* With a code the server says next whether anything is paid. */}
          {t(
            wantedOffer !== '' || codeFollows
              ? 'billing:signup.verify'
              : 'billing:signup.continueToPayment',
          )}
        </Button>
        <LanguageSwitch appEnv={showSwitch} />
      </form>
    );
  }

  return (
    // The language switch is a plain select: at phone width it gets the 44 px of the other controls.
    <main className="max-md:[&_select]:min-h-11">
      <AuthLayout title={t('billing:signup.title')}>
        {step === 'workspace' && email !== null ? (
          <div className="mb-4">
            <SignedInAs email={email} onSignedOut={signedOutHere} />
          </div>
        ) : null}
        {cancelled && step === 'workspace' && signup === 'on' && !after ? (
          <p role="alert" className="mb-4 text-sm text-destructive">
            {t('billing:signup.paymentFailed')}
          </p>
        ) : null}
        {/* Not beside a plan that only the offer opened: there is no going on without it. */}
        {withoutOffer &&
        step === 'workspace' &&
        signup === 'on' &&
        !after &&
        ![problem, sectionProblem].includes('planNeedsOffer') ? (
          <p role="alert" className="mb-4 text-sm text-destructive">
            {t('billing:signup.offerGone')}
          </p>
        ) : null}
        {content()}
      </AuthLayout>
    </main>
  );
}
