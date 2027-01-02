// What staff can do with one website: stop it, end the stop, ask the automation, give or take the
// main domain, and look at a waiting version and clear it. Each change is asked first and says what
// follows for the company; what the question was about is what is sent.
import type { SiteStopCode, StaffSiteDetail } from '@erp/api-contract-admin';
import { siteStopCodeSchema } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Button, Input } from '@erp/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { type ReactNode, useState } from 'react';
import { api } from '../../../api';
import { useKeepFocus } from '../../../views/care/keep-focus';
import { Field, useMay } from '../../../views/page-parts';
import { overridesQuery } from '../../../views/tenants/overrides-query';
import { Told, type ToldMessage } from '../../catalogue/parts';
import { Ask } from '../parts';
import { refusalOf, SITES_KEY, useQuestion } from '../queries';
import { mainDomainOf, reasonRule, siteHref, stopWords } from '../words';
import { LookDrawer } from './look-view';
import { lookQuery, signInAgain, siteQuery } from './queries';

const SELECT =
  'h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring';

const WISH_MAX = 1_000;

export function SiteActions({
  site,
  children,
}: {
  site: StaffSiteDetail;
  children: (slots: {
    actions: ReactNode;
    onLook: ((versionId: string) => void) | null;
  }) => ReactNode;
}) {
  const { t } = useTranslation('admin');
  const client = useQueryClient();
  const router = useRouter();
  const mayManage = useMay('sites.manage');
  const mayMain = useMay('sites.mainDomain');
  const mayTenants = useMay('tenants.read');
  const keepFocus = useKeepFocus();
  const name = { tenantId: site.tenantId, siteId: site.siteId };
  const [told, setTold] = useState<ToldMessage | null>(null);
  /** `times` makes each opening a reading of its own. */
  const [looked, setLooked] = useState({ open: false, versionId: '', times: 0 });
  const [drawerTold, setDrawerTold] = useState<ToldMessage | null>(null);
  const [code, setCode] = useState<SiteStopCode | ''>('');
  const [typed, setTyped] = useState('');

  const siteKey = siteQuery(name).queryKey;
  const listKey = [...SITES_KEY, 'list'];
  /** What the server answered is what the page shows; the list is read anew when it is opened. */
  const keep = (answer: StaffSiteDetail) => {
    client.setQueryData(siteKey, answer);
    void client.invalidateQueries({ queryKey: listKey });
  };
  const common = {
    noAnswer: t('sites.noAnswer'),
    tell: setTold,
    reread: [siteKey, listKey],
  };
  const refusedOf = (action: string) => (refusal: string) =>
    t([`sites.act.${action}.refused.${refusal}`, `sites.conflict.${refusal}`, 'sites.refused'], {
      code: refusal,
    });

  const stop = useQuestion<true, StaffSiteDetail>({
    ...common,
    // `code` is what is chosen at the press; without one the press is not offered.
    send: (_about, reason) =>
      api.staff.sites.stop({ ...name, code: siteStopCodeSchema.parse(code), reason }),
    done: (answer) => {
      keep(answer);
      return t('sites.act.stop.done');
    },
    refused: refusedOf('stop'),
  });
  const endStop = useQuestion<{ rev: number }, StaffSiteDetail>({
    ...common,
    send: ({ rev }, reason) => api.staff.sites.endStop({ ...name, expectedRev: rev, reason }),
    done: (answer) => {
      keep(answer);
      return t(answer.flagged ? 'sites.act.endStop.doneFlagged' : 'sites.act.endStop.done');
    },
    refused: refusedOf('endStop'),
  });
  const build = useQuestion<true, { buildId: string }>({
    ...common,
    field: 'wish',
    send: (_about, wish) => api.staff.sites.build({ ...name, ...(wish === '' ? {} : { wish }) }),
    done: () => {
      // A list that was being read for the first time was held up for this answer.
      void client.invalidateQueries({ queryKey: listKey });
      return t('sites.act.build.done');
    },
    refused: refusedOf('build'),
  });
  const main = useQuestion<{ on: boolean }, StaffSiteDetail>({
    ...common,
    send: ({ on }, reason) => api.staff.sites.giveMainDomain({ ...name, on, reason }),
    done: (answer, { on }) => {
      keep(answer);
      return t(on ? 'sites.act.mainOn.done' : 'sites.act.mainOff.done');
    },
    refused: (refusal, { on }) => refusedOf(on ? 'mainOn' : 'mainOff')(refusal),
  });

  // The drawer and its one change.
  const reading = lookQuery(name, looked.versionId, looked.times);
  const look = useQuery({ ...reading, enabled: looked.open });
  const lookKey = reading.queryKey;
  const closeDrawer = () => setLooked((last) => ({ ...last, open: false }));
  const clear = useQuestion<{ versionId: string; flagId: string; number: number }, StaffSiteDetail>(
    {
      held: looked.open,
      send: ({ versionId, flagId }, reason) =>
        api.staff.sites.clear({ ...name, versionId, flagId, reason }),
      done: (answer, { number }) => {
        keep(answer);
        closeDrawer();
        setTold({ tone: 'done', text: t('sites.act.clear.done', { number }) });
        return t('sites.act.clear.done', { number });
      },
      refused: refusedOf('clear'),
      noAnswer: t('sites.noAnswer'),
      tell: setDrawerTold,
      reread: [siteKey, listKey, lookKey],
    },
  );
  const lookRefused = refusalOf(look.error);

  // The main domain: which company may have it, and whether this website has it.
  const domain = mainDomainOf(window.location.hostname);
  const owner = useQuery({
    ...overridesQuery(site.tenantId),
    enabled: mayMain && mayTenants && domain !== null,
  });
  const names = domain === null ? [] : [domain, `www.${domain}`];
  const held = names.filter((one) => site.addresses.some((address) => address.hostname === one));
  /** Null: it cannot be read with this role, or could not be read; the server still decides. */
  const owns = owner.data
    ? owner.data.features.some((feature) => feature.key === 'staff' && feature.override === true)
    : mayTenants && !owner.isError
      ? undefined
      : null;
  const mayPut = mayMain && held.length < names.length && (owns === true || owns === null);
  const mayTake = mayMain && held.length > 0;

  const askMain = (on: boolean) => {
    setTyped('');
    main.ask({ on });
  };
  const signInButton = (signIn: boolean) =>
    signIn ? (
      <Button
        type="button"
        variant="outline"
        className="self-start"
        onClick={() => void signInAgain(router, siteHref(site.tenantId, site.siteId))}
      >
        {t('sites.signIn.again')}
      </Button>
    ) : null;
  const stopped = site.status === 'stopped';
  const mainKey = main.about?.on === false ? 'mainOff' : 'mainOn';

  const actions = (
    <div {...keepFocus} data-slot="site-actions" className="flex min-w-0 flex-col gap-3">
      <Told told={told} />
      <div className="flex min-w-0 flex-wrap gap-2 empty:hidden">
        {mayManage ? (
          <Button
            type="button"
            variant={stopped ? 'outline' : 'destructive'}
            onClick={() => {
              setCode('');
              stop.ask(true);
            }}
          >
            {t(stopped ? 'sites.act.stop.change' : 'sites.act.stop.button')}
          </Button>
        ) : null}
        {mayManage && stopped ? (
          <Button type="button" onClick={() => endStop.ask({ rev: site.rev })}>
            {t('sites.act.endStop.button')}
          </Button>
        ) : null}
        {mayManage && site.canBuild ? (
          <Button type="button" variant="outline" onClick={() => build.ask(true)}>
            {t('sites.act.build.button')}
          </Button>
        ) : null}
        {mayPut ? (
          <Button type="button" variant="outline" onClick={() => askMain(true)}>
            {t('sites.act.mainOn.button')}
          </Button>
        ) : null}
        {mayTake ? (
          <Button type="button" variant="outline" onClick={() => askMain(false)}>
            {t('sites.act.mainOff.button')}
          </Button>
        ) : null}
      </div>
      {mayManage ? null : (
        <p className="m-0 text-sm text-muted-foreground">{t('sites.one.mayNotStop')}</p>
      )}
      {mayMain && domain === null ? (
        <p data-slot="main-no-name" className="m-0 text-sm text-muted-foreground">
          {t('sites.act.mainOn.noName')}
        </p>
      ) : null}
      {mayMain && owns === false && !mayTake ? (
        <p data-slot="main-not-here" className="m-0 text-sm text-muted-foreground">
          {t('sites.act.mainOn.notHere')}
        </p>
      ) : null}
      {mayPut && owns === null ? (
        <p data-slot="main-unknown" className="m-0 text-sm text-muted-foreground">
          {t('sites.act.mainOn.unknown')}
        </p>
      ) : null}

      <Ask
        state={stop.state}
        title={t(stopped ? 'sites.act.stop.titleAgain' : 'sites.act.stop.title')}
        subject={t(stopped ? 'sites.act.stop.textAgain' : 'sites.act.stop.text')}
        confirm={t('sites.act.stop.confirm')}
        destructive
        confirmDisabled={code === ''}
        reason={reasonRule(t)}
      >
        <Field id="sites-stop-code" label={t('sites.act.stop.code')} required>
          {(control) => (
            <select
              {...control}
              className={SELECT}
              value={code}
              onChange={(event) => {
                const next = siteStopCodeSchema.safeParse(event.target.value);
                setCode(next.success ? next.data : '');
              }}
            >
              <option value="">{t('sites.act.stop.choose')}</option>
              {siteStopCodeSchema.options.map((one) => (
                <option key={one} value={one}>
                  {stopWords(one, t)}
                </option>
              ))}
            </select>
          )}
        </Field>
        {signInButton(stop.signIn)}
      </Ask>
      <Ask
        state={endStop.state}
        title={t('sites.act.endStop.title')}
        subject={t('sites.act.endStop.text')}
        confirm={t('sites.act.endStop.confirm')}
        reason={reasonRule(t)}
      >
        {signInButton(endStop.signIn)}
      </Ask>
      <Ask
        state={build.state}
        title={t('sites.act.build.title')}
        subject={t('sites.act.build.text')}
        confirm={t('sites.act.build.confirm')}
        reason={{ label: t('sites.act.build.wish'), min: 0, max: WISH_MAX }}
      >
        {signInButton(build.signIn)}
      </Ask>
      <Ask
        state={main.state}
        title={t(`sites.act.${mainKey}.title`, { domain })}
        subject={t(`sites.act.${mainKey}.text`, { domain })}
        confirm={t(`sites.act.${mainKey}.confirm`)}
        destructive={mainKey === 'mainOff'}
        confirmDisabled={typed.trim().toLowerCase() !== domain}
        reason={reasonRule(t)}
      >
        <Field id="sites-domain" label={t('sites.act.domain', { domain })} required>
          {(control) => (
            <Input
              {...control}
              dir="ltr"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
            />
          )}
        </Field>
        {signInButton(main.signIn)}
      </Ask>

      <LookDrawer
        open={looked.open}
        onClose={closeDrawer}
        told={drawerTold}
        look={{
          data: look.data,
          error: look.error,
          isError: look.isError,
          refetch: look.refetch,
          staleSince: look.isRefetchError ? look.dataUpdatedAt : null,
        }}
        failed={
          lookRefused && lookRefused.field === null
            ? t([
                `sites.look.refused.${lookRefused.code}`,
                `sites.conflict.${lookRefused.code}`,
                'sites.look.failed',
              ])
            : t('sites.look.failed')
        }
        onClear={(shown) => {
          // A drawer that fades out still takes a press: the question would stand over the next one.
          if (!looked.open) return;
          clear.ask({ versionId: shown.versionId, flagId: shown.flagId, number: shown.number });
        }}
      >
        <Ask
          state={clear.state}
          title={t('sites.act.clear.title', { number: clear.about?.number ?? 0 })}
          subject={t('sites.act.clear.text')}
          confirm={t('sites.act.clear.confirm')}
          reason={reasonRule(t)}
        >
          {signInButton(clear.signIn)}
        </Ask>
      </LookDrawer>
    </div>
  );

  return children({
    actions,
    onLook: mayManage
      ? (id) => {
          setTold(null);
          setDrawerTold(null);
          setLooked(({ times }) => ({ open: true, versionId: id, times: times + 1 }));
        }
      : null,
  });
}
