// The states the blocks of the inbox and the meetings share (TUI17): one muted sentence in a card,
// with at most one outline button.
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import type { ReactNode } from 'react';

/** The catalog namespace of the block that shows the state; `inbox` when not given. */
type Namespace = 'inbox' | 'meetings';

interface Action {
  label: string;
  onPress(): void;
}

function State({
  text,
  extra,
  action,
  role,
}: {
  text: string;
  extra?: ReactNode;
  action?: Action;
  role?: 'alert';
}) {
  return (
    <div
      role={role}
      className="flex flex-col items-start gap-2 rounded-[12px] border border-border bg-card p-4 text-sm text-muted-foreground"
    >
      <p>{text}</p>
      {extra}
      {action && (
        <Button type="button" variant="outline" className="max-md:h-11" onClick={action.onPress}>
          {action.label}
        </Button>
      )}
    </div>
  );
}

/** `hint` is for a member who may customize; the default is the catalog's. */
export function NotSetUp({
  mayCustomize,
  hint,
  ns = 'inbox',
}: {
  mayCustomize: boolean;
  hint?: ReactNode;
  ns?: Namespace;
}) {
  const { t } = useTranslation(ns);
  if (!mayCustomize) return <State text={t('notSetUp.member')} />;
  // An administrator is not told to ask one: the hint takes the sentence's place.
  return hint ? (
    <State text={t('notSetUp.title')} extra={hint} />
  ) : (
    <State text={t('notSetUp.admin')} />
  );
}

export function NoRight({ ns = 'inbox' }: { ns?: Namespace }) {
  const { t } = useTranslation(ns);
  return <State text={t('noRight')} />;
}

export function Empty({ text, action }: { text: string; action?: Action }) {
  return <State text={text} action={action} />;
}

export function LoadError({ onRetry, ns = 'inbox' }: { onRetry(): void; ns?: Namespace }) {
  const { t } = useTranslation(ns);
  return (
    <State
      role="alert"
      text={t('loadFailed')}
      action={{ label: t('tryAgain'), onPress: onRetry }}
    />
  );
}

export function MissingFields({ ns = 'inbox' }: { ns?: Namespace }) {
  const { t } = useTranslation(ns);
  return <State text={t('missingFields')} />;
}
