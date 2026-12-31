// The rates entered by hand (`money.rates.list`): filtered by two currencies, loaded page by page,
// added in a drawer and removed after a question. A rate means 1 base = rate quote.
import { formatDate } from '@erp/blocks';
import { useTranslation } from '@erp/i18n';
import { CURRENCY_CODES, isRate } from '@erp/money';
import { MONEY_MUTATION } from '@erp/runtime';
import {
  Alert,
  AlertDescription,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
} from '@erp/ui';
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { api, queryClient } from '../../../api';
import { SELECT_CLASS } from '../parts/controls';
import { currencyOptions } from '../parts/countries';
import { FormDrawer } from '../parts/FormDrawer';
import { type PageState, PageStateView } from '../parts/PageFrame';
import { useReturnFocus } from '../parts/return-focus';
import {
  NO_FILTER,
  namesARate,
  RATES_KEY,
  type RateFilter,
  rateOfDayQuery,
  ratesQuery,
  TABLE_KEY,
} from './queries';
import { Rows } from './Rows';
import { formatRate, parseRate } from './rate-input';
import {
  cursorRefused,
  type RateField,
  rateErrorKey,
  rateRefusal,
  SECTION_HELP,
  SECTION_TITLE,
} from './texts';

type Rate = Awaited<ReturnType<typeof api.money.rates.list>>['rates'][number];

const keyOf = (r: Rate) => `${r.rateType}:${r.base}:${r.quote}:${r.day}`;

const refreshRates = () =>
  Promise.all(
    [RATES_KEY, TABLE_KEY].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
  );

/** A select of every currency; `blank` is its first, empty option. */
function CurrencySelect({ blank, ...props }: React.ComponentProps<'select'> & { blank: string }) {
  const { t, i18n } = useTranslation('money');
  return (
    <select {...props} className={SELECT_CLASS}>
      <option value="">{blank}</option>
      {currencyOptions(CURRENCY_CODES, i18n.language).map((o) => (
        <option key={o.value} value={o.value}>
          {t('currencies.name', { name: o.label, code: o.value })}
        </option>
      ))}
    </select>
  );
}

