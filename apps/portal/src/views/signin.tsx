// The sign-in page (QU23.7 to QU23.10): the address, then the code of the email. Beside the form it
// says what stands before it: somebody else is signed in than the invitation is for, or it is not
// known whether the last person's session ended (`left` in the address). While `left` stands there
// the page asks no `portal.me` and never leads on by itself.
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, AlertTitle, AuthLayout, Button, Checkbox, Label } from '@erp/ui';
import { useLocation, useRouter, useSearch } from '@tanstack/react-router';
import { type FormEvent, type RefObject, useEffect, useId, useRef, useState } from 'react';
import { queryClient } from '../api';
import { TextField } from '../field';
import { PortalHead } from '../head';
import { safeNext } from '../next';
import { loadPages } from '../page-data';
import { usePortal } from '../portal';
import {
  endedHere,
  enterSession,
  leaving,
  meQuery,
  type Person,
  signOut,
  useDropped,
  useSignOutState,
} from '../session';
import { type SignInRefusal, startSignIn, verifyCode } from '../signin-api';

/** The longest address the server takes (`PORTAL_EMAIL_MAX`). */
const EMAIL_MAX = 254;
/** How long "Send a new code" waits after a code was asked for. */
const NEW_CODE_AFTER_MS = 30_000;

/** Every button of the page: over the whole width, and as high as a finger on a phone. */
const WIDE = 'w-full max-md:h-11 aria-disabled:opacity-50';
/** One whose text holds an address, which may take more than one line. */
const LONG = 'h-auto min-h-9 w-full py-2 whitespace-normal wrap-anywhere max-md:min-h-11';

/**
 * An email address as far as it may be shown: one word with an `@`, without a sign nobody sees. Some
 * letters are drawn as nothing or as a space (the Hangul fillers, the empty Braille pattern).
 */
const WORD = /^[^\s\p{C}\p{DI}\u2800@]+@[^\s\p{C}\p{DI}\u2800@]+$/u;

/**
 * The address in the fragment of an invitation's link (`#email=…`), decoded once; '' without. Anybody
 * can write such a link and the page names the address in a sentence of its own, so nothing counts
 * that is no address.
 */
function invitedAddress(): string {
  const [, written] = /^#(?:.*&)?email=([^&]*)/.exec(window.location.hash) ?? [];
  try {
    const email = decodeURIComponent(written ?? '').trim();
    return email.length <= EMAIL_MAX && WORD.test(email) ? email : '';
  } catch {
    return '';
  }
}

/** The server compares addresses like this. */
const plain = (email: string): string => email.trim().toLowerCase();

