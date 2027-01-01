// The currencies in use, in their order: add, move and remove. `money.currencies.set` replaces the
// whole list and has no version, so each change waits for the one before it, reads the list again
// and applies itself to what is stored then. The page draws the change at once.
import { useTranslation } from '@erp/i18n';
import { CURRENCY_CODES } from '@erp/money';
import { MONEY_MUTATION, ownCache } from '@erp/runtime';
import { Alert, AlertDescription, Badge, Button, Label } from '@erp/ui';
import { SELECT_CLASS } from '@erp/ui/page-parts';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { api, queryClient } from '../../../api';
import { currencyName, currencyOptions } from '../parts/countries';
import { type PageState, PageStateView } from '../parts/PageFrame';
import { CONTEXT_KEY, contextQuery, LIST_KEY, listQuery, TABLE_KEY } from './queries';
import { listErrorKey, SECTION_HELP, SECTION_TITLE } from './texts';

type Change = { kind: 'add' | 'remove' | 'up' | 'down'; code: string };
/** A change with the app's cache as the person who made it may use it. */
type Sent = Change & { cache: ReturnType<typeof ownCache> };

/** The list after a change. A change that no longer fits leaves it as it is. */
function apply(codes: readonly string[], { kind, code }: Change): string[] {
  const next = [...codes];
  const at = next.indexOf(code);
  if (kind === 'add') return at < 0 ? [...next, code] : next;
  if (at < 0) return next;
  if (kind === 'remove') next.splice(at, 1);
  else {
    const to = kind === 'up' ? at - 1 : at + 1;
    if (to >= 0 && to < next.length) {
      next.splice(at, 1);
      next.splice(to, 0, code);
    }
  }
  return next;
}

type Focus = { kind: Change['kind']; code: string; index: number };
type Stored = Awaited<ReturnType<typeof api.money.currencies.list>>;

