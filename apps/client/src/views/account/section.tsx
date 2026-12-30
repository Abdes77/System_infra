// What the sections of the account page share: the card of a section, the question before a change,
// and one call at a time with what it was refused for.
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@erp/ui';
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { againWindow, signInAgain } from '../../sign-in-again';
import type { Refusal } from './account-calls';

export function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <Card className="gap-4">
        <CardHeader>
          <CardTitle>
            <h2 id={id}>{title}</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col items-start gap-3">{children}</CardContent>
      </Card>
    </section>
  );
}

/** What is said under a button: a refusal, or that the person has signed in and presses again. */
export type Said = Exclude<Refusal, 'old' | 'between'> | 'again' | 'exists' | 'closed' | null;

export function Message({ said, id }: { said: Said; id?: string }) {
  const { t } = useTranslation('auth');
  if (!said) return null;
  const quiet = said === 'again' || said === 'closed';
  return (
    <p
      id={id}
      role={quiet ? 'status' : 'alert'}
      className={`text-sm ${quiet ? '' : 'text-destructive'}`}
    >
      {t(`account.problem.${said}`)}
    </p>
  );
}

/**
 * One call at a time. A sign-in that is too old opens the window to sign in again over the page;
 * afterwards the person presses again. Where no window opens (they signed in there a moment ago,
 * so once more would not help) the page says that it did not work, as it does for a call that
 * broke off: no press goes unanswered. `alive`: the page may be another person's by the time an
 * answer arrives, and then it is not looked at.
 */
export function useCall() {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said>(null);
  const alive = useRef(true);
  const running = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  async function run(work: (live: () => boolean) => Promise<Refusal | Said | 'ok'>): Promise<void> {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setSaid(null);
    const live = () => alive.current;
    try {
      // A piece of the page that could not be loaded, or an answer that could not be read.
      const out = await work(live).catch(() => 'general' as const);
      if (!live()) return;
      if (out === 'old') {
        const asking = signInAgain();
        // Read at once: the window is open as soon as it is asked for, or it will not open.
        const shown = againWindow() !== null;
        const done = await asking;
        if (!live()) return;
        if (done) setSaid('again');
        else if (!shown) setSaid('general');
      } else if (out !== 'ok' && out !== 'between') setSaid(out);
    } finally {
      running.current = false;
      if (live()) setBusy(false);
    }
  }
  return { busy, said, setSaid, run };
}

interface QuestionProps {
  title: string;
  text: ReactNode;
  confirm: string;
  busy: boolean;
  onConfirm: () => void;
  onClose: () => void;
  children?: ReactNode;
}

/** Asks before a change and says what follows. */
export function Question(props: QuestionProps) {
  const { title, text, confirm, busy, onConfirm, onClose, children } = props;
  const { t } = useTranslation(['auth', 'common']);
  function submit(event: FormEvent): void {
    event.preventDefault();
    onConfirm();
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        closeLabel={t('common:close')}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        onInteractOutside={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{text}</DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-3" onSubmit={submit}>
          {children}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={onClose}>
              {t('common:cancel')}
            </Button>
            <Button type="submit" disabled={busy}>
              {confirm}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
