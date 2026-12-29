// "Share" beside a screen (`ScreenDoc`): a button and the form behind it, which shares the screen
// once as a link or as a copy (`screens.share`). It goes beside `AnswerScreen`, never inside it.
// A press shares at once or fails at once: nothing is kept to be sent later, and only a person
// presses again. The browser decides nothing about rights. What is typed lives in the open form
// alone: closing it drops everything, and nothing of it is logged or put into an address.
import type { ScreenDoc } from '@erp/api-contract';
import { useBlockRuntime } from '@erp/blocks';
import { useTranslation } from '@erp/i18n';
import {
  Alert,
  AlertDescription,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Input,
  inAppHref,
  Label,
  Textarea,
} from '@erp/ui';
import { hashKey, useMutation } from '@tanstack/react-query';
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useRuntime } from '../render/context.tsx';
import {
  addressesIn,
  byMail,
  EMPTY,
  type Fields,
  inputOf,
  LIMITS,
  newCommand,
  outcomeOf,
  type Problem,
  type Problems,
  problemsOf,
  refusesCommand,
  type ShareAnswer,
  type ShareClient,
  type ShareInput,
} from './form.ts';

const FEATURES = ['assistant.screens', 'assistant.share'];
/** A finger needs more than the height of a button on a desk. */
const TOUCH = 'max-md:min-h-[2.75rem]';

/** Brings what is said above the buttons into the scrolled form, for a press of Enter further up. */
const intoView = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest' });

export interface ShareScreenProps {
  screen: ScreenDoc;
  /** The page of the person's own shares; without it the form names none. */
  ownSharesHref?: string;
}