export function HandRates({
  allowed,
  onAdd,
  notice,
}: {
  allowed: boolean;
  onAdd: () => void;
  /** What to say after a rate was added; takes the focus when its opener is gone. */
  notice: React.ReactNode;
}) {
  const { t, i18n } = useTranslation('money');
  const lang = i18n.language;
  const ids = useId();
  const [filter, setFilter] = useState<RateFilter>(NO_FILTER);
  const listing = useInfiniteQuery(
    {
      ...ratesQuery(filter),
      enabled: allowed,
      // The first page came with the route; a changed filter reads by itself.
      refetchOnMount: false,
      retryOnMount: false,
    },
    queryClient,
  );
  const [restarted, setRestarted] = useState(false);
  const [asked, setAsked] = useState<Rate | null>(null);
  const [asking, setAsking] = useState(false);
  const [removed, setRemoved] = useState<string | null>(null);
  const { onOpenAutoFocus, onCloseAutoFocus } = useReturnFocus();
  const list = useRef<HTMLDivElement>(null);
  const said = useRef<HTMLParagraphElement>(null);
  const moreUsed = useRef(false);

  const remove = useMutation({
    mutationKey: [MONEY_MUTATION, 'rates', 'remove'],
    mutationFn: ({ rateType, base, quote, day }: Rate) =>
      api.money.rates.remove({ rateType, base, quote, day }),
    onSuccess: async (gone) => {
      await refreshRates();
      setAsking(false);
      setRemoved(t('rates.removed', { base: gone.base, quote: gone.quote }));
    },
    onError: () => refreshRates(),
  });
  const refusal = remove.error ? rateRefusal(remove.error) : null;

  const rates = listing.data?.pages.flatMap((page) => page.rates);
  const filtered = filter.base !== '' || filter.quote !== '';
  const state: PageState = rates
    ? rates.length === 0
      ? { kind: 'empty', text: t(filtered ? 'rates.noMatch' : 'rates.handEmpty') }
      : { kind: 'ready' }
    : listing.isError
      ? { kind: 'error', text: t('rates.listFailed'), onRetry: () => void listing.refetch() }
      : { kind: 'loading' };

  // The row the question was opened from is gone: the focus goes to what says so.
  useEffect(() => {
    if (removed && !asking) said.current?.focus();
  }, [removed, asking]);

  // "Load more" goes with the last page: the person goes on at the list.
  useEffect(() => {
    if (listing.hasNextPage || !moreUsed.current) return;
    moreUsed.current = false;
    if (document.activeElement === document.body) list.current?.focus();
  }, [listing.hasNextPage]);

  async function more() {
    if (listing.isFetchingNextPage) return;
    setRestarted(false);
    moreUsed.current = true;
    const result = await listing.fetchNextPage();
    if (result.isError && cursorRefused(result.error)) {
      setRestarted(true);
      await listing.refetch();
    }
  }

  const choose = (side: keyof RateFilter, code: string) => {
    setRestarted(false);
    setRemoved(null);
    setFilter((f) => ({ ...f, [side]: code }));
  };

  /** Not while it is removed: a refusal would be told to nobody, or close the next question. */
  function closeQuestion() {
    if (!remove.isPending) setAsking(false);
  }

  const reads = (r: Rate) =>
    t('rates.reads', { base: r.base, rate: formatRate(r.rate, lang), quote: r.quote });

  return (
    <section
      data-slot="hand-rates"
      aria-labelledby={`${ids}-title`}
      className="flex flex-col gap-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 id={`${ids}-title`} className={SECTION_TITLE}>
            {t('rates.hand')}
          </h2>
          <p className={SECTION_HELP}>{t('rates.which')}</p>
        </div>
        <Button type="button" onClick={onAdd}>
          {t('rates.add')}
        </Button>
      </div>
      {notice}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {(['base', 'quote'] as const).map((side) => (
          <div key={side} className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-${side}`}>{t(`rates.filter.${side}`)}</Label>
            <CurrencySelect
              id={`${ids}-${side}`}
              name={`filter-${side}`}
              blank={t('rates.filter.any')}
              value={filter[side]}
              onChange={(event) => choose(side, event.target.value)}
            />
          </div>
        ))}
      </div>
      <div ref={list} tabIndex={-1} className="flex flex-col items-start gap-3 outline-none">
        <div className="w-full">
          <PageStateView state={state}>
            <Rows
              label={t('rates.hand')}
              columns={[
                t('rates.columns.rate'),
                t('rates.columns.day'),
                t('rates.columns.note'),
                t('rates.columns.actions'),
              ]}
              rows={(rates ?? []).map((r) => ({
                key: keyOf(r),
                head: <bdi>{reads(r)}</bdi>,
                cells: [
                  formatDate(r.day, lang),
                  r.note === '' ? null : (
                    <span className="break-words text-muted-foreground">{r.note}</span>
                  ),
                  <Button
                    key="remove"
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={`${t('rates.remove')}: ${reads(r)}, ${formatDate(r.day, lang)}`}
                    onClick={() => {
                      remove.reset();
                      setRemoved(null);
                      setAsked(r);
                      setAsking(true);
                    }}
                  >
                    {t('rates.remove')}
                  </Button>,
                ],
              }))}
            />
          </PageStateView>
        </div>
        {restarted ? (
          <p role="status" className="text-sm">
            {t(rateErrorKey('invalid_cursor'))}
          </p>
        ) : null}
        {listing.isFetchNextPageError && !restarted ? (
          <Alert variant="destructive">
            <AlertDescription>{t('rates.moreFailed')}</AlertDescription>
          </Alert>
        ) : null}
        {listing.hasNextPage ? (
          <Button
            type="button"
            variant="outline"
            aria-disabled={listing.isFetchingNextPage || undefined}
            className="aria-disabled:opacity-50"
            onClick={() => void more()}
          >
            {t('rates.more')}
          </Button>
        ) : null}
      </div>
      {removed ? (
        <p ref={said} role="status" tabIndex={-1} className="text-sm">
          {removed}
        </p>
      ) : null}
      <Dialog open={asking} onOpenChange={(open) => (open ? undefined : closeQuestion())}>
        <DialogContent
          closeLabel={t('common:close')}
          className="bg-card"
          onOpenAutoFocus={onOpenAutoFocus}
          onCloseAutoFocus={(event) => {
            onCloseAutoFocus(event);
            // The row may have gone meanwhile (another person removed it): go on at the list.
            if (document.activeElement === document.body) list.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('rates.removeTitle')}</DialogTitle>
            <DialogDescription>
              {asked
                ? t('rates.removeText', { rate: reads(asked), day: formatDate(asked.day, lang) })
                : null}
            </DialogDescription>
          </DialogHeader>
          {refusal?.general ? (
            <Alert variant="destructive">
              <AlertDescription>{t(refusal.general)}</AlertDescription>
            </Alert>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              aria-disabled={remove.isPending || undefined}
              className="aria-disabled:opacity-50"
              onClick={closeQuestion}
            >
              {t('common:cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              aria-disabled={remove.isPending || undefined}
              className="aria-disabled:opacity-50"
              onClick={() => {
                if (asked && !remove.isPending) remove.mutate(asked);
              }}
            >
              {t('rates.remove')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

export type RateStart = { base: string; quote: string };

/** The day has a rate that the form did not show when "Save" was pressed. */
class RateNotShown extends Error {}

/**
 * Adds a rate, or replaces the one that its pair and day already have. The form says so before the
 * save and shows the note of that rate, which is sent again unless the person changed it. A note
 * that is not sent stays as it is stored; '' clears it.
 */
export function RateDrawer({
  open,
  start,
  onClose,
  onSaved,
}: {
  open: boolean;
  /** The currencies the form opens with. */
  start: RateStart;
  onClose: () => void;
  onSaved: (base: string, quote: string) => void;
}) {
  const { t, i18n } = useTranslation('money');
  const lang = i18n.language;
  const ids = useId();
  const [initial] = useState(() => ({
    ...start,
    day: new Date().toISOString().slice(0, 10),
    rate: '',
    note: '',
  }));
  const [values, setValues] = useState(initial);
  /** The rate field is judged once the person has left it or tried to save. */
  const [judged, setJudged] = useState(false);
  /**
   * The person typed in the note: it is theirs, also when it is empty now. An empty one speaks only
   * of the rate it was emptied for: another rate shows its own note, or it would go unseen.
   */
  const [noted, setNoted] = useState(false);

  const save = useMutation({
    mutationKey: [MONEY_MUTATION, 'rates', 'set'],
    mutationFn: async ({ input, shown }: { input: typeof initial; shown: Rate | null }) => {
      const { base, quote, day, rate } = input;
      const now = namesARate(base, quote, day)
        ? await queryClient.fetchQuery({ ...rateOfDayQuery(base, quote, day), staleTime: 0 })
        : null;
      if (now && now.updatedAt !== shown?.updatedAt) throw new RateNotShown();
      const note = noted ? input.note : (now?.note ?? '');
      const cleared = noted && now !== null && now.note !== '';
      return api.money.rates.set({
        base,
        quote,
        day,
        rate,
        ...(note.trim() !== '' || cleared ? { note } : {}),
      });
    },
    onSuccess: async (saved) => {
      await refreshRates();
      onSaved(saved.base, saved.quote);
    },
    onError: (error, { input }) => {
      if (error instanceof RateNotShown && input.note === '') setNoted(false);
    },
  });
  const { base, quote, day } = values;
  const existing =
    useQuery(
      {
        ...rateOfDayQuery(base, quote, day),
        // Not while it is saved: the rate read then is the one just written.
        enabled: open && namesARate(base, quote, day) && !save.isPending,
      },
      queryClient,
    ).data ?? null;
  const shownNote = noted ? values.note : (existing?.note ?? '');
  const refusal =
    save.error instanceof RateNotShown
      ? { fields: {}, general: 'rates.notShown' }
      : save.error
        ? rateRefusal(save.error)
        : { fields: {}, general: null };
  const parsed = parseRate(values.rate, lang);
  const own = judged && 'issue' in parsed ? rateErrorKey(parsed.issue) : undefined;

  function set(field: RateField, value: string) {
    if (field === 'rate') setJudged(false);
    if (field === 'note') setNoted(true);
    else if (field !== 'rate' && values.note === '') setNoted(false);
    if (!save.isPending) save.reset();
    setValues((v) => ({ ...v, [field]: value }));
  }

  function submit() {
    setJudged(true);
    if ('rate' in parsed) {
      save.mutate({ input: { ...values, rate: parsed.rate }, shown: existing });
    }
  }

  function field(name: RateField, control: (props: object) => React.ReactNode) {
    const id = `${ids}-${name}`;
    const errorKey = (name === 'rate' ? own : undefined) ?? refusal.fields[name];
    const reading =
      name === 'rate' && 'rate' in parsed && isRate(parsed.rate) && values.base && values.quote
        ? t('rates.reads', {
            base: values.base,
            rate: formatRate(parsed.rate, lang),
            quote: values.quote,
          })
        : null;
    return (
      <div className="flex min-w-0 flex-col gap-1.5">
        <Label htmlFor={id}>{t(`rates.fields.${name}`)}</Label>
        {control({
          id,
          name,
          value: name === 'note' ? shownNote : values[name],
          'aria-invalid': errorKey ? true : undefined,
          'aria-describedby':
            [errorKey ? `${id}-error` : '', reading ? `${id}-reads` : ''].join(' ').trim() ||
            undefined,
          onChange: (event: { target: { value: string } }) => set(name, event.target.value),
        })}
        {reading ? (
          <p id={`${id}-reads`} data-slot="rate-reads" className="text-[13px] font-semibold">
            <bdi>{reading}</bdi>
          </p>
        ) : null}
        {errorKey ? (
          <p id={`${id}-error`} role="alert" className="text-[13px] text-destructive">
            {t(errorKey)}
          </p>
        ) : null}
      </div>
    );
  }

  const currency = (name: 'base' | 'quote') =>
    field(name, (props) => <CurrencySelect {...props} blank={t('currencies.choose')} />);

  return (
    <FormDrawer
      open={open}
      title={t('rates.add')}
      description={t('rates.addHelp')}
      dirty={Object.entries(values).some(([k, v]) => v !== initial[k as RateField])}
      saving={save.isPending}
      problem={refusal.general ? t(refusal.general) : undefined}
      onSubmit={submit}
      onClose={onClose}
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {currency('base')}
        {currency('quote')}
      </div>
      {field('day', (props) => (
        <Input {...props} type="date" />
      ))}
      <p role="status" data-slot="rate-exists" className="text-sm empty:hidden">
        {existing
          ? t('rates.exists', {
              rate: t('rates.reads', {
                base: existing.base,
                rate: formatRate(existing.rate, lang),
                quote: existing.quote,
              }),
            })
          : null}
      </p>
      {field('rate', (props) => (
        <Input
          {...props}
          inputMode="decimal"
          autoComplete="off"
          onBlur={() => setJudged((was) => was || values.rate !== '')}
        />
      ))}
      {field('note', (props) => (
        <Input {...props} autoComplete="off" />
      ))}
    </FormDrawer>
  );
}
