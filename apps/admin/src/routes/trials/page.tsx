// `/trials`: the trial offers for a campaign code, a plan or one person (`trials.offers.*`). The
// table with its filters (kept in the address), the drawer that makes or changes an offer, the
// signup link of a campaign and the question before an offer ends. Reads need `tenants.read`,
// changes `plans.write`; an ended offer can only be read.
import type { Plan, TrialOffer } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import {
  Badge,
  Button,
  cn,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import { api } from '../../api';
import { sameSession } from '../../staff-session';
import {
  ConfirmDialog,
  issueText,
  PageState,
  StaffPage,
  TableBox,
  useMay,
} from '../../views/page-parts';
import { useSameStaff } from '../../views/same-staff';
import { plansListQuery } from '../plans/queries';
import { OfferForm } from './offer-form';
import {
  offerState,
  offersQuery,
  SCOPES,
  STATUSES,
  signupLink,
  storeOffer,
  type TrialsSearch,
  validateTrialsSearch,
} from './queries';

/** What the drawer or the question shows; `id` draws it anew at each opening. */
type Shown = { id: number; open: boolean; offer: TrialOffer | null };

function useShown() {
  const [shown, setShown] = useState<Shown>({ id: 0, open: false, offer: null });
  return {
    shown,
    show: (offer: TrialOffer | null) =>
      setShown((last) => ({ id: last.id + 1, open: true, offer })),
    close: () => setShown((last) => ({ ...last, open: false })),
  };
}

/** The plans by key, for their names; while they are not there a plan is named by its key. */
function usePlans(): Plan[] {
  const plans = useQuery({ ...plansListQuery(), refetchOnMount: false, retryOnMount: false });
  return plans.data?.plans ?? [];
}

const nameOfPlan = (plans: Plan[], key: string): string =>
  plans.find((plan) => plan.key === key)?.name || key;

/** How an offer is called: its code, its address, or everyone on its plan. */
function useWho() {
  const { t } = useTranslation('admin');
  return (offer: TrialOffer, plans: Plan[]): string =>
    offer.code ??
    offer.email ??
    t('trialsPage.everyone', { plan: nameOfPlan(plans, offer.planKey) });
}

export function TrialsPage() {
  const { t } = useTranslation('admin');
  const canWrite = useMay('plans.write');
  const form = useShown();
  const ending = useShown();
  const [said, setSaid] = useState('');
  /** The link the browser refused to copy, to be copied by hand. */
  const [byHand, setByHand] = useState('');
  /** Counts what was begun, so that a late answer of the clipboard says nothing over it. */
  const turn = useRef(0);
  const begin = (): number => {
    setSaid('');
    setByHand('');
    turn.current += 1;
    return turn.current;
  };
  const show = (offer: TrialOffer | null) => {
    begin();
    form.show(offer);
  };
  const copy = async (offer: TrialOffer) => {
    const mine = begin();
    const code = offer.code ?? '';
    const link = signupLink(code, offer.planKey, window.location);
    try {
      await navigator.clipboard.writeText(link);
      // On a host that is not `admin.` the page does not know the address of the customers' app.
      const key = link.startsWith('/') ? 'trialsPage.copiedPath' : 'trialsPage.copied';
      if (turn.current === mine) setSaid(t(key, { code }));
    } catch {
      if (turn.current !== mine) return;
      setSaid(t('trialsPage.copyFailed', { code }));
      setByHand(link);
    }
  };
  return (
    <>
      <StaffPage
        title={t('trialsPage.title')}
        intro={t('trialsPage.intro')}
        permission="tenants.read"
        action={
          canWrite ? { label: t('trialsPage.create'), onSelect: () => show(null) } : undefined
        }
        said={said}
      >
        {byHand ? (
          <p data-slot="link-by-hand" className="m-0 break-all text-sm select-all">
            {byHand}
          </p>
        ) : null}
        <Offers
          canWrite={canWrite}
          onOpen={show}
          onCopy={copy}
          onEnd={(offer) => {
            begin();
            ending.show(offer);
          }}
        />
      </StaffPage>
      {form.shown.id === 0 ? null : (
        <OfferForm
          key={`form-${form.shown.id}`}
          open={form.shown.open}
          offer={form.shown.offer}
          canWrite={canWrite}
          onClose={form.close}
          onSaved={(who) => {
            form.close();
            setSaid(t('trialsPage.saved', { who }));
          }}
        />
      )}
      {ending.shown.offer === null ? null : (
        <EndQuestion
          key={`end-${ending.shown.id}`}
          open={ending.shown.open}
          offer={ending.shown.offer}
          onClose={ending.close}
          onEnded={(who) => {
            ending.close();
            setSaid(t('trialsPage.ended', { who }));
          }}
        />
      )}
    </>
  );
}

function EndQuestion({
  open,
  offer,
  onClose,
  onEnded,
}: {
  open: boolean;
  offer: TrialOffer;
  onClose: () => void;
  onEnded: (who: string) => void;
}) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const plans = usePlans();
  const whoIs = useWho();
  const who = whoIs(offer, plans);
  const sameStaff = useSameStaff(open);
  const end = useMutation({
    mutationFn: async () => {
      await sameStaff();
      return api.trials.offers.end({ id: offer.id });
    },
    onMutate: sameSession,
    onSuccess: (answer, _input, isMine) => {
      if (isMine()) storeOffer(queryClient, answer);
      onEnded(who);
    },
  });
  const problem = end.isError ? issueText('trialsPage', end.error).problem : null;
  return (
    <ConfirmDialog
      open={open}
      title={t('trialsPage.endTitle', { who })}
      text={t('trialsPage.endText')}
      confirm={t('trialsPage.end')}
      destructive
      busy={end.isPending}
      problem={problem ? t(problem) : undefined}
      // A refusal is drawn from `end.error`; the promise only says when it is over.
      onConfirm={() => end.mutateAsync().then(noop, noop)}
      onClose={onClose}
    />
  );
}

