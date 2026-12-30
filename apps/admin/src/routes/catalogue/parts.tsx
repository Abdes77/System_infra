// What the three parts of `/catalogue` draw alike: the links between them, the result of the last
// change, an answer that is no longer the newest, and a value with its label. Everything comes by
// props (QU19.20).
import { useTranslation } from '@erp/i18n';
import { Button, cn, inAppHref } from '@erp/ui';
import type { ReactNode } from 'react';
import { useFormat } from '../operations/format';

export type Part = 'releases' | 'changes' | 'removals';

/** One read of the server: its states, and since when it could not be read again (ms, or null). */
export interface Read<T> {
  data: T | undefined;
  error: unknown;
  isError: boolean;
  refetch: () => unknown;
  staleSince: number | null;
}

export function PartLinks({
  current,
  hrefs,
  onNavigate,
}: {
  current: Part;
  hrefs: Record<Part, string>;
  onNavigate: (href: string) => void;
}) {
  const { t } = useTranslation('admin');
  return (
    <nav aria-label={t('catalogue.parts.label')} className="flex flex-wrap gap-2">
      {(['releases', 'changes', 'removals'] as const).map((part) => (
        <Button key={part} asChild variant={part === current ? 'default' : 'outline'}>
          <a
            href={hrefs[part]}
            aria-current={part === current ? 'page' : undefined}
            onClick={(event) => {
              const path = inAppHref(event);
              if (path === null) return;
              event.preventDefault();
              onNavigate(path);
            }}
          >
            {t(`catalogue.parts.${part}`)}
          </a>
        </Button>
      ))}
    </nav>
  );
}

/** What the last change came to. `warning`: it was refused, or did less than one may think. */
export interface ToldMessage {
  tone: 'done' | 'warning';
  text: string;
}

/** Both regions stand before a text comes, and stay readable while a closing question hides the page. */
export function Told({ told }: { told: ToldMessage | null }) {
  const done = told?.tone === 'done' ? told.text : '';
  const warning = told?.tone === 'warning' ? told.text : '';
  const look = (text: string) =>
    text === '' ? 'sr-only' : 'm-0 rounded-xl border bg-card p-3 text-sm break-words';
  return (
    <>
      <p role="status" aria-live="polite" data-slot="told-done" className={look(done)}>
        {done}
      </p>
      <p
        role="alert"
        aria-live="assertive"
        data-slot="told-warning"
        className={cn(look(warning), warning !== '' && 'border-destructive font-semibold')}
      >
        {warning}
      </p>
    </>
  );
}

/** The question before a change is undone. */
export interface UndoQuestion<T> {
  open: boolean;
  /** The row as it was shown when the question opened. */
  about: T | null;
  busy: boolean;
  problem: string | undefined;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}

/** Says that the newest read failed and of when the shown answer is. */
export function Stale({ read }: { read: Read<unknown> }) {
  const { t } = useTranslation('admin');
  const { when } = useFormat();
  if (read.staleSince === null) return null;
  return (
    <div role="alert" data-slot="stale" className="flex flex-wrap items-center gap-3">
      <p className="m-0 text-sm">
        {t('catalogue.stale', { time: when(new Date(read.staleSince).toISOString()) })}
      </p>
      <Button type="button" variant="outline" onClick={() => void read.refetch()}>
        {t('pageParts.retry')}
      </Button>
    </div>
  );
}

/** A value with its label, inside a `dl`. */
export function Cell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 text-sm">
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd className="m-0 wrap-anywhere">{children}</dd>
    </div>
  );
}

/** The card of one row; it takes the focus when the button that had it is gone. */
export const CARD =
  'flex min-w-0 flex-col gap-3 rounded-[14px] border bg-card p-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50';
