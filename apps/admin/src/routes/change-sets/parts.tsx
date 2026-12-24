// Parts that the list, the page of one change set and the form draw: a link of the app, the issues
// of the server in words and the list of operations. Everything comes by props (QU19.20).
import { useTranslation } from '@erp/i18n';
import { Button, inAppHref } from '@erp/ui';
import type { ReactNode } from 'react';
import type { Op } from './ops';
import { issuePlace, issueWords } from './words';

export function AppLink({
  href,
  onNavigate,
  children,
}: {
  href: string;
  onNavigate: (href: string) => void;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      className="inline-flex min-h-11 w-fit max-w-full items-center rounded-md text-sm font-semibold break-words underline underline-offset-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      onClick={(event) => {
        const path = inAppHref(event);
        if (path === null) return;
        event.preventDefault();
        onNavigate(path);
      }}
    >
      {children}
    </a>
  );
}

export function Issues({
  label,
  issues,
}: {
  label: string;
  issues: readonly { path: string; code: string }[];
}) {
  const { t } = useTranslation('admin');
  return (
    <ul aria-label={label} className="m-0 flex list-disc flex-col gap-1 ps-5 text-sm break-words">
      {issues.map((issue, at) => {
        const place = issuePlace(issue.path, t);
        return (
          <li key={at}>
            {issueWords(issue.code, t)}
            {place === null ? null : <span className="text-muted-foreground"> ({place})</span>}
          </li>
        );
      })}
    </ul>
  );
}

export interface OpItem {
  uid: string;
  op: Op;
  /** What the server refused about this operation, in words. */
  refused?: string | undefined;
}

/** The operations in their order; with `edit`, each can be moved and removed. */
export function OpList({
  items,
  edit,
}: {
  items: readonly OpItem[];
  edit?: { move: (uid: string, by: -1 | 1) => void; remove: (uid: string) => void } | undefined;
}) {
  const { t } = useTranslation('admin');
  return (
    <ol
      aria-label={t('changeSets.ops.list')}
      className="m-0 flex min-w-0 list-none flex-col gap-2 p-0"
    >
      {items.map(({ uid, op, refused }, index) => {
        const number = index + 1;
        return (
          <li
            key={uid}
            data-op={uid}
            className="flex min-w-0 flex-col gap-2 rounded-[14px] border bg-card p-3 text-sm"
          >
            <p className="m-0 font-semibold break-words">
              {number}.{' '}
              {op.op === 'add'
                ? t('changeSets.ops.add', {
                    kind: t(`changeSets.kind.${op.object.kind}`),
                    key: op.object.key,
                  })
                : t(`changeSets.ops.${op.op}`, { id: op.id })}
            </p>
            <details className="min-w-0">
              <summary className="cursor-pointer py-3 text-muted-foreground md:py-1">
                {t('changeSets.ops.asJson', { number })}
              </summary>
              <pre className="m-0 text-[13px] break-all whitespace-pre-wrap">
                {JSON.stringify(op, null, 2)}
              </pre>
            </details>
            {refused ? (
              <p
                role="alert"
                data-slot="op-refused"
                // Takes the focus after a refused save, as a refused field does.
                data-invalid="true"
                tabIndex={-1}
                className="m-0 text-destructive"
              >
                {refused}
              </p>
            ) : null}
            {edit ? (
              <div className="flex flex-wrap gap-2">
                {/* Stays enabled at the ends: a disabled button would lose the focus. */}
                <Button
                  type="button"
                  variant="outline"
                  data-act="up"
                  aria-disabled={index === 0 || undefined}
                  aria-label={t('changeSets.ops.upN', { number })}
                  onClick={() => (index === 0 ? undefined : edit.move(uid, -1))}
                >
                  {t('changeSets.ops.up')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  data-act="down"
                  aria-disabled={index === items.length - 1 || undefined}
                  aria-label={t('changeSets.ops.downN', { number })}
                  onClick={() => (index === items.length - 1 ? undefined : edit.move(uid, 1))}
                >
                  {t('changeSets.ops.down')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  data-act="remove"
                  aria-label={t('changeSets.ops.removeN', { number })}
                  onClick={() => edit.remove(uid)}
                >
                  {t('changeSets.ops.remove')}
                </Button>
              </div>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
