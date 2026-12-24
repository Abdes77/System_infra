// The step of a trial without a card: its terms and the six-digit code mailed to the visitor.
// The right code goes on to `/signup/done`; a new code is a new signup with the same entries.
import { LanguageSwitch, useTranslation } from '@erp/i18n';
import { Button, Input, Label } from '@erp/ui';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { api } from '../../api';
import { showSwitch } from '../login';
import { OfferTerms } from './offer-terms';
import { useIdleWhenRestored } from './restored';
import { issuesOf } from './rules';

/** The least time between two codes of this page. */
export const RESEND_AFTER_MS = 30_000;

type Message =
  | { kind: 'alert'; key: 'codeRefused' | 'generic' | 'tooManyCodes' | 'selfSignupOff' }
  | { kind: 'wait'; seconds: number }
  | { kind: 'sent' }
  | null;

/** What a new call of `start` led to: a code is on its way, or a refusal to show here. */
export type Resent = 'sent' | 'tooManyCodes' | 'selfSignupOff' | 'generic' | 'left';

export function TrialCode({
  days,
  signupId,
  onVerified,
  onResend,
  onBack,
}: {
  days: number;
  signupId: string;
  onVerified: (signupId: string) => void;
  onResend: () => Promise<Resent>;
  onBack: () => void;
}) {
  const { t } = useTranslation(['billing', 'auth']);
  const [code, setCode] = useState('');
  const [message, setMessage] = useState<Message>(null);
  const [busy, setBusy] = useState(false);
  useIdleWhenRestored(setBusy);
  const sentAt = useRef(Date.now());
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);

  function refuse() {
    setCode('');
    setMessage({ kind: 'alert', key: 'codeRefused' });
    field.current?.focus();
  }

  async function confirm(event: FormEvent) {
    event.preventDefault();
    // A pasted code may hold blanks.
    const typed = code.replace(/\s+/g, '');
    // Anything but six digits is never right: it costs none of the five tries.
    if (!/^\d{6}$/.test(typed)) return refuse();
    setBusy(true);
    setMessage(null);
    try {
      const { ok } = await api.signup.verify({ signupId, code: typed });
      if (ok) return onVerified(signupId);
      refuse();
    } catch (error) {
      const off = issuesOf(error).some((i) => i.code === 'self_signup_off');
      setMessage({ kind: 'alert', key: off ? 'selfSignupOff' : 'generic' });
      field.current?.focus();
    }
    setBusy(false);
  }

  async function resend() {
    const left = sentAt.current + RESEND_AFTER_MS - Date.now();
    if (left > 0) return setMessage({ kind: 'wait', seconds: Math.ceil(left / 1000) });
    setBusy(true);
    setMessage(null);
    const result = await onResend();
    if (result === 'left') return;
    if (result === 'sent') {
      sentAt.current = Date.now();
      setCode('');
      setMessage({ kind: 'sent' });
    } else {
      setMessage({ kind: 'alert', key: result });
    }
    // The button was disabled meanwhile and lost the focus.
    field.current?.focus();
    setBusy(false);
  }

  const refused = message?.kind === 'alert' && message.key === 'codeRefused';
  return (
    <form onSubmit={confirm} className="flex flex-col gap-4">
      <OfferTerms id="trial-terms" days={days} card={false} />
      <div className="flex flex-col gap-2">
        <p id="trial-code-note" className="text-sm text-muted-foreground">
          {t('billing:signup.codeMailed')}
        </p>
        <Label htmlFor="trial-code">{t('auth:code')}</Label>
        <Input
          id="trial-code"
          ref={field}
          className="max-md:h-11"
          inputMode="numeric"
          autoComplete="one-time-code"
          required
          value={code}
          aria-invalid={refused}
          aria-describedby={
            refused ? 'trial-code-message trial-code-note' : 'trial-code-note trial-terms'
          }
          onChange={(e) => setCode(e.target.value)}
        />
        {message?.kind === 'alert' ? (
          <p id="trial-code-message" role="alert" className="text-sm text-destructive">
            {t(`billing:signup.${message.key}`)}
          </p>
        ) : null}
        <p role="status" className="text-sm text-muted-foreground">
          {message?.kind === 'sent'
            ? t('billing:signup.newCodeSent')
            : message?.kind === 'wait'
              ? t('billing:signup.newCodeWait', { count: message.seconds })
              : null}
        </p>
      </div>
      <Button type="submit" className="max-md:h-11" disabled={busy}>
        {t('billing:signup.startTrial')}
      </Button>
      <Button
        type="button"
        variant="outline"
        className="max-md:h-11"
        disabled={busy}
        onClick={resend}
      >
        {t('billing:signup.sendNewCode')}
      </Button>
      {/* Not while an answer is awaited: it would take the visitor out of the form again. */}
      <Button type="button" variant="link" className="max-md:h-11" disabled={busy} onClick={onBack}>
        {t('billing:signup.changeEntries')}
      </Button>
      <LanguageSwitch appEnv={showSwitch} />
    </form>
  );
}