export function SignIn() {
  const { t } = useTranslation('portal');
  const router = useRouter();
  const { next, left } = useSearch({ from: '/signin' });
  const hash = useLocation({ select: (location) => location.hash });
  const signOutState = useSignOutState();
  const asking = signOutState === 'asking';

  /** The address the form begins with. */
  const [email, setEmail] = useState(invitedAddress);
  /** Who is signed in, while the page is for another address. */
  const [other, setOther] = useState<Person | null>(null);
  // They signed out in another tab: this page names them no longer either.
  const dropped = useDropped();
  const [seen, setSeen] = useState(dropped);
  if (seen !== dropped) {
    setSeen(dropped);
    setOther(null);
  }
  /** A code was asked for here: the page belongs to the form from then on. */
  const begun = useRef(false);
  /** One press at a time, of the form and of "Sign out again". */
  const underWay = useRef(false);

  // The fragment leaves the address at once. It also comes while the page is open: an invitation
  // opened in this tab changes nothing but the fragment.
  useEffect(() => {
    if (!hash) return;
    const invited = invitedAddress();
    if (invited) {
      begun.current = false;
      setEmail(invited);
    }
    router.history.replace(window.location.pathname + window.location.search);
  }, [hash, router]);

  useEffect(() => {
    if (left || leaving()) return;
    let current = true;
    queryClient.fetchQuery(meQuery()).then(
      (person) => {
        if (!current || begun.current) return;
        if (email && plain(email) !== plain(person.portalUser.email)) setOther(person);
        else router.history.replace('/');
      },
      // Nobody is signed in, or nobody knows: the form is there already.
      () => {},
    );
    return () => {
      current = false;
    };
  }, [left, email, router]);

  // The server has said that the session ended.
  useEffect(() => {
    if (left && signOutState === 'done')
      void router.navigate({ to: '/signin', search: {}, replace: true });
  }, [left, signOutState, router]);

  // What was pressed is gone while a sign-out is answered: the focus goes to what comes next.
  const again = useRef<HTMLButtonElement>(null);
  const form = useRef<HTMLDivElement>(null);
  // An answer, or none, may have come before this page was drawn.
  const waited = useRef(asking || (signOutState === 'unknown' && endedHere()));
  useEffect(() => {
    if (waited.current && !asking) (again.current ?? form.current?.querySelector('input'))?.focus();
    waited.current = asking;
  }, [asking]);

  function signOutFor(address: string) {
    setEmail(address);
    setOther(null);
    void signOut();
    void router.navigate({ to: '/signin', search: { left: 1 }, replace: true });
  }

  /** Signed in with `typed`: on to the page, unless the session is somebody else's after all. */
  function arrived(person: Person | null, typed: string) {
    if (person && plain(typed) !== plain(person.portalUser.email)) {
      begun.current = false;
      setEmail(typed);
      setOther(person);
    } else router.history.replace(safeNext(next) ?? '/');
  }

  return (
    <main>
      <AuthLayout logo={<PortalHead />} title={<h1>{t('signin.title')}</h1>}>
        {asking ? (
          <p role="status" className="text-center text-sm text-muted-foreground">
            {t('signin.left.asking')}
          </p>
        ) : null}
        {left && !asking && signOutState !== 'done' && !other ? (
          <Alert role="alert" className="mb-5">
            <AlertTitle className="line-clamp-none">{t('signin.left.title')}</AlertTitle>
            <AlertDescription className="gap-3">
              <p>{t('signin.left.text')}</p>
              <Button
                ref={again}
                variant="outline"
                className={WIDE}
                onClick={() => {
                  if (!underWay.current) void signOut();
                }}
              >
                {t('signin.left.again')}
              </Button>
            </AlertDescription>
          </Alert>
        ) : null}
        {other ? (
          <div role="status" className="flex flex-col gap-4">
            <p className="text-sm wrap-anywhere">
              {t('signin.other.text', { email: other.portalUser.email })}
            </p>
            <div className="flex flex-col gap-2">
              <Button className={LONG} onClick={() => signOutFor(email)}>
                {t('signin.other.signOut', { email })}
              </Button>
              <Button variant="ghost" className={WIDE} onClick={() => router.history.replace('/')}>
                {t('signin.other.stay')}
              </Button>
            </div>
          </div>
        ) : (
          // What was typed stays while a sign-out is answered.
          <div ref={form} hidden={asking}>
            <SignInForm
              key={email}
              email={email}
              underWay={underWay}
              onBegin={() => {
                begun.current = true;
              }}
              onSignedIn={arrived}
            />
          </div>
        )}
      </AuthLayout>
    </main>
  );
}

type Problem = SignInRefusal | 'emailMissing' | 'codeMissing' | 'notKept';
type Work = 'start' | 'again' | 'verify';

/** A code that was asked for. The id stays here, in the page's memory. */
interface Challenge {
  id: string;
  email: string;
  sentAt: number;
  /** Not the first for this address. */
  renewed: boolean;
}

interface SignInFormProps {
  /** The address the first field begins with. */
  email: string;
  underWay: RefObject<boolean>;
  onBegin: () => void;
  /** The code was right; `person` is null when `portal.me` could not be asked. */
  onSignedIn: (person: Person | null, email: string) => void;
}

