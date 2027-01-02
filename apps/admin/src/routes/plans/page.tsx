// `/plans` and `/plans/$planKey`: the plans as data (owner, 19 December 2026). The list shows every
// plan and makes a new one; a plan's page changes its content (the drawer), shows every feature
// with a switch that gives it to the plan or takes it away (`plans.setFeature`), so the workspaces
// on the plan, new ones included, get the module, and holds its limits. Reads need `tenants.read`;
// changes need `plans.write`. The staff feature `admin.core` is never shown, and `staff` is given
// by an override only (the server refuses it on a plan).
import type { Plan } from '@erp/api-contract-admin';
import { FEATURES } from '@erp/config';
import { useTranslation } from '@erp/i18n';
import {
  Badge,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import { api, errorCode, issuesOf } from '../../api';
import { sameSession } from '../../staff-session';
import {
  conflictReason,
  issueKeys,
  PageState,
  StaffPage,
  TableBox,
  useMay,
} from '../../views/page-parts';
import { useSameStaff } from '../../views/same-staff';
import { AfterCancellation } from './after-cancellation';
import { LiveQuestion } from './live-question';
import { PlanForm } from './plan-form';
import { PlanLimits } from './plan-limits';
import { PlanPriceSection } from './prices';
import { planQuery, planScope, plansListQuery, storePlan } from './queries';

/**
 * Features a plan can never hold: the staff API, the owner's entitlement (override only), and the
 * automatic deletion of closed accounts, given to single accounts which staff checked.
 */
const NOT_FOR_PLANS = new Set(['admin.core', 'staff', 'lifecycle.auto_delete']);
/** The features a plan's page lists, in the order of `FEATURES`. */
export const PLAN_FEATURES = FEATURES.filter((f) => !NOT_FOR_PLANS.has(f.key));

/** The drawer: `id` draws it anew at each opening. */
type Opened = { id: number; open: boolean };

function useDrawer() {
  const [opened, setOpened] = useState<Opened>({ id: 0, open: false });
  return {
    opened,
    show: () => setOpened((last) => ({ id: last.id + 1, open: true })),
    close: () => setOpened((last) => ({ ...last, open: false })),
  };
}

export function PlansPage() {
  const { t } = useTranslation('admin');
  const canWrite = useMay('plans.write');
  const drawer = useDrawer();
  const [said, setSaid] = useState('');
  const create = () => {
    setSaid('');
    drawer.show();
  };
  return (
    <>
      <StaffPage
        title={t('plansPage.title')}
        intro={t('plansPage.intro')}
        permission="tenants.read"
        action={canWrite ? { label: t('plansPage.create'), onSelect: create } : undefined}
        said={said}
      >
        <Plans canWrite={canWrite} onCreate={create} />
      </StaffPage>
      {drawer.opened.id === 0 ? null : (
        <PlanForm
          key={drawer.opened.id}
          open={drawer.opened.open}
          plan={null}
          canWrite={canWrite}
          onClose={drawer.close}
          onSaved={(plan) => {
            drawer.close();
            setSaid(t('plansPage.saved', { name: plan.name }));
          }}
        />
      )}
    </>
  );
}

function Plans({ canWrite, onCreate }: { canWrite: boolean; onCreate: () => void }) {
  const { t } = useTranslation('admin');
  const plans = useQuery({ ...plansListQuery(), refetchOnMount: false, retryOnMount: false });
  return (
    <PageState
      query={plans}
      loading={t('plansPage.loading')}
      failed={t('plansPage.failed')}
      empty={(data) =>
        data.plans.length > 0
          ? null
          : {
              title: t('plansPage.empty'),
              text: t('plansPage.emptyText'),
              action: canWrite
                ? { label: t('plansPage.emptyAction'), onSelect: onCreate }
                : undefined,
            }
      }
    >
      {({ plans: rows }) => (
        <>
          {canWrite ? null : (
            <p className="m-0 text-sm text-muted-foreground">{t('plansPage.readOnly')}</p>
          )}
          <TableBox wide label={t('plansPage.title')}>
            <Table data-slot="plans">
              <TableHeader>
                <TableRow>
                  <TableHead>{t('plansPage.name')}</TableHead>
                  <TableHead>{t('plansPage.key')}</TableHead>
                  <TableHead>{t('plansPage.status')}</TableHead>
                  <TableHead>{t('plansPage.public')}</TableHead>
                  <TableHead className="text-end">{t('plansPage.features')}</TableHead>
                  <TableHead className="text-end">{t('plansPage.tenants')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((plan) => (
                  <TableRow key={plan.key} data-plan={plan.key}>
                    <TableCell>
                      <Link
                        to="/plans/$planKey"
                        params={{ planKey: plan.key }}
                        className="inline-flex items-center font-medium text-primary underline-offset-4 hover:underline max-md:min-h-11"
                      >
                        {plan.name || plan.key}
                      </Link>
                    </TableCell>
                    <TableCell data-label={t('plansPage.key')} className="text-muted-foreground">
                      {plan.key}
                    </TableCell>
                    <TableCell data-label={t('plansPage.status')}>
                      <Badge variant={plan.status === 'active' ? 'secondary' : 'outline'}>
                        {t(`plansPage.statusValue.${plan.status}`)}
                      </Badge>
                    </TableCell>
                    <TableCell data-label={t('plansPage.public')}>
                      {t(plan.public ? 'plansPage.yes' : 'plansPage.no')}
                    </TableCell>
                    <TableCell data-label={t('plansPage.features')} className="text-end">
                      {plan.features.length}
                    </TableCell>
                    <TableCell data-label={t('plansPage.tenants')} className="text-end">
                      {plan.tenantCount}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableBox>
        </>
      )}
    </PageState>
  );
}

/** `plans.get` refuses a key it does not know as `VALIDATION`. */
const isUnknown = (error: unknown): boolean =>
  errorCode(error) === 'NOT_FOUND' ||
  issuesOf(error).some(({ code }) => code === 'unknown_plan' || code === 'invalid_key');

export function PlanPage({ planKey }: { planKey: string }) {
  const { t } = useTranslation('admin');
  const canRead = useMay('tenants.read');
  const canWrite = useMay('plans.write');
  const drawer = useDrawer();
  const [said, setSaid] = useState('');
  const query = useQuery({
    ...planQuery(planKey),
    enabled: canRead,
    refetchOnMount: false,
    retryOnMount: false,
  });
  const plan = canRead ? query.data : undefined;
  /** The last change of a feature or a limit was refused: why, as keys for `t()`. */
  const [failed, setFailed] = useState<string[] | null>(null);
  const saved = (name: string) => setSaid(t('plansPage.saved', { name }));
  /** A new change begins: what was said of the last one goes. */
  const begin = () => {
    setSaid('');
    setFailed(null);
  };
  return (
    <>
      <StaffPage
        title={plan?.name || planKey}
        intro={plan ? t('plansPage.planIntro', { count: plan.tenantCount }) : ''}
        permission="tenants.read"
        action={
          plan
            ? {
                label: t(canWrite ? 'plansPage.changeContent' : 'plansPage.viewContent'),
                onSelect: () => {
                  begin();
                  drawer.show();
                },
              }
            : undefined
        }
        said={said}
      >
        <Link
          to="/plans"
          className="inline-flex items-center self-start text-sm text-muted-foreground hover:text-foreground max-md:min-h-11"
        >
          {t('plansPage.back')}
        </Link>
        <PageState
          query={query}
          loading={t('plansPage.loading')}
          failed={t(isUnknown(query.error) ? 'plansPage.notFound' : 'plansPage.failed')}
        >
          {(data) => (
            <PlanContent
              plan={data}
              canWrite={canWrite}
              failed={failed}
              onStart={begin}
              onSaid={setSaid}
              onFailed={(error) => {
                const reason = conflictReason(error);
                setFailed(
                  reason === null ? ['plansPage.saveFailed'] : issueKeys('plansPage', reason),
                );
              }}
              onSaved={() => saved(data.name || data.key)}
            />
          )}
        </PageState>
      </StaffPage>
      {drawer.opened.id === 0 || !plan ? null : (
        <PlanForm
          key={drawer.opened.id}
          open={drawer.opened.open}
          plan={plan}
          canWrite={canWrite}
          onClose={drawer.close}
          onSaved={(answer) => {
            drawer.close();
            saved(answer.name);
          }}
        />
      )}
    </>
  );
}

function PlanContent({
  plan,
  canWrite,
  failed,
  onStart,
  onSaid,
  onFailed,
  onSaved,
}: {
  plan: Plan;
  canWrite: boolean;
  failed: string[] | null;
  onStart: () => void;
  onSaid: (text: string) => void;
  onFailed: (error: unknown) => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const [question, setQuestion] = useState<{ feature: string; on: boolean } | null>(null);
  const sameStaff = useSameStaff(question !== null);
  /** True from the click on: `isPending` is drawn a turn later, after a second click. */
  const sending = useRef(false);
  const setFeature = useMutation({
    scope: planScope(plan.key),
    mutationFn: async (v: { feature: string; on: boolean }) => {
      await sameStaff();
      return api.plans.setFeature({ key: plan.key, ...v });
    },
    onMutate: sameSession,
    onSuccess: (answer, _change, isMine) => {
      if (isMine()) storePlan(queryClient, answer);
      onSaved();
    },
    onError: onFailed,
  });
  const send = async (v: { feature: string; on: boolean }): Promise<void> => {
    if (sending.current) return;
    sending.current = true;
    // A refusal is shown by `onError`.
    await setFeature.mutateAsync(v).catch(() => undefined);
    sending.current = false;
  };
  const held = new Set(plan.features);
  const pending = setFeature.isPending ? setFeature.variables?.feature : undefined;
  // What the plan holds that this build does not know: shown, and no switch (the server refuses).
  const unknown = plan.features.filter((key) => !FEATURES.some((f) => f.key === key));

  return (
    <div className="flex min-w-0 flex-col gap-6" data-slot="plan-page" data-plan={plan.key}>
      {failed ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {t(failed)}
        </p>
      ) : null}
      {canWrite ? null : (
        <p id="plan-read-only" className="m-0 text-sm text-muted-foreground">
          {t('plansPage.readOnly')}
        </p>
      )}
      <AfterCancellation plan={plan} />
      <PlanPriceSection
        key={plan.key}
        plan={plan}
        canWrite={canWrite}
        onStart={onStart}
        onSaid={onSaid}
      />
      <TableBox label={t('plansPage.features')}>
        <Table data-slot="plan-features">
          <TableHeader>
            <TableRow>
              <TableHead>{t('plansPage.feature')}</TableHead>
              <TableHead className="w-24 text-end">{t('plansPage.onPlan')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {PLAN_FEATURES.map((f) => {
              const on = held.has(f.key);
              const id = `feature-${f.key}`;
              return (
                <TableRow key={f.key} data-feature={f.key} data-on={on}>
                  <TableCell className="whitespace-normal">
                    <label htmlFor={id} className="font-medium">
                      {f.key}
                    </label>
                    <span id={`${id}-help`} className="block text-sm text-muted-foreground">
                      {f.description}
                    </span>
                  </TableCell>
                  <TableCell className="text-end">
                    {/* biome-ignore lint/a11y/noLabelWithoutControl: the switch is the control inside; its name is the label of the first column. */}
                    <label className="inline-flex items-center justify-end max-md:min-h-11 max-md:min-w-11">
                      <Switch
                        id={id}
                        checked={on}
                        // Without `plans.write` the switch is off limits; while a save runs it
                        // stays enabled (a disabled control loses the focus), a click is ignored.
                        disabled={!canWrite}
                        aria-disabled={pending !== undefined || undefined}
                        aria-busy={pending === f.key}
                        aria-describedby={canWrite ? `${id}-help` : `${id}-help plan-read-only`}
                        onCheckedChange={(next) => {
                          if (pending !== undefined || sending.current) return;
                          onStart();
                          const change = { feature: f.key, on: next };
                          if (plan.tenantCount > 0) setQuestion(change);
                          else void send(change);
                        }}
                      />
                    </label>
                  </TableCell>
                </TableRow>
              );
            })}
            {unknown.map((key) => (
              <TableRow key={key} data-feature={key} data-on>
                <TableCell className="font-medium whitespace-normal">{key}</TableCell>
                <TableCell className="text-end">{t('plansPage.on')}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableBox>
      <PlanLimits
        plan={plan}
        canWrite={canWrite}
        onStart={onStart}
        onSaved={onSaved}
        onFailed={onFailed}
      />
      <LiveQuestion
        open={question !== null}
        kind="change"
        count={plan.tenantCount}
        busy={setFeature.isPending}
        onConfirm={() =>
          question ? send(question).then(() => setQuestion(null)) : Promise.resolve()
        }
        onClose={() => setQuestion(null)}
      />
    </div>
  );
}
