// `/signup` on `app.<domain>`: email and code, then workspace name, subdomain and seats; the
// visitor is then sent to Checkout. A failed payment comes back here with `?cancelled=1`.
import { LanguageSwitch, useTranslation } from '@erp/i18n';
import { AuthLayout, Button, Input, Label } from '@erp/ui';
import { useRouter } from '@tanstack/react-router';
import { type FormEvent, useEffect, useState } from 'react';
import { api, type SigninRefusal, sendCode, signInWithCode } from '../../api';
import { secondFactorTo, toChallenge } from '../../next-path';
import { forgetSession } from '../root';
import { showSwitch } from '../show-switch';
import { issuesOf, subdomainProblem, suggestSubdomain } from './rules';

type Step = 'checking' | 'email' | 'code' | 'workspace';
type Problem =
  | 'sendFailed'
  | 'codeRefused'
  | 'generic'
  | 'nameRequired'
  | 'subdomainInvalid'
  | 'subdomainReserved'
  | 'subdomainTaken'
  | 'seatsInvalid'
  | Exclude<SigninRefusal, 'refused'>
  | null;

/** The refusals of a sign-in whose text is the sign-in form's own. */
const SIGNIN_PROBLEMS: readonly unknown[] = ['network', 'method', 'sso', 'again', 'wait', 'lost'];

const ISSUE_PROBLEMS: Record<string, Problem> = {
  'workspaceName:required': 'nameRequired',
  'workspaceName:too_long': 'nameRequired',
  'subdomain:invalid': 'subdomainInvalid',
  'subdomain:reserved': 'subdomainReserved',
  'subdomain:taken': 'subdomainTaken',
  'seats:out_of_range': 'seatsInvalid',
};

/**
 * Whether a session exists. The answer comes from a plain request: a visitor who is not signed in
 * is expected here, and the API client would send them to `/login` for it.
 */
async function signedIn(): Promise<boolean> {
  try {
    const res = await fetch('/api/rpc/tenants/mine', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-build-id': __BUILD_ID__ },
      body: JSON.stringify({ json: {} }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function SignupPage({ cancelled }: { cancelled: boolean }) {
  const { t } = useTranslation(['billing', 'auth']);
  const router = useRouter();
  const [step, setStep] = useState<Step>('checking');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [subdomain, setSubdomain] = useState('');
  const [subdomainEdited, setSubdomainEdited] = useState(false);
  const [seats, setSeats] = useState('1');
  const [problem, setProblem] = useState<Problem>(null);
  const [busy, setBusy] = useState(false);

  // A visitor who is signed in already goes straight to the workspace step.
  useEffect(() => {
    let live = true;
    // `signedIn` never rejects: a failed request is "not signed in".
    void signedIn().then((yes) => live && setStep(yes ? 'workspace' : 'email'));
    return () => {
      live = false;
    };
  }, []);

  const liveProblem = subdomain === '' ? null : subdomainProblem(subdomain);

  async function submitAccount(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      if (step === 'email') {
        if (await sendCode(email.trim())) setStep('code');
        else setProblem('sendFailed');
        return;
      }
      const result = await signInWithCode(email.trim(), code.trim());
      if (result === 'refused') return setProblem('codeRefused');
      if (result === 'challenge') return toChallenge(router.history, secondFactorTo('/signup'));
      if (result !== 'session') return setProblem(result);
      forgetSession();
      setStep('workspace');
    } finally {
      setBusy(false);
    }
  }

  async function submitWorkspace(event: FormEvent) {
    event.preventDefault();
    const seatCount = Number(seats);
    if (name.trim() === '') return setProblem('nameRequired');
    const local = subdomainProblem(subdomain);
    if (local) return setProblem(local === 'invalid' ? 'subdomainInvalid' : 'subdomainReserved');
    if (!Number.isInteger(seatCount) || seatCount < 1) return setProblem('seatsInvalid');
    setBusy(true);
    setProblem(null);
    try {
      const started = await api.signup.start({
        workspaceName: name.trim(),
        subdomain,
        seats: seatCount,
      });
      if (!started.checkoutUrl) throw new Error('signup: no checkout URL');
      window.location.assign(started.checkoutUrl);
    } catch (error) {
      const issue = issuesOf(error)[0];
      setProblem((issue && ISSUE_PROBLEMS[`${issue.path}:${issue.code}`]) || 'generic');
      setBusy(false);
    }
  }

  if (step === 'checking') return null;

  const message = problem ? (
    <p role="alert" className="text-sm text-destructive">
      {t(
        SIGNIN_PROBLEMS.includes(problem) ? `auth:refusal.${problem}` : `billing:signup.${problem}`,
      )}
    </p>
  ) : null;

  return (
    <AuthLayout title={t('billing:signup.title')}>
      {cancelled && step === 'workspace' ? (
        <p role="alert" className="mb-4 text-sm text-destructive">
          {t('billing:signup.paymentFailed')}
        </p>
      ) : null}
      {step === 'workspace' ? (
        <form onSubmit={submitWorkspace} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="workspace-name">{t('billing:signup.workspaceName')}</Label>
            <Input
              id="workspace-name"
              required
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (!subdomainEdited) setSubdomain(suggestSubdomain(e.target.value));
              }}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="subdomain">{t('billing:signup.subdomain')}</Label>
            <Input
              id="subdomain"
              required
              autoCapitalize="none"
              spellCheck={false}
              value={subdomain}
              aria-invalid={liveProblem !== null}
              aria-describedby="subdomain-note"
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
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="seats">{t('billing:signup.seats')}</Label>
            <Input
              id="seats"
              type="number"
              min={1}
              step={1}
              required
              value={seats}
              onChange={(e) => setSeats(e.target.value)}
            />
          </div>
          {message}
          <Button type="submit" disabled={busy}>
            {t('billing:signup.continueToPayment')}
          </Button>
          <LanguageSwitch appEnv={showSwitch} />
        </form>
      ) : (
        <form onSubmit={submitAccount} className="flex flex-col gap-4">
          {step === 'email' ? (
            <div className="flex flex-col gap-2">
              <Label htmlFor="email">{t('auth:email')}</Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <p className="text-sm text-muted-foreground">
                {t('auth:codeSentTo', { email: email.trim() })}
              </p>
              <Label htmlFor="code">{t('auth:code')}</Label>
              <Input
                id="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </div>
          )}
          {message}
          <Button type="submit" disabled={busy}>
            {step === 'email' ? t('auth:sendCode') : t('billing:signup.verify')}
          </Button>
          {step === 'code' ? (
            <Button
              type="button"
              variant="link"
              onClick={() => {
                setStep('email');
                setCode('');
                setProblem(null);
              }}
            >
              {t('auth:useAnotherEmail')}
            </Button>
          ) : null}
          <LanguageSwitch appEnv={showSwitch} />
        </form>
      )}
    </AuthLayout>
  );
}
