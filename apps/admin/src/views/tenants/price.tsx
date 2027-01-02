// The price of one company on the billing tab of a customer (Q42.304): what it holds and why
// (`tenants.price.get`), and another price of its plan given with a reason (`tenants.price.give`, which needs
// `billing.override` and `plans.write`). The reason is typed in a drawer; a question then says the old and the
// new amount and from when, and only "yes" sends. After `stale` the reason stays and the price is read anew.
import type { TenantPrice, TenantPriceGiven, TenantPriceLine } from '@erp/api-contract-admin';
import { formatMoney } from '@erp/blocks';
import { useTranslation } from '@erp/i18n';
import { Button, Textarea } from '@erp/ui';
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, errorCode } from '../../api';
import {
  ChoiceRow,
  ConfirmDialog,
  Field,
  FormDrawer,
  type IssueText,
  issueKeys,
  issueText,
  PageState,
  ProblemText,
  REASON_MAX,
  REFUSALS,
  useMay,
} from '../page-parts';
import { useSameStaff } from '../same-staff';
import { Fact, useMoment } from './billing-facts';

const NS = 'tenantPrice';
const NO_ISSUES: IssueText = { fields: {}, problem: null };

const priceQuery = (tenantId: string) =>
  queryOptions({
    queryKey: ['tenants', 'price', tenantId],
    queryFn: () => api.tenants.price.get({ tenantId }),
  });

/** A day in UTC, in the reader's language. */
function useDay(): (at: string) => string {
  const { i18n } = useTranslation('admin');
  const format = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeZone: 'UTC' });
  return (at) => format.format(new Date(at));
}

/** A price per user in words, with what is known of its tax. */
function useWords(): (line: TenantPriceLine) => string {
  const { t, i18n } = useTranslation('admin');
  return ({ amountMinor, currency, interval, tax, rounded }) => {
    const money = formatMoney({ amount: amountMinor, currency }, i18n.language);
    const each = t(interval === 'year' ? 'tenantPrice.perYear' : 'tenantPrice.perMonth', {
      price: money,
    });
    const said = rounded ? t('tenantPrice.rounded', { price: each }) : each;
    if (tax === 'unspecified') return said;
    return `${said}, ${t(tax === 'inclusive' ? 'tenantPrice.taxInclusive' : 'tenantPrice.taxExclusive')}`;
  };
}

/** The price given for its subscription is on it already, though nobody has noted that yet. */
const inPlace = ({ open, held, heldBy }: TenantPrice): boolean =>
  !!open?.forSubscription && heldBy === 'subscription' && held?.id === open.line.id;

/** A price the form offers; `back`: it is the one held, so to give it takes the open one back. */
type Option = { line: TenantPriceLine; back: boolean };
function optionsOf(data: TenantPrice): Option[] {
  const { held, open, choices } = data;
  const others = choices
    .filter((line) => !held || line.id !== held.id)
    .map((line) => ({ line, back: false }));
  return open && held && !inPlace(data) ? [...others, { line: held, back: true }] : others;
}

/** Whether the server will wait for the days of notice: as `platform.tenant_price_not_before` decides. */
const isHigher = (now: TenantPriceLine | null, next: TenantPriceLine): boolean =>
  !(
    now &&
    !now.rounded &&
    next.amountMinor <= now.amountMinor &&
    next.currency === now.currency &&
    next.interval === now.interval &&
    (next.tax === 'inclusive' || now.tax === 'exclusive')
  );

interface About {
  tenantId: string;
  name: string;
  /** The users of the company; undefined while not known. */
  users: number | undefined;
  /** A closed workspace takes no price. */
  closed: boolean;
  /** Its subscription ends with its present period. */
  setToEnd: boolean;
}

type Opened = { id: number; open: boolean; data: TenantPrice };