const noop = (): void => {};

const PILL =
  'inline-flex h-8 items-center rounded-full border px-3.5 text-sm font-semibold outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50';

/** One filter as pills: "all" first, then each value; the chosen one is pressed. */
function Pills({
  name,
  label,
  all,
  value,
  options,
  onChoose,
}: {
  name: string;
  label: string;
  all: string;
  value: string | undefined;
  options: { value: string; label: string }[];
  onChoose: (value: string | undefined) => void;
}) {
  return (
    <fieldset data-filter={name} className="flex min-w-0 flex-wrap items-center gap-2">
      <legend className="sr-only">{label}</legend>
      {[{ value: '', label: all }, ...options].map((option) => {
        const on = (value ?? '') === option.value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={on}
            data-value={option.value}
            className={cn(PILL, on ? 'border-foreground bg-foreground text-card' : 'bg-card')}
            onClick={() => onChoose(option.value || undefined)}
          >
            {option.label}
          </button>
        );
      })}
    </fieldset>
  );
}

function Offers({
  canWrite,
  onOpen,
  onCopy,
  onEnd,
}: {
  canWrite: boolean;
  onOpen: (offer: TrialOffer | null) => void;
  onCopy: (offer: TrialOffer) => void;
  onEnd: (offer: TrialOffer) => void;
}) {
  const { t, i18n } = useTranslation('admin');
  const navigate = useNavigate();
  const filter = validateTrialsSearch(useSearch({ strict: false }) as Record<string, unknown>);
  // The route has just loaded them, a failure included; "Try again" asks again.
  const offers = useQuery({ ...offersQuery(filter), refetchOnMount: false, retryOnMount: false });
  const plans = usePlans();
  const whoIs = useWho();
  const number = new Intl.NumberFormat(i18n.language);
  const moment = new Intl.DateTimeFormat(i18n.language, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  });
  const choose = (patch: { [K in keyof TrialsSearch]: string | undefined }) =>
    void navigate({
      to: '/trials',
      // From the newest address, not the drawn one: a second filter may be chosen before that.
      search: (last: object) => validateTrialsSearch({ ...last, ...patch }),
      replace: true,
    });
  const filtered = Object.keys(filter).length > 0;
  // A plan of the address that no plan of the list has keeps its pill, so it can be seen.
  const planKeys = plans.map((plan) => plan.key);
  if (filter.plan && !planKeys.includes(filter.plan)) planKeys.push(filter.plan);

  return (
    <>
      <div className="flex flex-col gap-2">
        <Pills
          name="scope"
          label={t('trialsPage.scope')}
          all={t('trialsPage.allScopes')}
          value={filter.scope}
          options={SCOPES.map((value) => ({
            value,
            label: t(`trialsPage.scopeValue.${value}`),
          }))}
          onChoose={(scope) => choose({ scope })}
        />
        <Pills
          name="status"
          label={t('trialsPage.status')}
          all={t('trialsPage.allStatuses')}
          value={filter.status}
          options={STATUSES.map((value) => ({
            value,
            label: t(`trialsPage.statusValue.${value}`),
          }))}
          onChoose={(status) => choose({ status })}
        />
        <Pills
          name="plan"
          label={t('trialsPage.plan')}
          all={t('trialsPage.allPlans')}
          value={filter.plan}
          options={planKeys.map((key) => ({ value: key, label: nameOfPlan(plans, key) }))}
          onChoose={(plan) => choose({ plan })}
        />
      </div>
      {canWrite ? null : (
        <p className="m-0 text-sm text-muted-foreground">{t('trialsPage.readOnly')}</p>
      )}
      <PageState
        query={offers}
        loading={t('trialsPage.loading')}
        failed={t('trialsPage.failed')}
        empty={(data) => {
          if (data.offers.length > 0) return null;
          if (filtered) {
            return {
              title: t('trialsPage.noMatch'),
              text: t('trialsPage.noMatchText'),
              action: {
                label: t('trialsPage.showAll'),
                onSelect: () => choose({ scope: undefined, status: undefined, plan: undefined }),
              },
            };
          }
          return {
            title: t('trialsPage.empty'),
            text: t('trialsPage.emptyText'),
            action: canWrite
              ? { label: t('trialsPage.emptyAction'), onSelect: () => onOpen(null) }
              : undefined,
          };
        }}
      >
        {({ offers: rows }) => (
          <TableBox wide label={t('trialsPage.title')}>
            <Table data-slot="trials">
              <TableHeader>
                <TableRow>
                  <TableHead>{t('trialsPage.who')}</TableHead>
                  <TableHead>{t('trialsPage.plan')}</TableHead>
                  <TableHead className="text-end">{t('trialsPage.days')}</TableHead>
                  <TableHead>{t('trialsPage.card')}</TableHead>
                  <TableHead>{t('trialsPage.used')}</TableHead>
                  <TableHead>{t('trialsPage.validUntil')}</TableHead>
                  <TableHead>{t('trialsPage.status')}</TableHead>
                  <TableHead>
                    <span className="sr-only">{t('trialsPage.actions')}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((offer) => {
                  const who = whoIs(offer, plans);
                  const active = offer.status === 'active';
                  const change = canWrite && active;
                  const state = offerState(offer, Date.now());
                  return (
                    <TableRow key={offer.id} data-offer={offer.id}>
                      <th scope="row" className="px-3 py-2 text-start align-middle">
                        <span className="block font-bold">{who}</span>
                        <span className="block text-[13px] font-normal text-muted-foreground">
                          {t(`trialsPage.scopeValue.${offer.scope}`)}
                        </span>
                      </th>
                      <TableCell data-label={t('trialsPage.plan')}>
                        {nameOfPlan(plans, offer.planKey)}
                      </TableCell>
                      <TableCell
                        data-label={t('trialsPage.days')}
                        className="text-end tabular-nums"
                      >
                        {offer.days === undefined
                          ? t('trialsPage.noEnd')
                          : number.format(offer.days)}
                      </TableCell>
                      <TableCell data-label={t('trialsPage.card')}>
                        {t(offer.cardRequired ? 'trialsPage.cardNeeded' : 'trialsPage.noCard')}
                      </TableCell>
                      <TableCell data-label={t('trialsPage.used')} className="tabular-nums">
                        {offer.maxUses === null
                          ? t('trialsPage.usedNoLimit', { uses: number.format(offer.uses) })
                          : t('trialsPage.usedOf', {
                              uses: number.format(offer.uses),
                              max: number.format(offer.maxUses),
                            })}
                      </TableCell>
                      <TableCell data-label={t('trialsPage.validUntil')}>
                        {offer.validUntil === null
                          ? t('trialsPage.noEnd')
                          : moment.format(new Date(offer.validUntil))}
                      </TableCell>
                      <TableCell data-label={t('trialsPage.status')}>
                        <Badge variant={state === 'active' ? 'secondary' : 'outline'}>
                          {t(`trialsPage.statusValue.${state}`)}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap justify-end gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            aria-label={t(
                              change ? 'trialsPage.changeName' : 'trialsPage.viewName',
                              { who },
                            )}
                            onClick={() => onOpen(offer)}
                          >
                            {t(change ? 'trialsPage.change' : 'trialsPage.view')}
                          </Button>
                          {offer.scope === 'campaign' && state === 'active' ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              aria-label={t('trialsPage.copyName', { who })}
                              onClick={() => onCopy(offer)}
                            >
                              {t('trialsPage.copy')}
                            </Button>
                          ) : null}
                          {change ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              aria-label={t('trialsPage.endName', { who })}
                              onClick={() => onEnd(offer)}
                            >
                              {t('trialsPage.end')}
                            </Button>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableBox>
        )}
      </PageState>
    </>
  );
}