function SignInForm({ email: given, underWay, onBegin, onSignedIn }: SignInFormProps) {
  const { t } = useTranslation('portal');
  const [email, setEmail] = useState(given);
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [code, setCode] = useState('');
  const [remember, setRemember] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [work, setWork] = useState<Work | null>(null);
  const field = useRef<HTMLInputElement>(null);

  // The field of the step has the focus when the step changes, and not when the page opens.
  const step = challenge ? 'code' : 'email';
  const drawn = useRef(step);
  useEffect(() => {
    if (drawn.current !== step) field.current?.focus();
    drawn.current = step;
  }, [step]);

  /** Does one thing at a time; what went wrong is said at the field, which gets the focus. */
  async function once(what: Work, doing: () => Promise<Problem | undefined>) {
    if (underWay.current) return;
    underWay.current = true;
    setWork(what);
    setProblem(null);
    const wrong = await doing().finally(() => {
      underWay.current = false;
      setWork(null);
    });
    if (!wrong) return;
    setProblem(wrong);
    field.current?.focus();
  }

  async function start(address: string, renewed: boolean): Promise<Problem | undefined> {
    onBegin();
    const answer = await startSignIn(address);
    if ('refused' in answer) return answer.refused;
    setChallenge({ id: answer.challengeId, email: address, sentAt: Date.now(), renewed });
    loadPages().catch(() => {}); // Ahead of its use: the layout asks again and says when it fails.
    setCode('');
    if (renewed) field.current?.focus();
    return undefined;
  }

  async function verify({ id, email: address }: Challenge): Promise<Problem | undefined> {
    const refused = await verifyCode({ challengeId: id, code, remember });
    if (refused) return refused;
    const person = await enterSession();
    if (person === 'refused') return 'notKept';
    onSignedIn(person === 'unknown' ? null : person, address);
    return undefined;
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (challenge)
      return once('verify', async () => (code.length < 6 ? 'codeMissing' : verify(challenge)));
    const address = email.trim();
    return once('start', async () => {
      if (!address) return 'emailMissing';
      return field.current?.validity.valid === false ? 'address' : start(address, false);
    });
  }

  const said = problem && t(`signin.problem.${problem}`);
  if (!challenge) {
    return (
      <form noValidate aria-busy={work !== null} onSubmit={submit} className="flex flex-col gap-5">
        <TextField
          ref={field}
          label={t('signin.email')}
          type="email"
          autoComplete="email"
          required
          maxLength={EMAIL_MAX}
          value={email}
          problem={said}
          onChange={(event) => setEmail(event.target.value)}
        />
        <Button type="submit" className={WIDE} aria-disabled={work !== null}>
          {t(work ? 'signin.sending' : 'signin.sendCode')}
        </Button>
      </form>
    );
  }
  return (
    <form noValidate aria-busy={work !== null} onSubmit={submit} className="flex flex-col gap-5">
      <p role="status" className="text-sm text-muted-foreground wrap-anywhere">
        {t(challenge.renewed ? 'signin.sentNew' : 'signin.sent', { email: challenge.email })}
      </p>
      <TextField
        ref={field}
        label={t('signin.code')}
        inputMode="numeric"
        autoComplete="one-time-code"
        required
        value={code}
        problem={said}
        onChange={(event) => setCode(digitsOf(event.target.value))}
      />
      <Remember checked={remember} onChange={setRemember} />
      <div className="flex flex-col gap-2">
        <Button type="submit" className={WIDE} aria-disabled={work !== null}>
          {t(work === 'verify' ? 'signin.checking' : 'signin.submit')}
        </Button>
        <NewCode
          key={challenge.id}
          sentAt={challenge.sentAt}
          work={work}
          onPress={() => once('again', () => start(challenge.email, true))}
        />
        <Button
          type="button"
          variant="ghost"
          className={WIDE}
          aria-disabled={work !== null}
          onClick={() => {
            if (underWay.current) return;
            setChallenge(null);
            setCode('');
            setProblem(null);
          }}
        >
          {t('signin.otherEmail')}
        </Button>
      </div>
    </form>
  );
}

/** The digits of what was typed or pasted (`123 456`), also those of an Arabic or Persian keyboard. */
const digitsOf = (typed: string): string =>
  typed
    .replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) & 0xf))
    .replace(/[^0-9]/g, '')
    .slice(0, 6);

function Remember({ checked, onChange }: { checked: boolean; onChange: (now: boolean) => void }) {
  const { t } = useTranslation('portal');
  const id = useId();
  if (!usePortal()?.remember) return null;
  return (
    <div className="flex items-center gap-2 max-md:min-h-11">
      <Checkbox id={id} checked={checked} onCheckedChange={(now) => onChange(now === true)} />
      <Label htmlFor={id} className="max-md:min-h-11">
        {t('signin.remember')}
      </Label>
    </div>
  );
}

interface NewCodeProps {
  sentAt: number;
  work: Work | null;
  onPress: () => void;
}

/** "Send a new code", and for how long it waits: described at the button, never read out by itself. */
function NewCode({ sentAt, work, onPress }: NewCodeProps) {
  const { t } = useTranslation('portal');
  const id = useId();
  const [now, setNow] = useState(sentAt);
  const seconds = Math.ceil((sentAt + NEW_CODE_AFTER_MS - now) / 1000);
  const waits = seconds > 0;
  useEffect(() => {
    if (!waits) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [waits]);
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        className={WIDE}
        aria-disabled={waits || work !== null}
        aria-describedby={waits ? id : undefined}
        onClick={() => {
          if (!waits) onPress();
        }}
      >
        {t(work === 'again' ? 'signin.sending' : 'signin.sendNew')}
      </Button>
      {waits ? (
        <p id={id} className="text-center text-sm text-muted-foreground">
          {t('signin.wait', { count: seconds })}
        </p>
      ) : null}
    </>
  );
}