export function PriceSection(props: About & { canWrite: boolean }) {
  const { t } = useTranslation('admin');
  const query = useQuery(priceQuery(props.tenantId));
  const overrides = useMay('billing.override');
  const plans = useMay('plans.write');
  const may = props.canWrite && overrides && plans;
  const [form, setForm] = useState<Opened | null>(null);
  const [said, setSaid] = useState('');
  const close = () => setForm((last) => (last ? { ...last, open: false } : last));

  return (
    <section data-slot="price" className="flex min-w-0 flex-col gap-3 border-t pt-4">
      <h2 className="m-0 text-lg font-bold">{t('tenantPrice.title')}</h2>
      <PageState query={query} loading={t('tenantPrice.loading')} failed={t('tenantPrice.failed')}>
        {(data) => {
          const why = !may
            ? 'noRight'
            : props.closed
              ? 'closed'
              : !data.mode
                ? 'noMode'
                : data.unread
                  ? null
                  : optionsOf(data).length === 0
                    ? 'noChoice'
                    : null;
          return (
            <>
              <PriceFacts data={data} setToEnd={props.setToEnd} />
              <div className="flex flex-wrap items-center gap-3">
                {why === null && !data.unread ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setSaid('');
                      setForm((last) => ({ id: (last?.id ?? 0) + 1, open: true, data }));
                    }}
                  >
                    {t('tenantPrice.give')}
                  </Button>
                ) : why ? (
                  <p className="m-0 text-sm text-muted-foreground">{t(`tenantPrice.${why}`)}</p>
                ) : null}
                <p role="status" aria-live="polite" data-slot="price-said" className="m-0 text-sm">
                  {said}
                </p>
              </div>
            </>
          );
        }}
      </PageState>
      {form ? (
        <GivePrice
          key={form.id}
          {...props}
          open={form.open}
          data={form.data}
          onClose={close}
          onSaved={() => {
            close();
            setSaid(t('billingTab.saved'));
          }}
        />
      ) : null}
    </section>
  );
}

