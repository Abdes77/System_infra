// The form of the sign-in rules. Saving asks the server first how many sign-ins the rules would end
// (`dryRun`) and says so before anything is written. A save sends the version that was read, so
// nobody else's rules are overwritten; what was typed stays at every refusal.
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, Button, MainAction } from '@erp/ui';
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { errorCode } from '../../../api';
import { ownWork } from '../../../own-api';
import type { PageMe } from '../../../page-chunk';
import { Question } from '../../question';
import { issuesOf } from '../parts/problem';
import { LeaveGuard } from '../scheduling/leave';
import { Limits, Methods, SecondStep, SsoNote } from './Fields';
import {
  check,
  differing,
  type Field,
  type Form,
  formOf,
  type Policy,
  type Problems,
  policyOf,
  problemsOf,
  type Read,
} from './model';
import { fieldId, useWords } from './parts';
import { keepRules, readRules } from './queries';

/** What the page says about the last save. */
type Notice =
  | { kind: 'said'; key: string; count?: number }
  | { kind: 'error'; key: string }
  | { kind: 'conflict'; theirs: Read }
  | null;

/** What a press of "Save" sends: the rules, and the form they were typed in. */
interface Sent {
  policy: Policy;
  form: Form;
}
/** With how many sign-ins that ends. */
interface Asked extends Sent {
  ends: number;
}

const FORM = 'sign-in-rules';
const NOTICE = 'sign-in-notice';
const SAID = 'sign-in-said';
const ORDER: Field[] = [
  'methods',
  'ssoRequired',
  'secondFactor',
  'idleMinutes',
  'rememberIdleDays',
  'absoluteHours',
];