export function UsedCurrencies({ allowed }: { allowed: boolean }) {
  const { t, i18n } = useTranslation('money');
  const lang = i18n.language;
  const ids = useId();
  const listing = useQuery(
    { ...listQuery(), enabled: allowed, refetchOnMount: false, retryOnMount: false },
    queryClient,
  );
  const context = useQuery(
    { ...contextQuery(), enabled: allowed, refetchOnMount: false, retryOnMount: false },
    queryClient,
  );
  const [choice, setChoice] = useState('');
  const [error, setError] = useState<string | null>(null);
  /** Changes that have not finished: the list is read again after the last. */
  const waiting = useRef(0);
  /** The list as the server last answered it, for when a change fails and so does the next read. */
  const known = useRef<Stored | undefined>(undefined);
  const focus = useRef<Focus | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const change = useMutation({
    mutationKey: [MONEY_MUTATION, 'currencies', 'set'],
    scope: { id: 'money-currencies' },
    mutationFn: async (next: Sent) => {
      const stored = await api.money.currencies.list();
      // Somebody else signed in while the list was read: the change is not theirs.
      if (!next.cache.mine()) throw new Error('Somebody else is signed in');
      known.current = stored;
      const codes = apply(stored.enabled, next);
      if (codes.join() !== stored.enabled.join()) {
        known.current = await api.money.currencies.set({ codes });
      }
    },
    onError: (failure) => setError(listErrorKey(failure)),
    onSettled: async (_done, _error, { cache }) => {
      waiting.current -= 1;
      if (waiting.current > 0) return;
      // Never leave a refused change drawn as if it were stored.
      if (known.current) cache.setQueryData<Stored>(LIST_KEY, known.current);
      await Promise.all(
        [LIST_KEY, CONTEXT_KEY, TABLE_KEY].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
    },
  });

  const enabled = listing.data?.enabled;

  // The button that was pressed may have moved or gone: put the focus where the person was.
  useEffect(() => {
    const wanted = focus.current;
    if (!wanted || !enabled) return;
    focus.current = null;
    const rows = [...(box.current?.querySelectorAll<HTMLElement>('[data-currency]') ?? [])];
    const button = (row: HTMLElement | undefined, action: string) =>
      row?.querySelector<HTMLElement>(`[data-action="${action}"]`);
    let target: HTMLElement | null | undefined;
    if (wanted.kind === 'remove') {
      const near = rows.slice(wanted.index).concat(rows.slice(0, wanted.index).reverse());
      target = near.map((row) => button(row, 'remove')).find(Boolean);
      target ??= box.current?.querySelector('select');
    } else {
      const row = rows.find((r) => r.dataset.currency === wanted.code);
      target = button(row, wanted.kind);
      if (target?.getAttribute('aria-disabled') === 'true') {
        target = button(row, wanted.kind === 'up' ? 'down' : 'up');
      }
    }
    target?.focus();
  }, [enabled]);

  function run(next: Change) {
    setError(null);
    // A read under way would bring back the order from before this change.
    void queryClient.cancelQueries({ queryKey: LIST_KEY });
    if (waiting.current === 0) known.current = queryClient.getQueryData<Stored>(LIST_KEY);
    waiting.current += 1;
    queryClient.setQueryData<Stored>(LIST_KEY, (stored) =>
      stored ? { ...stored, enabled: apply(stored.enabled, next) } : stored,
    );
    change.mutate({ ...next, cache: ownCache(queryClient) });
  }

  /** The newest list, which may be ahead of the one drawn. */
  const latest = () => queryClient.getQueryData<Stored>(LIST_KEY)?.enabled ?? [];

  function move(kind: 'up' | 'down', code: string) {
    const codes = latest();
    if (apply(codes, { kind, code }).join() === codes.join()) return;
    focus.current = { kind, code, index: codes.indexOf(code) };
    run({ kind, code });
  }

  const bases = [
    ...new Set(context.data?.entities.filter((e) => !e.archived).map((e) => e.baseCurrency)),
  ];
  const state: PageState =
    enabled && context.data
      ? { kind: 'ready' }
      : listing.isError || context.isError
        ? {
            kind: 'error',
            text: t('currencies.loadFailed'),
            onRetry: () => {
              void listing.refetch();
              void context.refetch();
            },
          }
        : { kind: 'loading' };

  const named = (code: string) => t('currencies.name', { name: currencyName(code, lang), code });
  const options = currencyOptions(
    CURRENCY_CODES.filter((code) => !enabled?.includes(code) && !bases.includes(code)),
    lang,
  );
  const chosen = options.some((o) => o.value === choice) ? choice : '';
  const others = bases.filter((code) => !enabled?.includes(code));

  const button = (
    code: string,
    action: 'up' | 'down' | 'remove',
    label: string,
    off: boolean,
    onClick: () => void,
  ) => (
    <Button
      type="button"
      size="sm"
      variant="outline"
      data-action={action}
      aria-label={`${label}: ${named(code)}`}
      aria-disabled={off || undefined}
      className="aria-disabled:opacity-50"
      onClick={() => {
        if (!off) onClick();
      }}
    >
      {label}
    </Button>
  );

  const row = (code: string, buttons: React.ReactNode) => (
    <li
      key={code}
      data-currency={code}
      className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5 first:border-t-0"
    >
      <span className="flex min-w-0 flex-wrap items-center gap-2 text-sm font-bold">
        {named(code)}
        {bases.includes(code) ? (
          <Badge variant="secondary">{t('currencies.alwaysUsable')}</Badge>
        ) : null}
      </span>
      {buttons}
    </li>
  );

  return (
    <section
      data-slot="used-currencies"
      aria-labelledby={`${ids}-title`}
      className="flex flex-col gap-3"
    >
      <div className="flex flex-col gap-0.5">
        <h2 id={`${ids}-title`} className={SECTION_TITLE}>
          {t('currencies.used')}
        </h2>
        <p className={SECTION_HELP}>{t('currencies.usedHelp')}</p>
      </div>
      <PageStateView state={state}>
        <div ref={box} className="flex flex-col gap-3">
          {enabled?.length === 0 && others.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('currencies.empty')}</p>
          ) : (
            <ul
              aria-label={t('currencies.used')}
              className="rounded-xl border bg-card text-card-foreground"
            >
              {others.map((code) => row(code, null))}
              {enabled?.map((code, i) =>
                row(
                  code,
                  <span className="flex flex-wrap gap-2">
                    {button(code, 'up', t('currencies.up'), i === 0, () => move('up', code))}
                    {button(code, 'down', t('currencies.down'), i === enabled.length - 1, () =>
                      move('down', code),
                    )}
                    {bases.includes(code)
                      ? null
                      : button(code, 'remove', t('currencies.remove'), false, () => {
                          focus.current = { kind: 'remove', code, index: i };
                          run({ kind: 'remove', code });
                        })}
                  </span>,
                ),
              )}
            </ul>
          )}
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex w-72 max-w-full flex-col gap-1.5">
              <Label htmlFor={`${ids}-add`}>{t('currencies.addLabel')}</Label>
              <select
                id={`${ids}-add`}
                name="currency"
                className={SELECT_CLASS}
                value={chosen}
                onChange={(event) => setChoice(event.target.value)}
              >
                <option value="">{t('currencies.choose')}</option>
                {options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {t('currencies.name', { name: o.label, code: o.value })}
                  </option>
                ))}
              </select>
            </div>
            <Button
              type="button"
              aria-disabled={chosen === '' || undefined}
              className="aria-disabled:opacity-50"
              onClick={() => {
                if (chosen === '' || latest().includes(chosen)) return;
                run({ kind: 'add', code: chosen });
                setChoice('');
              }}
            >
              {t('currencies.add')}
            </Button>
          </div>
          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{t(error)}</AlertDescription>
            </Alert>
          ) : null}
        </div>
      </PageStateView>
    </section>
  );
}