export default function ShareScreen({ screen, ownSharesHref }: ShareScreenProps) {
  const { t } = useTranslation(['sharing', 'common']);
  const { features } = useBlockRuntime('ShareScreen');
  const { api } = useRuntime('ShareScreen');
  const [open, setOpen] = useState(false);
  // Each opening is a form of its own. A dialog that closes stays for the length of its animation,
  // so without the key a quick second opening would find what was typed before.
  const [opening, setOpening] = useState(0);
  const client = api.screens;
  if (!client?.share || !FEATURES.every((key) => features.includes(key))) return null;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setOpening((n) => n + 1);
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" variant="outline" className={TOUCH}>
          {t('form.share')}
        </Button>
      </DialogTrigger>
      <DialogContent
        closeLabel={t('common:close')}
        aria-describedby={undefined}
        className="max-h-[calc(100dvh-2rem)] grid-cols-1 overflow-y-auto bg-card"
      >
        <DialogHeader>
          <DialogTitle>{t('form.heading')}</DialogTitle>
        </DialogHeader>
        <ShareForm
          key={opening}
          screen={screen}
          client={client}
          ownSharesHref={ownSharesHref}
          onClose={() => setOpen(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

type FormProps = {
  screen: ScreenDoc;
  client: ShareClient;
  ownSharesHref: string | undefined;
  onClose: () => void;
};

function ShareForm({ screen, client, ownSharesHref, onClose }: FormProps) {
  const { t, i18n } = useTranslation(['sharing', 'records', 'common']);
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const [fields, setFields] = useState<Fields>(EMPTY);
  const [problems, setProblems] = useState<Problems>({});
  /** Counts the presses that were answered with a problem, so that each is said anew. */
  const [refusals, setRefusals] = useState(0);
  /** The command of a press nobody knows the end of. */
  const [unknown, setUnknown] = useState<string | null>(null);
  const [done, setDone] = useState<{ sent: ShareInput; answer: ShareAnswer } | null>(null);

  // The server answers a known command with the first share and compares nothing, so an id stands
  // for exactly what was in the form: any change of it, of the language or of the screen makes a
  // new one, and only a further press with nothing changed sends the same again. The screen is
  // compared by what it holds, because a parent may hand in a new object at every render.
  const [command, setCommand] = useState(newCommand);
  const holds = useMemo(() => hashKey([screen]), [screen]);
  const made = `${i18n.language} ${holds}`;
  const [madeOf, setMadeOf] = useState(made);
  if (madeOf !== made) {
    setMadeOf(made);
    setCommand(newCommand());
  }

  const { mutate, isPending: sending } = useMutation({
    mutationFn: (input: ShareInput) => client.share(input),
    // At once or not at all: a press kept until the connection returns would share after the
    // dialog was closed, without a word.
    networkMode: 'always',
    retry: false,
    // The input holds addresses and a note: it goes with the form, not five minutes later.
    gcTime: 0,
  });
  /** True from the press on; `sending` is known only at the next render. */
  const busy = useRef(false);

  function change(next: Partial<Fields>) {
    // What is being sent stays what is on the screen: its answer is about it.
    if (busy.current) return;
    setFields((was) => ({ ...was, ...next }));
    setCommand(newCommand());
    // What was said of a field is over once it changes; another way to share changes them all.
    setProblems((was) => {
      if ('kind' in next || 'to' in next) return was.title ? { title: was.title } : {};
      const left = { ...was };
      for (const key of Object.keys(next) as (keyof typeof next)[]) {
        if (key !== 'to') delete left[key];
      }
      return left;
    });
  }

  function say(found: Problems) {
    setProblems(found);
    setRefusals((n) => n + 1);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    // React hands an event through a dialog to its parents: a form around "Share" is not meant.
    event.stopPropagation();
    if (busy.current) return;
    const found = problemsOf(fields);
    if (Object.keys(found).length > 0) {
      say(found);
      return;
    }
    busy.current = true;
    setProblems({});
    setUnknown(null);
    // The callbacks of `mutate` are not called once this form is gone: a late answer changes
    // nothing in a form opened since.
    mutate(inputOf(fields, { screen, lang: i18n.language, commandId: command }), {
      onSuccess: (answer, sent) => setDone({ sent, answer }),
      onError: (error, sent) => {
        const outcome = outcomeOf(error, sent, (key) => i18n.exists(key));
        if (outcome === 'unknown') setUnknown(sent.commandId);
        else say(outcome);
        if (refusesCommand(error)) setCommand(newCommand());
      },
      onSettled: () => {
        busy.current = false;
      },
    });
  }

  // To the first field that is wrong; a problem above the buttons leaves the focus where it is.
  useEffect(() => {
    if (refusals === 0) return;
    form.current
      ?.querySelector<HTMLElement>(
        ':is(input, textarea)[aria-invalid="true"], [role="radiogroup"][aria-invalid="true"] input:checked',
      )
      ?.focus();
  }, [refusals]);

  const ownShares = (text: string) =>
    ownSharesHref ? (
      <OwnShares href={ownSharesHref} onLeave={onClose}>
        {text}
      </OwnShares>
    ) : null;

  if (done) {
    return (
      <Done sent={done.sent} answer={done.answer} onClose={onClose}>
        {ownShares(t('form.ownShares'))}
      </Done>
    );
  }

  const mail = byMail(fields);
  const errorId = (place: string) => `${id}-${place}-error`;
  const said = (place: keyof Problems) => (
    <Said key={refusals} id={errorId(place)} problems={problems[place]} />
  );
  /** What ties a field to its hints and, while there is one, to its error. */
  const tied = (place: keyof Problems, ...hints: string[]) => {
    const wrong = problems[place] !== undefined;
    const ids = [...hints.map((hint) => `${id}-${hint}`), ...(wrong ? [errorId(place)] : [])];
    return {
      'aria-invalid': wrong || undefined,
      'aria-describedby': ids.length > 0 ? ids.join(' ') : undefined,
    };
  };
  const left = Math.max(0, LIMITS.emails - addressesIn(fields.emails).length);

  return (
    <form
      ref={form}
      onSubmit={submit}
      noValidate
      autoComplete="off"
      className="flex min-w-0 flex-col gap-5"
    >
      <Choice
        id={`${id}-kind`}
        label={t('form.what')}
        tied={tied('kind')}
        busy={sending}
        value={fields.kind}
        onChoose={(kind) => change({ kind })}
        options={[
          { value: 'link', label: t('form.link'), help: t('form.linkHelp') },
          { value: 'copy', label: t('form.copy'), help: t('form.copyHelp') },
        ]}
      >
        {said('kind')}
      </Choice>

      {fields.kind === 'link' ? (
        <Choice
          id={`${id}-to`}
          label={t('form.how')}
          tied={{}}
          busy={sending}
          value={fields.to}
          onChoose={(to) => change({ to })}
          options={[
            { value: 'link', label: t('form.toLink') },
            { value: 'email', label: t('form.toEmail') },
          ]}
        />
      ) : null}

      {mail ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-emails`}>{t('form.emails')}</Label>
          <Textarea
            id={`${id}-emails`}
            dir="ltr"
            rows={2}
            inputMode="email"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            aria-required
            readOnly={sending}
            {...tied('emails', 'emails-hint', 'emails-left')}
            value={fields.emails}
            onChange={(e) => change({ emails: e.target.value })}
          />
          <Hint id={`${id}-emails-hint`}>{t('form.emailsHint', { max: LIMITS.emails })}</Hint>
          <Hint id={`${id}-emails-left`}>{t('form.emailsLeft', { count: left })}</Hint>
          {said('emails')}
        </div>
      ) : null}

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-title`}>{t('form.title')}</Label>
        <Input
          id={`${id}-title`}
          type="text"
          dir="auto"
          autoComplete="off"
          readOnly={sending}
          {...tied('title', 'title-hint')}
          value={fields.title}
          onChange={(e) => change({ title: e.target.value })}
        />
        <Hint id={`${id}-title-hint`}>{t('form.titleHint', { max: LIMITS.title })}</Hint>
        {said('title')}
      </div>

      {mail ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-note`}>{t('form.note')}</Label>
          <Textarea
            id={`${id}-note`}
            dir="auto"
            rows={3}
            autoComplete="off"
            readOnly={sending}
            {...tied('note', 'note-hint')}
            value={fields.note}
            onChange={(e) => change({ note: e.target.value })}
          />
          <Hint id={`${id}-note-hint`}>{t('form.noteHint', { max: LIMITS.note })}</Hint>
          {said('note')}
        </div>
      ) : null}

      {problems.form ? (
        <Alert key={refusals} ref={intoView} variant="destructive">
          <AlertDescription>
            {problems.form.map(({ key }) => (
              <p key={key}>{t(key, TEXT_VALUES)}</p>
            ))}
          </AlertDescription>
        </Alert>
      ) : null}
      {unknown !== null ? (
        <Alert ref={intoView}>
          <AlertDescription>
            <p>{t('form.unknown')}</p>
            {/* The promise holds for the same command alone. */}
            <p>{t(unknown === command ? 'form.unknownAgain' : 'form.unknownChanged')}</p>
            {ownShares(t('form.unknownLook'))}
          </AlertDescription>
        </Alert>
      ) : null}

      <DialogFooter>
        <Button type="button" variant="outline" className={TOUCH} onClick={onClose}>
          {t('common:cancel')}
        </Button>
        {/* Not `disabled` while it sends: a disabled button loses the focus. */}
        <Button
          type="submit"
          aria-disabled={sending || undefined}
          className={`aria-disabled:opacity-50 ${TOUCH}`}
        >
          {t('form.share')}
        </Button>
      </DialogFooter>
      <span role="status" className="sr-only">
        {sending ? t('form.sending') : ''}
      </span>
    </form>
  );
}

/** The numbers a text of a problem may name. */
const TEXT_VALUES = {
  emails: LIMITS.emails,
  address: LIMITS.address,
  title: LIMITS.title,
  note: LIMITS.note,
};

function Hint({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="text-[13px] leading-snug text-muted-foreground">
      {children}
    </p>
  );
}

/** What is wrong with a field; an address it is about stands before the text. */
function Said({ id, problems }: { id: string; problems: Problem[] | undefined }) {
  const { t } = useTranslation(['sharing', 'records']);
  if (!problems) return null;
  return (
    <div id={id} role="alert" className="flex flex-col gap-1 text-[13px] text-destructive">
      {problems.map(({ key, address }) => (
        <p key={`${key} ${address ?? ''}`} className="min-w-0 wrap-anywhere">
          {address ? (
            <>
              <strong dir="ltr" className="inline-block max-w-full font-semibold">
                {address}
              </strong>{' '}
            </>
          ) : null}
          {t(key, TEXT_VALUES)}
        </p>
      ))}
    </div>
  );
}

type Option<V extends string> = { value: V; label: string; help?: string };

function Choice<V extends string>({
  id,
  label,
  tied,
  busy,
  value,
  onChoose,
  options,
  children,
}: {
  id: string;
  label: string;
  tied: { 'aria-invalid'?: true | undefined; 'aria-describedby'?: string | undefined };
  /** While it is sent the choice keeps the focus and stands still. */
  busy: boolean;
  value: V;
  onChoose: (value: V) => void;
  options: Option<V>[];
  children?: ReactNode;
}) {
  return (
    <div
      role="radiogroup"
      aria-labelledby={`${id}-label`}
      {...tied}
      className="flex min-w-0 flex-col gap-3"
    >
      <p id={`${id}-label`} className="text-sm leading-none font-medium">
        {label}
      </p>
      {options.map((option) => {
        const own = `${id}-${option.value}`;
        return (
          <div key={option.value} className="flex items-start gap-2.5">
            <input
              type="radio"
              id={own}
              name={id}
              value={option.value}
              checked={value === option.value}
              aria-disabled={busy || undefined}
              onChange={() => onChoose(option.value)}
              aria-describedby={option.help ? `${own}-help` : undefined}
              className="mt-0.5 size-4 shrink-0 accent-primary"
            />
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor={own} className="text-sm font-medium">
                {option.label}
              </label>
              {option.help ? <Hint id={`${own}-help`}>{option.help}</Hint> : null}
            </div>
          </div>
        );
      })}
      {children}
    </div>
  );
}

/** A link to the person's own shares, opened by the app's router. */
function OwnShares({
  href,
  onLeave,
  children,
}: {
  href: string;
  onLeave: () => void;
  children: ReactNode;
}) {
  const { navigate } = useRuntime('ShareScreen');
  return (
    <a
      href={href}
      className="text-sm font-medium text-primary underline underline-offset-4"
      onClick={(event) => {
        const to = inAppHref(event);
        if (to === null) return;
        event.preventDefault();
        onLeave();
        navigate(to);
      }}
    >
      {children}
    </a>
  );
}

/** What came of it. The focus goes to its text: the button that had it is gone. */
function Done({
  sent,
  answer,
  onClose,
  children,
}: {
  sent: ShareInput;
  answer: ShareAnswer;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation(['sharing', 'common']);
  const text = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => text.current?.focus(), []);
  const link = sent.to === 'link' && answer.path !== null ? answer.path : null;
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <p ref={text} tabIndex={-1} className="text-sm outline-none">
        {link === null ? t('form.mailing') : t('form.ready')}
      </p>
      {link === null ? null : <Address address={new URL(link, window.location.origin).href} />}
      {children ? <p>{children}</p> : null}
      <DialogFooter>
        <Button type="button" variant="outline" className={TOUCH} onClick={onClose}>
          {t('common:close')}
        </Button>
      </DialogFooter>
    </div>
  );
}

/** The address of the share, and a button that copies it and says whether it worked. */
function Address({ address }: { address: string }) {
  const { t } = useTranslation('sharing');
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState<'copied' | 'selected' | null>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
      setCopied('copied');
    } catch {
      // No clipboard, or not allowed: the person copies what is selected.
      field.current?.focus();
      field.current?.select();
      setCopied('selected');
    }
  }
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{t('form.address')}</Label>
      <div className="flex gap-2">
        <Input
          ref={field}
          id={id}
          type="text"
          dir="ltr"
          readOnly
          value={address}
          className={TOUCH}
        />
        <Button type="button" variant="outline" className={TOUCH} onClick={() => void copy()}>
          {t('form.copyAddress')}
        </Button>
      </div>
      <p role="status" className="min-h-5 text-[13px] text-muted-foreground">
        {copied === null ? '' : t(copied === 'copied' ? 'form.copied' : 'form.notCopied')}
      </p>
    </div>
  );
}