export function RulesForm({ me, read }: { me: PageMe; read: Read }) {
  const { t } = useTranslation(['signin', 'billing']);
  // The shell draws the page anew for another person: this is the work of the one who sees it now.
  const [work] = useState(ownWork);
  const [held, setHeld] = useState(() => ({ read, form: formOf(read.policy) }));
  const [problems, setProblems] = useState<Problems>({});
  const [notice, setNotice] = useState<Notice>(null);
  const [asked, setAsked] = useState<Asked | null>(null);
  const [busy, setBusy] = useState(false);
  /** Drops a second press at once, before the buttons are drawn as busy. */
  const running = useRef(false);
  const [focus, setFocus] = useState<{ id: string } | null>(null);
  const { form } = held;
  const policy = policyOf(form, held.read.policy);
  const dirty = differing(policy, held.read.policy).length > 0;

  // A newer reading (the page opened again) never replaces what is typed; a save then finds the
  // other version.
  const untouched = useRef(!dirty);
  untouched.current = !dirty;
  useEffect(() => {
    if (untouched.current) setHeld({ read, form: formOf(read.policy) });
  }, [read]);
  useEffect(() => {
    if (focus) document.getElementById(focus.id)?.focus();
  }, [focus]);
  // On a phone "Save" is always in view, and what it answers stands at the end of a long page.
  useEffect(() => {
    if (notice?.kind === 'said')
      document.getElementById(SAID)?.scrollIntoView?.({ block: 'center' });
  }, [notice]);

  function change(next: Partial<Form>): void {
    setHeld((h) => ({ ...h, form: { ...h.form, ...next } }));
    setProblems({});
    setNotice((now) => (now?.kind === 'conflict' ? now : null));
  }
  /** The rules of now; what was typed since the press stays. */
  function adopt(next: Read, sent: Form): void {
    setHeld((h) => ({ read: next, form: h.form === sent ? formOf(next.policy) : h.form }));
    keepRules(work, next);
  }
  /** The answer to a conflict: the form goes on from the rules of now. */
  function choose(theirs: Read, next: Form): void {
    setHeld({ read: theirs, form: next });
    keepRules(work, theirs);
    setProblems({});
    setNotice(null);
    setFocus({ id: fieldId('methods') });
  }
  function fail(next: Notice): void {
    setNotice(next);
    setFocus({ id: NOTICE });
  }
  function show(found: Problems): void {
    setProblems(found);
    const first = ORDER.find((field) => found[field]);
    if (first) setFocus({ id: fieldId(first) });
  }

  /** Says why the rules were not saved. `written`: they were sent to be written, not counted. */
  async function refused(error: unknown, sent: Sent, written: boolean): Promise<void> {
    const code = errorCode(error);
    const say = (key: string) => fail({ kind: 'error', key });
    switch (code) {
      case 'SIGNIN_REQUIRED':
        // The window to sign in again stands over the page, or the sentence for support does.
        return setNotice({ kind: 'error', key: me.support ? 'error.support' : 'error.signIn' });
      case 'VALIDATION': {
        const found = problemsOf(issuesOf(error));
        return found ? show(found) : say('error.general');
      }
      case 'TENANT_READ_ONLY':
        // Why it is (a payment, or a trial that ended) stands in the banner and in the short message.
        return say('billing:readOnly.refusedUnknown');
      case 'NOT_FOUND':
      case 'FORBIDDEN': {
        const now = await readRules(work);
        // Without the feature the rules can be read and loosened: the page draws them so.
        if (now) keepRules(work, now);
        return say('error.forbidden');
      }
      case 'CONFLICT': {
        const theirs = await readRules(work);
        if (!theirs) return say('error.general');
        if (!theirs.isDefault && differing(theirs.policy, sent.policy).length === 0) {
          // Somebody saved the same, or an earlier save of this page had no answer.
          adopt(theirs, sent.form);
          return setNotice({ kind: 'said', key: 'saved.same' });
        }
        return fail({ kind: 'conflict', theirs });
      }
    }
    // An answer of the server says that nothing was written; no answer does not.
    if (code !== undefined && code !== 'INTERNAL_SERVER_ERROR') return say('error.general');
    say(written ? 'error.unknown' : 'error.lost');
  }

  /** One request at a time. */
  async function run(task: () => Promise<void>): Promise<void> {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await task();
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  /** Counts what the rules would end, for the question. */
  const count = () =>
    run(async () => {
      try {
        const { version } = held.read;
        const counted = await work.api.signin.policySet({ policy, version, dryRun: true });
        setAsked({ policy, form, ends: counted.sessionsEnded });
      } catch (error) {
        await refused(error, { policy, form }, false);
      }
    });

  function submit(event: FormEvent): void {
    event.preventDefault();
    if (running.current) return;
    if (notice?.kind === 'conflict') {
      setFocus({ id: NOTICE });
      return;
    }
    const found = check(policy);
    setNotice(null);
    setProblems({});
    if (Object.keys(found).length > 0) show(found);
    // Rules that are stored already are not written again. The default is: it is stored nowhere.
    else if (!dirty && !held.read.isDefault) setNotice({ kind: 'said', key: 'saved.same' });
    else void count();
  }

  const save = ({ policy, form }: Asked) =>
    run(async () => {
      try {
        const done = await work.api.signin.policySet({ policy, version: held.read.version });
        const { sessionsEnded: count } = done;
        const stored = { ...held.read, policy, version: done.version, isDefault: false };
        // What may be chosen follows what is stored: a way the plan does not have is offered only
        // while the rules name it. Without an answer, or with rules that somebody changed since,
        // what was sent stands, and the next save meets the rest.
        const now = await work.api.signin.policyGet().catch(() => undefined);
        adopt(now?.version === done.version ? now : stored, form);
        if (!done.applied) setNotice({ kind: 'said', key: 'saved.later' });
        else if (count === 0) setNotice({ kind: 'said', key: 'saved.nobody' });
        else setNotice({ kind: 'said', key: 'saved.ended', count });
      } catch (error) {
        await refused(error, { policy, form }, true);
      } finally {
        setAsked(null);
      }
    });

  const fields = {
    ...{ form, read: held.read, problems, onChange: change },
    mayChoose: me.features.includes('signin.methods'),
  };
  return (
    <>
      <form
        id={FORM}
        noValidate
        aria-label={t('title')}
        onSubmit={submit}
        className="flex flex-col gap-6"
      >
        {held.read.isDefault ? <p className="text-sm">{t('default')}</p> : null}
        <Methods {...fields} />
        <SsoNote {...fields} />
        <SecondStep {...fields} />
        <Limits {...fields} />
        <div id={NOTICE} tabIndex={-1} className="outline-none empty:hidden">
          {notice?.kind === 'error' ? (
            <Alert variant="destructive">
              <AlertDescription>{t(notice.key)}</AlertDescription>
            </Alert>
          ) : null}
          {notice?.kind === 'conflict' ? (
            <Conflict
              theirs={notice.theirs}
              yours={policy}
              onKeep={() => choose(notice.theirs, form)}
              onTake={() => choose(notice.theirs, formOf(notice.theirs.policy))}
            />
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <MainAction
            type="submit"
            form={FORM}
            // Not `disabled`, so that the keyboard stays on it; `submit` drops a second press.
            aria-disabled={busy}
            aria-busy={busy}
            className="aria-disabled:opacity-50"
          >
            {t('save')}
          </MainAction>
          {/* Always drawn, so that what appears in it is read out. */}
          <p id={SAID} role="status" className="text-sm">
            {notice?.kind === 'said' ? t(notice.key, { count: notice.count }) : null}
          </p>
        </div>
      </form>
      {/* Beside the form: what is sent from the question would reach it too. */}
      {asked ? (
        <Question
          title={t('question.title')}
          text={<Follows asked={asked} before={held.read.policy} />}
          confirm={t('save')}
          busy={busy}
          onConfirm={() => void save(asked)}
          onClose={() => {
            if (!running.current) setAsked(null);
          }}
        />
      ) : null}
      <LeaveGuard dirty={dirty} />
    </>
  );
}

/** What saving these rules does to the people of the workspace. */
function Follows({ asked, before }: { asked: Asked; before: Policy }) {
  const { t } = useTranslation('signin');
  const { policy, ends } = asked;
  const newly = policy.secondFactor === 'required' && before.secondFactor !== 'required';
  const lines: ReactNode[] = [
    ends > 0 ? t('question.ends', { count: ends }) : t('question.endsNobody'),
    ends > 0 ? t('question.counts') : null,
    t('question.own'),
    ends > 0 ? t('question.unsaved') : null,
    newly ? t(ends > 0 ? 'question.required' : 'question.requiredLater') : null,
    policy.methods.length === 1 && policy.methods[0] === 'passkey' ? t('question.passkeys') : null,
  ].filter(Boolean);
  return (
    <span className="flex flex-col gap-2">
      {lines.map((line, i) => (
        <span key={line as string} className={i === 0 ? 'font-medium text-foreground' : undefined}>
          {line}
        </span>
      ))}
    </span>
  );
}

/** Somebody else's rules beside what was typed, and the choice between them. */
function Conflict(props: { theirs: Read; yours: Policy; onKeep: () => void; onTake: () => void }) {
  const { theirs, yours, onKeep, onTake } = props;
  const { t } = useTranslation('signin');
  const { value } = useWords();
  return (
    <div role="alert" className="flex flex-col gap-4 rounded-xl border bg-card p-4 text-sm md:p-5">
      <p className="font-medium">{t('conflict.text')}</p>
      <dl className="flex flex-col gap-3">
        {differing(theirs.policy, yours).map((part) => (
          <div key={part} data-part={part}>
            <dt className="font-medium">{t(`part.${part}`)}</dt>
            <dd>{t('conflict.now', { value: value(theirs.policy, part) })}</dd>
            <dd>{t('conflict.yours', { value: value(yours, part) })}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="max-md:h-11" onClick={onKeep}>
          {t('conflict.keep')}
        </Button>
        <Button type="button" variant="outline" className="max-md:h-11" onClick={onTake}>
          {t('conflict.take')}
        </Button>
      </div>
    </div>
  );
}