function PriceFacts({ data, setToEnd }: { data: TenantPrice; setToEnd: boolean }) {
  const { t } = useTranslation('admin');
  const words = useWords();
  const { held, heldBy, open, past, unread } = data;
  return (
    <>
      <dl className="m-0 grid gap-4 sm:grid-cols-2">
        <Fact label={t('tenantPrice.holds')} slot="price-held">
          {held ? words(held) : t(unread ? 'tenantPrice.unreadShort' : 'tenantPrice.none')}
        </Fact>
        <Fact label={t('tenantPrice.origin')} slot="price-origin">
          {t(`tenantPrice.origins.${heldBy}`)}
        </Fact>
      </dl>
      {unread ? <p className="m-0 text-sm">{t('tenantPrice.unread')}</p> : null}
      {heldBy === 'subscription' && held && held.id === null ? (
        <p className="m-0 text-sm">{t('tenantPrice.notListed')}</p>
      ) : null}
      {open ? <OpenPrice data={data} open={open} setToEnd={setToEnd} /> : null}
      {past.length > 0 ? (
        <details className="text-sm">
          <summary className="cursor-pointer max-md:py-3">{t('tenantPrice.earlier')}</summary>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {past.map((given) => (
              <Earlier key={given.id} given={given} />
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
}

function useByWho(): (given: TenantPriceGiven) => string {
  const { t } = useTranslation('admin');
  const when = useMoment();
  return ({ byName, at }) =>
    t('tenantPrice.by', { who: byName ?? t('billingTab.staffMember'), when: when(at) });
}

function OpenPrice({
  data,
  open,
  setToEnd,
}: {
  data: TenantPrice;
  open: TenantPriceGiven;
  setToEnd: boolean;
}) {
  const { t } = useTranslation('admin');
  const words = useWords();
  const when = useMoment();
  const day = useDay();
  const byWho = useByWho();
  const there = inPlace(data);
  /** Nothing is told or changed for now: its subscription ends, or does not run (it is unpaid, say). */
  const waits =
    !open.forSubscription || there
      ? null
      : data.heldBy !== 'subscription'
        ? 'notRunning'
        : setToEnd
          ? 'setToEnd'
          : null;
  const from = !open.forSubscription
    ? t('tenantPrice.whenBuy')
    : there
      ? t('tenantPrice.inPlace')
      : !open.notBefore
        ? t('tenantPrice.whenNextBill')
        : open.toldAt
          ? t('tenantPrice.whenDay', { date: day(open.notBefore) })
          : t('tenantPrice.whenEarliest', { date: day(data.higherFrom) });
  return (
    <div data-slot="price-open" className="flex min-w-0 flex-col gap-2 rounded-md border p-3">
      <h3 className="m-0 text-base font-semibold">{t('tenantPrice.open')}</h3>
      <dl className="m-0 grid gap-3 sm:grid-cols-2">
        <Fact label={t('tenantPrice.newPrice')} slot="price-open-amount">
          {words(open.line)}
        </Fact>
        <Fact label={t('tenantPrice.when')} slot="price-open-from">
          {from}
        </Fact>
        {there && !open.toldAt ? null : (
          <Fact label={t('tenantPrice.mail')} slot="price-open-mail">
            {open.toldAt
              ? t('tenantPrice.toldAt', { when: when(open.toldAt) })
              : t(waits ? 'tenantPrice.notToldWaits' : 'tenantPrice.notTold')}
          </Fact>
        )}
        <Fact label={t('tenantPrice.givenBy')} slot="price-open-by">
          <span className="block">{byWho(open)}</span>
          <span className="block">{t('tenantPrice.reasonGiven', { reason: open.reason })}</span>
        </Fact>
      </dl>
      {waits ? <p className="m-0 text-sm">{t(`tenantPrice.${waits}`)}</p> : null}
    </div>
  );
}

/** What became of a price that is over. */
function useOutcome(): (given: TenantPriceGiven) => string {
  const { t } = useTranslation('admin');
  const when = useMoment();
  return ({ appliedAt, endedAt, endedWhy }) => {
    if (appliedAt) return t('tenantPrice.seenPaid', { when: when(appliedAt) });
    const values = { when: when(endedAt) };
    if (endedWhy === 'replaced') return t('tenantPrice.replaced', values);
    if (endedWhy === 'taken_back') return t('tenantPrice.takenBack', values);
    if (endedWhy === 'plan_changed') return t('tenantPrice.planChanged', values);
    return t('tenantPrice.overSubscription');
  };
}

function Earlier({ given }: { given: TenantPriceGiven }) {
  const { t } = useTranslation('admin');
  const words = useWords();
  const byWho = useByWho();
  const outcome = useOutcome();
  return (
    <li className="flex min-w-0 flex-col break-words">
      <span className="font-medium">{words(given.line)}</span>
      <span>{outcome(given)}</span>
      <span className="text-muted-foreground">{byWho(given)}</span>
      <span className="text-muted-foreground">
        {t('tenantPrice.reasonGiven', { reason: given.reason })}
      </span>
    </li>
  );
}

type Question = { open: boolean; option: Option; reason: string };

function GivePrice({
  open,
  data,
  tenantId,
  name,
  users,
  setToEnd,
  onClose,
  onSaved,
}: About & { open: boolean; data: TenantPrice; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation('admin');
  const client = useQueryClient();
  const words = useWords();
  const day = useDay();
  const sameStaff = useSameStaff(open);
  /** What the form was opened with, or the newest after `stale`. */
  const [opened, setOpened] = useState(data);
  /** The chosen price by its id, '' for one that is no line of ours; null: none. */
  const [choice, setChoice] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [issues, setIssues] = useState(NO_ISSUES);
  const [question, setQuestion] = useState<Question | null>(null);
  const [busy, setBusy] = useState(false);

  const options = optionsOf(opened);
  const chosen = options.find((o) => (o.line.id ?? '') === choice);

  const readNow = async (): Promise<TenantPrice | null> => {
    await client.cancelQueries({ queryKey: priceQuery(tenantId).queryKey });
    return client.fetchQuery({ ...priceQuery(tenantId), staleTime: 0 }).catch(() => null);
  };

  const submit = () => {
    const why = reason.trim();
    const fields: IssueText['fields'] = {};
    if (!chosen) fields.priceId = issueKeys(NS, 'required', 'priceId');
    if (why === '') fields.reason = issueKeys(NS, 'required', 'reason');
    else if (why.length > REASON_MAX) fields.reason = issueKeys(NS, 'too_long', 'reason');
    if (!chosen || fields.reason) {
      setIssues({ fields, problem: ['pageParts.issue.check'] });
    } else {
      setIssues(NO_ISSUES);
      setQuestion({ open: true, option: chosen, reason: why });
    }
    // A promise, so that the form can be sent again after "Cancel" of the question.
    return Promise.resolve();
  };

  /** Whether what was sent and got no answer is stored. */
  const arrived = (now: TenantPrice, { option, reason: why }: Question): boolean =>
    option.back
      ? now.open === null && now.past.some((p) => p.id === opened.open?.id)
      : now.open?.line.id === option.line.id && now.open?.reason === why;

  const send = async (asked: Question) => {
    try {
      await sameStaff();
      await api.tenants.price.give({
        tenantId,
        priceId: asked.option.line.id,
        reason: asked.reason,
        expectedVersion: opened.version,
      });
    } catch (error) {
      if (REFUSALS.has(errorCode(error) ?? '')) {
        const now = await readNow();
        if (now) setOpened(now);
        setIssues(issueText(NS, error, ['priceId', 'reason']));
        await client.invalidateQueries({ queryKey: ['tenants'] });
        return;
      }
      // No answer that says anything: the price may have arrived all the same.
      const now = await readNow();
      if (!now) return setIssues({ fields: {}, problem: issueKeys(NS, 'unchecked') });
      if (!arrived(now, asked)) {
        const same = now.version === opened.version;
        return setIssues({ fields: {}, problem: issueKeys(NS, same ? 'unknown' : 'unchecked') });
      }
    }
    await client.invalidateQueries({ queryKey: ['tenants'] });
    onSaved();
  };

  const confirm = () => {
    if (!question || busy) return;
    setBusy(true);
    return send(question).finally(() => {
      setBusy(false);
      setQuestion({ ...question, open: false });
    });
  };

  const errorOf = (field: string) => {
    const keys = issues.fields[field];
    return keys ? t(keys) : undefined;
  };
  const choiceError = errorOf('priceId');
  const given = opened.open;

  /** The lines of the question, below the amounts. */
  const lines = (asked: Question): string[] => {
    const { option } = asked;
    const count = users === undefined ? [] : [t('tenantPrice.askUsers', { count: users })];
    if (option.back) {
      return [
        ...count,
        opened.heldBy === 'subscription'
          ? t('tenantPrice.backStays', { old: words(option.line) })
          : t('tenantPrice.backBuy'),
        ...(given?.toldAt ? [t('tenantPrice.backTold')] : []),
      ];
    }
    if (opened.heldBy !== 'subscription') {
      return [...count, t('tenantPrice.askBuy'), t('tenantPrice.askMail')];
    }
    return [
      ...count,
      isHigher(opened.held, option.line)
        ? t('tenantPrice.askDay', { date: day(opened.higherFrom) })
        : t('tenantPrice.askNextBill'),
      ...(setToEnd
        ? [t('tenantPrice.setToEnd'), t('tenantPrice.askMailWaits')]
        : [t('tenantPrice.askMail')]),
    ];
  };

  const askedTitle = question?.option.back ? 'tenantPrice.backTitle' : 'tenantPrice.askTitle';
  /**
   * What it holds now and what it would. Of a price that is taken back: that it does not come, what it pays stands
   * in `lines`; one that is held without a subscription is the one of now itself, and only the server knows which
   * comes after it.
   */
  const amounts = ({ option }: Question): string => {
    const old = opened.held ? words(opened.held) : t('tenantPrice.none');
    if (!option.back || !given) {
      return t('tenantPrice.askAmounts', { old, new: words(option.line) });
    }
    return opened.heldBy === 'given'
      ? t('tenantPrice.askNow', { old })
      : t('tenantPrice.askDropped', { old: words(given.line) });
  };

  return (
    <>
      <FormDrawer
        open={open}
        title={t('tenantPrice.formTitle', { name })}
        dirty={choice !== null || reason !== ''}
        busy={busy}
        submit={t('tenantPrice.continue')}
        onSubmit={submit}
        onClose={onClose}
        problem={issues.problem ? <ProblemText issue={issues} /> : null}
      >
        <fieldset
          className="m-0 flex min-w-0 flex-col border-0 p-0"
          aria-describedby={choiceError ? 'price-choice-error' : undefined}
        >
          <legend className="p-0 text-sm font-semibold">
            {t('tenantPrice.choose', { plan: opened.plan })}
          </legend>
          {options.map(({ line, back }) => (
            <ChoiceRow
              key={line.id ?? ''}
              control={
                <input
                  type="radio"
                  name="price"
                  value={line.id ?? ''}
                  checked={choice === (line.id ?? '')}
                  data-invalid={choiceError ? true : undefined}
                  onChange={() => {
                    setChoice(line.id ?? '');
                    setIssues(NO_ISSUES);
                  }}
                />
              }
            >
              {back
                ? given?.forSubscription
                  ? t('tenantPrice.takeBack', { price: words(line) })
                  : t('tenantPrice.takeBackBuy')
                : words(line)}
              {!back && line.inUse ? (
                <span className="block text-muted-foreground">{t('tenantPrice.forNew')}</span>
              ) : null}
            </ChoiceRow>
          ))}
          {choiceError ? (
            <p id="price-choice-error" role="alert" className="m-0 text-[13px] text-destructive">
              {choiceError}
            </p>
          ) : null}
        </fieldset>
        <Field
          id="price-reason"
          label={t('tenantPrice.reason')}
          required
          help={t('tenantPrice.reasonHelp')}
          error={errorOf('reason')}
        >
          {(control) => (
            <Textarea
              {...control}
              rows={3}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                setIssues(NO_ISSUES);
              }}
            />
          )}
        </Field>
      </FormDrawer>
      {question ? (
        <ConfirmDialog
          open={open && question.open}
          title={t(askedTitle, { name })}
          text={amounts(question)}
          confirm={t(question.option.back ? 'tenantPrice.confirmBack' : 'tenantPrice.confirm')}
          busy={busy}
          onConfirm={confirm}
          onClose={() => setQuestion({ ...question, open: false })}
        >
          <div className="flex flex-col gap-1 text-sm">
            {lines(question).map((line) => (
              <p key={line} className="m-0">
                {line}
              </p>
            ))}
          </div>
        </ConfirmDialog>
      ) : null}
    </>
  );
}
