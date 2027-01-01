// The section "Prices" of a plan's page (TOF2S05, Q42.212): what the plan is sold at, and with
// `plans.write` to make a price, finish one that was cut short, take over today's, put one in use and
// stop one. A price's amount never changes: for another amount a new one is made. Every write names
// the `version` it was decided on; on `stale` the prices are read again and nothing is sent again by
// itself. The question before a change keeps the answer it was asked about, so what it says is what
// is sent. The lines of the other mode are only read.
import type { Plan, PlanPriceLine, PlanPrices } from '@erp/api-contract-admin';
import { formatMoney, majorToMinor } from '@erp/blocks';
import { newId } from '@erp/db/id';
import { useTranslation } from '@erp/i18n';
import { CURRENCY_CODES, currencyDigits } from '@erp/money';
import {
  Badge,
  Button,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { api } from '../../api';
import { sameSession } from '../../staff-session';
import {
  ChoiceRow,
  ConfirmDialog,
  conflictReason,
  EmptyBox,
  Field,
  FormDrawer,
  type IssueText,
  issueKeys,
  issueText,
  PageState,
  ProblemText,
  TableBox,
} from '../../views/page-parts';
import { useSameStaff } from '../../views/same-staff';
import { planScope, pricesQuery } from './queries';

const NS = 'plansPage.prices';
const NO_ISSUES: IssueText = { fields: {}, problem: null };
const SELECT = 'h-9 w-full rounded-md border bg-transparent px-3 text-sm disabled:opacity-50';
const INTERVALS = ['month', 'year'] as const;
const TAXES = ['exclusive', 'inclusive'] as const;

type Amount = { amountMinor: number; currency: string };
type Priced = Amount & { interval: 'month' | 'year'; tax: PlanPriceLine['tax'] };
/** The question before a change, with the prices it was asked about. */
type Question = { kind: 'use' | 'stop'; lineId: string; data: PlanPrices };
/** A change to send, and what to do with its answer. */
type Write = { run: () => Promise<PlanPrices> };

/** Whether the question can still be asked of the line as it is. */
const asks = (kind: Question['kind'], line: PlanPriceLine): boolean =>
  kind === 'use' ? line.state === 'ready' || line.state === 'stopped' : line.state === 'in_use';

/** The lines of the server's mode; none without a key. */
const presentLines = (data: PlanPrices): PlanPriceLine[] =>
  data.lines.filter((line) => line.livemode === data.mode?.livemode);

/** While no line was ever in use in this mode, the plan is sold by its lookup key. */
const everInUse = (data: PlanPrices): boolean =>
  presentLines(data).some((line) => line.usedFrom !== null);

/** Of one seller, currency and interval one line is in use at most: one put in use takes its place. */
const samePlace = (a: PlanPriceLine, b: PlanPriceLine): boolean =>
  a.seller.key === b.seller.key && a.currency === b.currency && a.interval === b.interval;

/**
 * Of these lines the one a new customer gets, by the rule of the server (`salePrice` in
 * packages/server/src/billing/prices.ts): in the plan's sale currency, else in the currency of the line
 * put in use first; by the month before by the year.
 */
function soldTo(
  lines: readonly PlanPriceLine[],
  saleCurrency: string | null,
): PlanPriceLine | undefined {
  const inUse = lines
    .filter((l) => l.state === 'in_use')
    .sort((a, b) => (a.usedFrom ?? '').localeCompare(b.usedFrom ?? '') || (a.id < b.id ? -1 : 1));
  const currency = inUse.some((l) => l.currency === saleCurrency)
    ? saleCurrency
    : inUse[0]?.currency;
  const offered = inUse.filter((l) => l.currency === currency);
  return offered.find((l) => l.interval === 'month') ?? offered[0];
}

/** The lines as they are once `line` is in use; the far year: it is the last that was put in use. */
const withInUse = (lines: readonly PlanPriceLine[], line: PlanPriceLine): PlanPriceLine[] => [
  ...lines.filter((l) => l.id !== line.id && !(l.state === 'in_use' && samePlace(l, line))),
  { ...line, state: 'in_use', usedFrom: '9999' },
];

function useWords() {
  const { t, i18n } = useTranslation('admin');
  /** With the currency's code where its sign alone is written: "$" is many currencies. */
  const money = ({ amountMinor, currency }: Amount): string => {
    const shown = formatMoney({ amount: amountMinor, currency }, i18n.language);
    return shown.includes(currency) ? shown : `${shown} (${currency})`;
  };
  const price = (line: Priced): string =>
    t('plansPage.prices.price', {
      amount: money(line),
      interval: t(`plansPage.prices.interval.${line.interval}`),
      tax: t(`plansPage.prices.tax.${line.tax}`),
    });
  const mode = (livemode: boolean): string =>
    t(livemode ? 'plansPage.prices.mode.live' : 'plansPage.prices.mode.test');
  /** What is known of the price by the lookup key; only while no line was ever in use. */
  const todays = ({ key, today, todayProblem }: PlanPrices): string => {
    if (!today) return t(`plansPage.prices.today.${todayProblem ?? 'none'}`, { key });
    const short = {
      amount: money(today),
      interval: t(`plansPage.prices.interval.${today.interval}`),
    };
    const { tax } = today;
    if (tax === 'unspecified') return t('plansPage.prices.today.unspecified', short);
    if (today.amountMinor < 1) return t('plansPage.prices.today.zero', short);
    return t('plansPage.prices.today.sold', { price: price({ ...today, tax }) });
  };
  return { t, lang: i18n.language, money, price, mode, todays };
}

export function PlanPriceSection({
  plan,
  canWrite,
  onStart,
  onSaid,
}: {
  plan: Plan;
  canWrite: boolean;
  /** A new change begins: what was said of the last one goes. */
  onStart: () => void;
  onSaid: (text: string) => void;
}) {
  const words = useWords();
  const { t } = words;
  const client = useQueryClient();
  const query = useQuery({ ...pricesQuery(plan.key), refetchOnMount: false, retryOnMount: false });
  const heading = useRef<HTMLHeadingElement>(null);
  /** The drawer: `opening` draws it anew, `id` is the line it makes. */
  const [drawer, setDrawer] = useState({ opening: 0, id: '', open: false });
  const [question, setQuestion] = useState<Question | null>(null);
  /** Kept while the question fades out. */
  const [shown, setShown] = useState<Question | null>(null);
  const [asked, setAsked] = useState<string | undefined>(undefined);
  /** Why the last change from a button of the section was refused. */
  const [failed, setFailed] = useState<string | null>(null);
  const sameStaff = useSameStaff(question !== null);
  /** True from the click on: `isPending` is drawn a turn later, after a second click. */
  const sending = useRef(false);

  /** A read that is under way may be from before the change, and would stand over what came after it. */
  const dropReads = () =>
    client.cancelQueries({ queryKey: pricesQuery(plan.key).queryKey, exact: true });
  /** The newest prices, which the page draws too; null when they cannot be read. */
  const reread = async () => {
    await dropReads();
    return client.fetchQuery({ ...pricesQuery(plan.key), staleTime: 0 }).catch(() => null);
  };
  const store = async (answer: PlanPrices) => {
    await dropReads();
    client.setQueryData(pricesQuery(plan.key).queryKey, answer);
  };
  const write = useMutation({
    scope: planScope(plan.key),
    mutationFn: async ({ run }: Write) => {
      await sameStaff();
      return run();
    },
    onMutate: sameSession,
    onSuccess: async (answer, _write, isMine) => {
      if (isMine()) await store(answer);
    },
  });

  const begin = () => {
    onStart();
    setFailed(null);
  };
  const why = (error: unknown): string => t(issueText(NS, error).problem ?? []);

  /** A button that sends at once: taking over, and finishing a line. */
  const sendNow = async (run: Write['run'], done: (answer: PlanPrices) => string) => {
    if (sending.current) return;
    sending.current = true;
    begin();
    try {
      const answer = await write.mutateAsync({ run });
      // The button goes with the change: the focus stays at the section.
      heading.current?.focus();
      onSaid(done(answer));
    } catch (error) {
      // A line may have been written before the refusal.
      await reread();
      setFailed(why(error));
      // The reason stands below the title, and the button may have gone with the newest prices.
      heading.current?.focus();
    }
    sending.current = false;
  };

  const ask = (kind: Question['kind'], line: PlanPriceLine, data: PlanPrices) => {
    begin();
    setAsked(undefined);
    const next = { kind, lineId: line.id, data };
    setShown(next);
    setQuestion(next);
  };
  const answer = async ({ kind, lineId, data }: Question): Promise<void> => {
    const line = data.lines.find((l) => l.id === lineId);
    if (!line || sending.current) return;
    sending.current = true;
    setAsked(undefined);
    const input = { key: plan.key, id: lineId, expectedVersion: data.version };
    try {
      await write.mutateAsync({
        run: () => (kind === 'use' ? api.plans.priceUse(input) : api.plans.priceStop(input)),
      });
      setQuestion(null);
      onSaid(
        t(kind === 'use' ? 'plansPage.prices.used' : 'plansPage.prices.stopped', {
          price: words.price(line),
        }),
      );
    } catch (error) {
      const fresh = await reread();
      if (conflictReason(error) !== 'stale' || !fresh) {
        setAsked(why(error));
      } else {
        const now = fresh.lines.find((l) => l.id === lineId);
        if (now && asks(kind, now)) {
          const next = { kind, lineId, data: fresh };
          setShown(next);
          setQuestion(next);
          setAsked(t('plansPage.prices.staleAsk'));
        } else {
          setQuestion(null);
          setFailed(t('plansPage.prices.staleGone'));
        }
      }
    }
    sending.current = false;
  };

  const openForm = () => {
    begin();
    setDrawer((last) => ({ opening: last.opening + 1, id: newId(), open: true }));
  };

  return (
    <section
      aria-labelledby="plan-prices-title"
      data-slot="plan-prices"
      className="flex min-w-0 flex-col gap-3"
    >
      <h2 ref={heading} id="plan-prices-title" tabIndex={-1} className="m-0 text-lg font-bold">
        {t('plansPage.prices.title')}
      </h2>
      <p className="m-0 text-sm text-muted-foreground">{t('plansPage.priceNote')}</p>
      {failed ? (
        <p role="alert" data-slot="price-problem" className="m-0 text-sm text-destructive">
          {failed}
        </p>
      ) : null}
      <PageState
        query={query}
        loading={t('plansPage.prices.loading')}
        failed={t('plansPage.prices.failed')}
      >
        {(data) => (
          <Prices
            data={data}
            canWrite={canWrite}
            busy={write.isPending}
            onMake={openForm}
            onAsk={(kind, line) => ask(kind, line, data)}
            onRetry={() => {
              // The button may go away with the new answer; the focus waits at the section.
              heading.current?.focus();
              void query.refetch();
            }}
            onTakeOver={(today) =>
              void sendNow(
                () =>
                  api.plans.priceAdopt({
                    key: plan.key,
                    seen: {
                      amountMinor: today.amountMinor,
                      currency: today.currency,
                      interval: today.interval,
                    },
                    expectedVersion: data.version,
                  }),
                () => t('plansPage.prices.takenOver', { price: words.price(today) }),
              )
            }
            onFinish={(line) =>
              void sendNow(
                () =>
                  api.plans.priceMake({
                    key: plan.key,
                    id: line.id,
                    currency: line.currency,
                    amountMinor: line.amountMinor,
                    interval: line.interval,
                    tax: line.tax,
                    expectedVersion: data.version,
                  }),
                (answer) => madeText(t, answer),
              )
            }
          />
        )}
      </PageState>
      {drawer.opening === 0 || !query.data ? null : (
        <PriceForm
          key={drawer.opening}
          open={drawer.open}
          id={drawer.id}
          planKey={plan.key}
          data={query.data}
          onClose={() => setDrawer((last) => ({ ...last, open: false }))}
          onMade={async (answer, mine) => {
            if (mine) await store(answer);
            setDrawer((last) => ({ ...last, open: false }));
            onSaid(madeText(t, answer));
          }}
          reread={reread}
        />
      )}
      <ConfirmDialog
        open={question !== null}
        title={t(
          shown?.kind === 'stop' ? 'plansPage.prices.ask.stopTitle' : 'plansPage.prices.ask.title',
        )}
        text={shown ? <QuestionText question={shown} /> : null}
        confirm={t(shown?.kind === 'stop' ? 'plansPage.prices.stop' : 'plansPage.prices.use')}
        destructive={shown?.kind === 'stop'}
        busy={write.isPending}
        problem={asked}
        onConfirm={() => (question ? answer(question) : undefined)}
        onClose={() => setQuestion(null)}
      />
    </section>
  );
}

type Words = ReturnType<typeof useWords>['t'];

/** Making is not using; and while today's price holds, that is what the plan is sold at. */
const madeText = (t: Words, answer: PlanPrices): string =>
  [
    t('plansPage.prices.made'),
    answer.today && !everInUse(answer) ? t('plansPage.prices.stillToday') : '',
  ]
    .filter(Boolean)
    .join(' ');

/** What the question says: the old amount, the new one, who keeps theirs and who gets the new one. */
function QuestionText({ question: { kind, lineId, data } }: { question: Question }) {
  const { t, price, mode, todays } = useWords();
  const line = data.lines.find((l) => l.id === lineId);
  if (!line) return null;
  const lines = presentLines(data);
  const live = mode(line.livemode);
  if (kind === 'stop') {
    const then = soldTo(
      lines.filter((l) => l.id !== lineId),
      data.saleCurrency,
    );
    return (
      <>
        {live}: {price(line)}.{' '}
        {t(then ? 'plansPage.prices.ask.stopOne' : 'plansPage.prices.ask.stopLast')}
        {then ? ` ${t('plansPage.prices.ask.stopThen', { price: price(then) })}` : ''}
      </>
    );
  }
  const old = lines.find((l) => l.state === 'in_use' && samePlace(l, line));
  // Several can be in use, and a new customer gets one of them: not always the one asked about.
  const now = soldTo(lines, data.saleCurrency);
  const then = soldTo(withInUse(lines, line), data.saleCurrency);
  const who =
    then && then.id !== lineId
      ? t('plansPage.prices.ask.whoOther', { price: price(then) })
      : [
          t('plansPage.prices.ask.who'),
          now && now.id !== old?.id ? t('plansPage.prices.ask.soFar', { price: price(now) }) : '',
        ]
          .filter(Boolean)
          .join(' ');
  const kept = lines.reduce((sum, l) => sum + l.tenantCount, data.unnoted);
  return (
    <span className="flex flex-col gap-1">
      <span>{live}</span>
      <span data-slot="ask-old">
        {old
          ? t('plansPage.prices.ask.old', { price: price(old) })
          : everInUse(data)
            ? t('plansPage.prices.ask.noOld')
            : todays(data)}
      </span>
      <span data-slot="ask-new">{t('plansPage.prices.ask.new', { price: price(line) })}</span>
      <span data-slot="ask-kept">
        {t('plansPage.prices.ask.kept', { count: kept })}
        {data.unnoted > 0 ? ` ${t('plansPage.prices.ask.unnoted', { count: data.unnoted })}` : ''}
      </span>
      <span data-slot="ask-who">{who}</span>
    </span>
  );
}

type Actions = {
  canWrite: boolean;
  busy: boolean;
  onMake: () => void;
  onAsk: (kind: Question['kind'], line: PlanPriceLine) => void;
  onFinish: (line: PlanPriceLine) => void;
};

function Prices({
  data,
  onRetry,
  onTakeOver,
  ...actions
}: Actions & {
  data: PlanPrices;
  onRetry: () => void;
  onTakeOver: (today: Priced) => void;
}) {
  const { t, mode, price } = useWords();
  const writes = actions.canWrite && data.mode !== null;
  const present = presentLines(data);
  const sold = soldTo(present, data.saleCurrency);
  /** The modes whose lines are only read, the live one first. */
  const others = [true, false].filter(
    (livemode) =>
      livemode !== data.mode?.livemode && data.lines.some((l) => l.livemode === livemode),
  );
  return (
    <>
      {data.mode === null ? (
        <p data-slot="price-no-key" className="m-0 text-sm font-semibold">
          {t('plansPage.prices.noKey')}
        </p>
      ) : (
        <div
          data-slot="price-mode"
          data-livemode={data.mode.livemode}
          className="flex min-w-0 flex-col gap-3"
        >
          <h3 className="m-0 text-base font-bold">{mode(data.mode.livemode)}</h3>
          <Today
            data={data}
            canWrite={writes}
            busy={actions.busy}
            onRetry={onRetry}
            onTakeOver={onTakeOver}
          />
          {everInUse(data) && !present.some((l) => l.state === 'in_use') ? (
            <p data-slot="price-none-in-use" className="m-0 text-sm font-semibold">
              {t('plansPage.prices.noneInUse')}
            </p>
          ) : null}
          {sold && present.filter((l) => l.state === 'in_use').length > 1 ? (
            <p data-slot="price-sold" className="m-0 text-sm font-semibold">
              {t('plansPage.prices.severalInUse', { price: price(sold) })}
            </p>
          ) : null}
          {data.unnoted > 0 ? (
            <p data-slot="price-unnoted" className="m-0 text-sm">
              {t('plansPage.prices.unnoted', { count: data.unnoted })}
            </p>
          ) : null}
          {present.length === 0 ? (
            <EmptyBox
              title={t('plansPage.prices.emptyTitle')}
              text={t('plansPage.prices.emptyText')}
              action={
                writes ? { label: t('plansPage.prices.make'), onSelect: actions.onMake } : undefined
              }
            />
          ) : (
            <>
              {writes ? (
                <Button
                  type="button"
                  variant="outline"
                  className="self-start"
                  onClick={actions.onMake}
                >
                  {t('plansPage.prices.make')}
                </Button>
              ) : null}
              <Lines
                label={`${t('plansPage.prices.title')}: ${mode(data.mode.livemode)}`}
                lines={present}
                {...actions}
                canWrite={writes}
              />
            </>
          )}
        </div>
      )}
      {others.map((livemode) => (
        <div
          key={String(livemode)}
          data-slot="price-other-mode"
          data-livemode={livemode}
          className="flex min-w-0 flex-col gap-3"
        >
          <h3 className="m-0 text-base font-bold">{mode(livemode)}</h3>
          {data.mode === null ? null : (
            <p className="m-0 text-sm text-muted-foreground">{t('plansPage.prices.readOnly')}</p>
          )}
          <Lines
            label={`${t('plansPage.prices.title')}: ${mode(livemode)}`}
            lines={data.lines.filter((l) => l.livemode === livemode)}
            {...actions}
            canWrite={false}
          />
        </div>
      ))}
    </>
  );
}

/** The price the plan is sold at by its lookup key, while no line was ever in use. */
function Today({
  data,
  canWrite,
  busy,
  onRetry,
  onTakeOver,
}: {
  data: PlanPrices;
  canWrite: boolean;
  busy: boolean;
  onRetry: () => void;
  onTakeOver: (today: Priced) => void;
}) {
  const { t, todays } = useWords();
  if (everInUse(data)) return null;
  const { today, todayProblem } = data;
  const box = (children: React.ReactNode) => (
    <div
      data-slot="price-today"
      className="flex min-w-0 flex-col items-start gap-2 rounded-xl border bg-card p-4 text-sm"
    >
      {children}
    </div>
  );
  // Without a word about tax, or of nothing, it cannot be taken over: the sentence says so.
  if (!today || today.tax === 'unspecified' || today.amountMinor < 1) {
    return box(
      <>
        <p className="m-0">{todays(data)}</p>
        {todayProblem === 'not_answered' ? (
          <Button type="button" variant="outline" onClick={onRetry}>
            {t('pageParts.retry')}
          </Button>
        ) : null}
      </>,
    );
  }
  const priced = { ...today, tax: today.tax };
  return box(
    <>
      <p className="m-0 font-semibold">{todays(data)}</p>
      {canWrite ? (
        <>
          <p className="m-0 text-muted-foreground">{t('plansPage.prices.today.takeOverHelp')}</p>
          <Button
            type="button"
            aria-disabled={busy || undefined}
            aria-busy={busy}
            onClick={() => onTakeOver(priced)}
          >
            {t('plansPage.prices.today.takeOver')}
          </Button>
        </>
      ) : null}
    </>,
  );
}

function Lines({
  label,
  lines,
  canWrite,
  busy,
  onAsk,
  onFinish,
}: Omit<Actions, 'onMake'> & { label: string; lines: PlanPriceLine[] }) {
  const { t, lang, money, price } = useWords();
  const day = new Intl.DateTimeFormat(lang, { dateStyle: 'medium' });
  const column = (name: string) => t(`plansPage.prices.column.${name}`);
  const check = (line: PlanPriceLine): string => {
    if (line.check) return t(`plansPage.prices.check.${line.check}`);
    return t(`plansPage.prices.check.${line.state === 'making' ? 'notThere' : 'notAsked'}`);
  };
  /** The one thing a line can be asked to do, by its state. */
  const action = (line: PlanPriceLine) => {
    const [name, run] =
      line.state === 'making'
        ? (['finish', () => onFinish(line)] as const)
        : line.state === 'in_use'
          ? (['stop', () => onAsk('stop', line)] as const)
          : (['use', () => onAsk('use', line)] as const);
    const text = t(`plansPage.prices.${name}`);
    return (
      <Button
        type="button"
        variant="outline"
        aria-label={t('plansPage.prices.actionNamed', { action: text, price: price(line) })}
        aria-disabled={busy || undefined}
        onClick={run}
      >
        {text}
      </Button>
    );
  };
  return (
    <TableBox wide label={label}>
      <Table data-slot="plan-price-lines">
        <TableHeader>
          <TableRow>
            <TableHead>{column('amount')}</TableHead>
            <TableHead>{column('interval')}</TableHead>
            <TableHead>{column('tax')}</TableHead>
            <TableHead>{column('seller')}</TableHead>
            <TableHead>{column('state')}</TableHead>
            <TableHead>{column('since')}</TableHead>
            <TableHead className="text-end">{column('tenants')}</TableHead>
            <TableHead>{column('check')}</TableHead>
            {canWrite ? <TableHead>{column('actions')}</TableHead> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {lines.map((line) => (
            <TableRow key={line.id} data-price={line.id} data-state={line.state}>
              <TableCell data-label={column('amount')} className="font-medium">
                {money(line)}
              </TableCell>
              <TableCell data-label={column('interval')}>
                {t(`plansPage.prices.interval.${line.interval}`)}
              </TableCell>
              <TableCell data-label={column('tax')}>
                {t(`plansPage.prices.tax.${line.tax}`)}
              </TableCell>
              <TableCell data-label={column('seller')}>{line.seller.name}</TableCell>
              <TableCell data-label={column('state')}>
                <Badge variant={line.state === 'in_use' ? 'secondary' : 'outline'}>
                  {t(`plansPage.prices.state.${line.state}`)}
                </Badge>
              </TableCell>
              <TableCell data-label={column('since')}>
                {line.state === 'in_use' && line.usedFrom
                  ? day.format(new Date(line.usedFrom))
                  : t('pageParts.none')}
              </TableCell>
              <TableCell data-label={column('tenants')} className="text-end">
                {line.tenantCount}
              </TableCell>
              <TableCell data-label={column('check')}>{check(line)}</TableCell>
              {canWrite ? <TableCell>{action(line)}</TableCell> : null}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableBox>
  );
}

type Values = { amount: string; currency: string; interval: string; tax: string };

/** The currency the plan is sold in, as far as it is known; '' asks for a choice. */
const currencyOf = (data: PlanPrices): string =>
  soldTo(presentLines(data), data.saleCurrency)?.currency ?? data.today?.currency ?? '';

/** The amount as typed in minor units of the currency, or the code of what is wrong with it. */
function readAmount(text: string, currency: string, lang: string): number | string {
  const minor = majorToMinor(text, currency, lang);
  if (minor === null) return 'required';
  if (!Number.isSafeInteger(minor)) return 'not_exact';
  return minor < 1 || text.includes('-') ? 'not_above_zero' : minor;
}

function PriceForm({
  open,
  id,
  planKey,
  data,
  onClose,
  onMade,
  reread,
}: {
  open: boolean;
  /** The line's id: one from opening to closing, so that the same again goes on with it. */
  id: string;
  planKey: string;
  data: PlanPrices;
  onClose: () => void;
  /** `mine`: the session is still the one that sent it, so the answer may be kept. */
  onMade: (answer: PlanPrices, mine: boolean) => Promise<void>;
  reread: () => Promise<unknown>;
}) {
  const { t, lang, money, mode } = useWords();
  const [from] = useState<Values>(() => ({
    amount: '',
    currency: currencyOf(data),
    interval: 'month',
    tax: '',
  }));
  const [values, setValues] = useState(from);
  const [issues, setIssues] = useState(NO_ISSUES);
  const sameStaff = useSameStaff(open);
  const save = useMutation({
    scope: planScope(planKey),
    mutationFn: async (input: Parameters<typeof api.plans.priceMake>[0]) => {
      await sameStaff();
      return api.plans.priceMake(input);
    },
    onMutate: sameSession,
    onSuccess: (answer, _input, isMine) => onMade(answer, isMine()),
    onError: async (error) => {
      // The newest list first: it may hold the line by now, and `stale` needs the newest version.
      await reread();
      setIssues(issueText(NS, error, ['amountMinor', 'currency']));
    },
  });

  const set = (field: keyof Values, value: string) => {
    setValues((last) => ({ ...last, [field]: value }));
    // What was said of the amount was said in the old currency: in the new one it may be exact.
    if (field === 'currency') {
      setIssues(({ fields: { amountMinor: _gone, ...fields }, problem }) => ({ fields, problem }));
    }
  };
  const amount = values.currency ? readAmount(values.amount, values.currency, lang) : null;
  const errorOf = (field: string) => {
    const keys = issues.fields[field];
    return keys ? t(keys, { currency: values.currency, digits }) : undefined;
  };
  const digits = values.currency ? currencyDigits(values.currency) : 2;

  const submit = (): Promise<unknown> | undefined => {
    const fields: Record<string, string[]> = {};
    const wrong = (field: string, code: string) => {
      fields[field] = issueKeys(NS, code);
    };
    if (values.currency === '') wrong('currency', 'required');
    if (typeof amount === 'string') wrong('amountMinor', amount);
    else if (values.amount.trim() === '') wrong('amountMinor', 'required');
    const tax = TAXES.find((x) => x === values.tax);
    if (!tax) wrong('tax', 'required');
    if (typeof amount !== 'number' || !tax || Object.keys(fields).length > 0) {
      setIssues({ fields, problem: ['pageParts.issue.check'] });
      return undefined;
    }
    setIssues(NO_ISSUES);
    return save
      .mutateAsync({
        key: planKey,
        id,
        currency: values.currency,
        amountMinor: amount,
        interval: values.interval === 'year' ? 'year' : 'month',
        tax,
        expectedVersion: data.version,
      })
      .catch(() => undefined);
  };

  const choice = <T extends string>(
    field: 'interval' | 'tax',
    legend: string,
    options: readonly T[],
    text: (option: T) => string,
  ) => {
    const error = errorOf(field);
    return (
      <fieldset className="flex min-w-0 flex-col gap-1" data-field={`price-${field}`}>
        <legend className="mb-1.5 text-sm leading-none font-semibold">{legend}</legend>
        {options.map((option) => (
          <ChoiceRow
            key={option}
            control={
              <input
                type="radio"
                name={`price-${field}`}
                value={option}
                className="size-4 accent-primary"
                checked={values[field] === option}
                data-invalid={error ? true : undefined}
                aria-describedby={error ? `price-${field}-error` : undefined}
                onChange={() => set(field, option)}
              />
            }
          >
            {text(option)}
          </ChoiceRow>
        ))}
        {error ? (
          <p id={`price-${field}-error`} role="alert" className="m-0 text-[13px] text-destructive">
            {error}
          </p>
        ) : null}
      </fieldset>
    );
  };

  return (
    <FormDrawer
      open={open}
      title={`${t('plansPage.prices.make')} (${data.mode ? mode(data.mode.livemode) : ''})`}
      dirty={JSON.stringify(values) !== JSON.stringify(from)}
      busy={save.isPending}
      onSubmit={submit}
      onClose={onClose}
      problem={issues.problem ? <ProblemText issue={issues} /> : null}
    >
      <Field
        id="price-currency"
        label={t('plansPage.prices.field.currency')}
        required
        error={errorOf('currency')}
      >
        {(control) => (
          <select
            {...control}
            className={SELECT}
            value={values.currency}
            onChange={(event) => set('currency', event.target.value)}
          >
            <option value="">{t('plansPage.prices.field.choose')}</option>
            {CURRENCY_CODES.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field
        id="price-amount"
        label={t('plansPage.prices.field.amount')}
        required
        help={
          typeof amount === 'number'
            ? t('plansPage.prices.field.reads', {
                amount: money({ amountMinor: amount, currency: values.currency }),
              })
            : t('plansPage.prices.field.amountHelp')
        }
        error={errorOf('amountMinor')}
      >
        {(control) => (
          <Input
            {...control}
            autoComplete="off"
            inputMode="decimal"
            value={values.amount}
            onChange={(event) => set('amount', event.target.value)}
          />
        )}
      </Field>
      {choice('interval', t('plansPage.prices.column.interval'), INTERVALS, (option) =>
        t(`plansPage.prices.interval.${option}`),
      )}
      {choice('tax', t('plansPage.prices.column.tax'), TAXES, (option) =>
        t(`plansPage.prices.tax.${option}`),
      )}
    </FormDrawer>
  );
}
