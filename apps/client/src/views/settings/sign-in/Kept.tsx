// The sign-in rules where they cannot be changed (`editable: false`, or a workspace that is
// read-only): as text, with "Loosen" for each part `signin.policyLoosen` can drop.
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, Button, Label, Textarea } from '@erp/ui';
import { useId, useState } from 'react';
import { errorCode } from '../../../api';
import { ownWork } from '../../../own-api';
import type { PageMe } from '../../../page-chunk';
import { Question } from '../../question';
import { issuesOf } from '../parts/problem';
import { canLoosen, type LoosenPart, type Read, ssoMayEnd, USUAL_LIMITS } from './model';
import { Card, useWords } from './parts';
import { keepRules, readRules } from './queries';

/** The longest reason, in characters, as the server takes it. */
const REASON_MAX = 500;

type Notice = { kind: 'said' | 'error'; key: string } | null;

export function KeptRules({ me, read }: { me: PageMe; read: Read }) {
  const { t } = useTranslation('signin');
  const { value } = useWords();
  const [asking, setAsking] = useState<LoosenPart | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const { policy } = read;
  const line = (part: 'idleMinutes' | 'rememberIdleDays' | 'absoluteHours') => (
    <div>
      <dt className="text-sm text-muted-foreground">{t(`part.${part}`)}</dt>
      <dd className="text-sm font-medium">{value(policy, part)}</dd>
    </div>
  );
  const loosen = (part: LoosenPart) =>
    read.isDefault || !canLoosen(policy, part) ? null : (
      <Button
        type="button"
        variant="outline"
        className="self-start max-md:h-11"
        aria-label={t('loosen.named', { part: t(`part.${part}`) })}
        onClick={() => {
          setNotice(null);
          setAsking(part);
        }}
      >
        {t('loosen.action')}
      </Button>
    );
  const intro = read.isDefault
    ? 'defaultReadOnly'
    : me.stage === 'restricted'
      ? 'keptReadOnly'
      : 'kept';
  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm">{t(intro)}</p>
      {notice?.kind === 'error' ? (
        <Alert variant="destructive">
          <AlertDescription>{t(notice.key)}</AlertDescription>
        </Alert>
      ) : null}
      <p role="status" className="text-sm empty:hidden">
        {notice?.kind === 'said' ? t(notice.key) : null}
      </p>
      <Card title={t('methods.title')}>
        <p className="text-sm font-medium">{value(policy, 'methods')}</p>
        {loosen('methods')}
      </Card>
      {policy.ssoRequired ? (
        <Card title={t('part.ssoRequired')}>
          <p className="text-sm">{t('ssoRequired')}</p>
          {loosen('ssoRequired')}
        </Card>
      ) : null}
      <Card title={t('second.title')}>
        <p className="text-sm font-medium">{value(policy, 'secondFactor')}</p>
        {loosen('secondFactor')}
      </Card>
      <Card title={t('limits.title')}>
        <dl className="flex flex-col gap-3">
          {line('idleMinutes')}
          {line('rememberIdleDays')}
          {line('absoluteHours')}
        </dl>
        {loosen('limits')}
      </Card>
      {asking ? (
        <LoosenQuestion
          part={asking}
          me={me}
          read={read}
          onClose={(said) => {
            setAsking(null);
            if (said) setNotice(said);
          }}
        />
      ) : null}
    </div>
  );
}

function LoosenQuestion(props: {
  part: LoosenPart;
  me: PageMe;
  read: Read;
  onClose: (said?: Notice) => void;
}) {
  const { part, me, read, onClose } = props;
  const { t } = useTranslation('signin');
  const { lasting, period } = useWords();
  const [work] = useState(ownWork);
  const [reason, setReason] = useState('');
  const [reasonProblem, setReasonProblem] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const id = useId();
  const usual = {
    idle: period('idleMinutes', USUAL_LIMITS.idleMinutes),
    remember: lasting(USUAL_LIMITS.rememberIdleDays, 'days'),
    absolute: period('absoluteHours', USUAL_LIMITS.absoluteHours),
  };
  const ssoEnds = ssoMayEnd(read.policy, part);
  const lines = [
    t(`loosen.${part}.text`, usual),
    ssoEnds ? t('loosen.ssoEnds') : null,
    ssoEnds && read.policy.secondFactor === 'required' ? t('loosen.ssoSecond') : null,
    t('loosen.back'),
  ].filter((text): text is string => text !== null);

  async function refused(error: unknown): Promise<void> {
    switch (errorCode(error)) {
      case 'SIGNIN_REQUIRED':
        return setProblem(me.support ? 'error.support' : 'error.signIn');
      case 'VALIDATION': {
        const issue = issuesOf(error).find(({ path }) => path === 'reason');
        if (!issue) return setProblem('error.general');
        return setReasonProblem(
          issue.code === 'too_long' ? 'loosen.reasonTooLong' : 'loosen.reasonRequired',
        );
      }
      case 'CONFLICT':
      case 'NOT_FOUND':
      case 'FORBIDDEN': {
        const now = await readRules(work);
        if (now) keepRules(work, now);
        return onClose({ kind: 'error', key: now ? 'conflict.loosen' : 'error.general' });
      }
      case undefined:
        return setProblem('error.unknown');
      default:
        return setProblem('error.general');
    }
  }

  async function confirm(): Promise<void> {
    if (busy) return;
    setProblem(undefined);
    setReasonProblem(undefined);
    const why = reason.trim();
    if (me.support && why === '') return setReasonProblem('loosen.reasonRequired');
    if (why.length > REASON_MAX) return setReasonProblem('loosen.reasonTooLong');
    setBusy(true);
    try {
      await work.api.signin.policyLoosen({
        version: read.version,
        drop: [part],
        ...(why ? { reason: why } : {}),
      });
      const now = await readRules(work);
      if (now) keepRules(work, now);
      onClose({ kind: 'said', key: now ? 'saved.loosened' : 'saved.reload' });
    } catch (error) {
      await refused(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Question
      title={t(`loosen.${part}.title`)}
      text={
        <span className="flex flex-col gap-2">
          {lines.map((text) => (
            <span key={text}>{text}</span>
          ))}
        </span>
      }
      confirm={t('loosen.action')}
      busy={busy}
      onConfirm={() => void confirm()}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      {me.support ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={id}>{t('loosen.reason')}</Label>
          <Textarea
            id={id}
            rows={3}
            value={reason}
            aria-invalid={reasonProblem !== undefined}
            aria-describedby={`${id}-help${reasonProblem ? ` ${id}-problem` : ''}`}
            onChange={(e) => {
              setReason(e.target.value);
              setReasonProblem(undefined);
            }}
          />
          <p id={`${id}-help`} className="text-sm text-muted-foreground">
            {t('loosen.reasonHelp')}
          </p>
          {reasonProblem ? (
            <p id={`${id}-problem`} role="alert" className="text-sm text-destructive">
              {t(reasonProblem)}
            </p>
          ) : null}
        </div>
      ) : null}
      {problem ? (
        <p role="alert" className="text-sm text-destructive">
          {t(problem)}
        </p>
      ) : null}
    </Question>
  );
}
