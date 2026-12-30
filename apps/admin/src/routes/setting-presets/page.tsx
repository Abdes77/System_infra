// `/setting-presets` (TUI08, QU08.7): what the settings of the modules start with for a plan or a
// named preset. The preset stands in the address. Per module every setting: the built-in value and,
// where a preset may hold it, the preset's value with "Set" and "Remove". Seen with `tenants.read`,
// changed with `plans.write`. A new named preset exists once its first value is set.
import type { Plan } from '@erp/api-contract-admin';
import { useNamespacesOf, useTranslation } from '@erp/i18n';
import { Button, Input } from '@erp/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import { api, errorCode, meQuery, staffUsersQuery } from '../../api';
import { sameSession } from '../../staff-session';
import {
  ConfirmDialog,
  Field,
  issueKeys,
  issueText,
  PageState,
  StaffPage,
  useMay,
} from '../../views/page-parts';
import { useSameStaff } from '../../views/same-staff';
import { plansListQuery } from '../plans/queries';
import { fieldOf, fitsField, ShownValue } from './field';
import {
  type Declaration,
  isPresetName,
  modulesQuery,
  NAMED_PRESET,
  PLAN_PREFIX,
  type PresetData,
  presetQuery,
  readAgain,
  type SettingPresetRow,
  storeChange,
  validatePresetsSearch,
} from './queries';
import { type Target, ValueForm } from './value-form';

const NS = 'presetsPage';

type Modules = Awaited<ReturnType<typeof api.staff.settingPresets.modules>>['modules'];
type Opened = { id: number; open: boolean; target: Target };
type Removal = {
  open: boolean;
  preset: string;
  module: string;
  key: string;
  name: string;
  /** Whether workspaces read the value: only then does its removal change anything for them. */
  read: boolean;
  problem?: string | undefined;
};
/** The result of the last change, and of which row. */
type Said = { row: string; key: 'saved' | 'removed' };

export function SettingPresetsPage() {
  const { t } = useTranslation('admin');
  const canWrite = useMay('plans.write');
  const [naming, setNaming] = useState<{ id: number; open: boolean }>({ id: 0, open: false });
  return (
    <>
      <StaffPage
        title={t('presetsPage.title')}
        intro={t('presetsPage.intro')}
        permission="tenants.read"
        action={
          canWrite
            ? {
                label: t('presetsPage.newPreset'),
                onSelect: () => setNaming((n) => ({ id: n.id + 1, open: true })),
              }
            : undefined
        }
      >
        <Presets canWrite={canWrite} />
      </StaffPage>
      {naming.id === 0 ? null : (
        <NewPreset
          key={naming.id}
          open={naming.open}
          onClose={() => setNaming((n) => ({ ...n, open: false }))}
        />
      )}
    </>
  );
}

function useChoose() {
  const navigate = useNavigate();
  return (preset: string) =>
    void navigate({ to: '/setting-presets', search: () => ({ preset }) as object, replace: true });
}

/** The box for the name of a new preset: it only opens the preset, nothing is stored. */
function NewPreset({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation('admin');
  const choose = useChoose();
  const [name, setName] = useState('');
  const [wrong, setWrong] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const create = () => {
    const typed = name.trim();
    if (!NAMED_PRESET.test(typed)) {
      setWrong(true);
      input.current?.focus();
      return;
    }
    onClose();
    choose(typed);
  };
  return (
    <ConfirmDialog
      open={open}
      title={t('presetsPage.newPreset')}
      text={t('presetsPage.newNote')}
      confirm={t('presetsPage.openNew')}
      onConfirm={create}
      onClose={onClose}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          create();
        }}
      >
        <Field
          id="preset-name"
          label={t('presetsPage.name')}
          required
          help={t('presetsPage.nameHelp')}
          error={wrong ? t('presetsPage.issue.invalid_preset') : undefined}
        >
          {(control) => (
            <Input
              {...control}
              ref={input}
              autoCapitalize="none"
              autoComplete="off"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setWrong(false);
              }}
            />
          )}
        </Field>
      </form>
    </ConfirmDialog>
  );
}

function Presets({ canWrite }: { canWrite: boolean }) {
  const { t } = useTranslation('admin');
  const modules = useQuery(modulesQuery());
  const plans = useQuery(plansListQuery());
  // The texts of a setting may be in a part of the catalog that no other page loads.
  const named = useNamespacesOf(modules.data);
  const both = {
    data:
      modules.data && plans.data && named
        ? { modules: modules.data.modules, plans: plans.data.plans }
        : undefined,
    error: modules.error ?? plans.error,
    isError: modules.isError || plans.isError,
    refetch: () => Promise.all([modules.refetch(), plans.refetch()]),
  };
  return (
    <PageState
      query={both}
      loading={t('presetsPage.loading')}
      failed={t('presetsPage.failed')}
      empty={(data) =>
        data.modules.every((m) => m.settings.length === 0)
          ? { title: t('presetsPage.emptyTitle'), text: t('presetsPage.emptyText') }
          : null
      }
    >
      {(data) => <Chosen canWrite={canWrite} modules={data.modules} plans={data.plans} />}
    </PageState>
  );
}

function Chosen({
  canWrite,
  modules,
  plans,
}: {
  canWrite: boolean;
  modules: Modules;
  plans: Plan[];
}) {
  const { t } = useTranslation('admin');
  const choose = useChoose();
  const search = validatePresetsSearch(useSearch({ strict: false }) as Record<string, unknown>);
  // Kept: the plans are read again under an open drawer, and another first plan would close it.
  const [first] = useState(() => (plans[0] ? `${PLAN_PREFIX}${plans[0].key}` : undefined));
  const preset = search.preset ?? first;
  const planKey = preset?.startsWith(PLAN_PREFIX) ? preset.slice(PLAN_PREFIX.length) : null;
  const plan = plans.find((p) => p.key === planKey);
  const wrong = preset !== undefined && !isPresetName(preset);
  const noPlan = !wrong && planKey !== null && !plan;
  const ready = preset !== undefined && !wrong && !noPlan;
  const values = useQuery({ ...presetQuery(preset ?? ''), enabled: ready });
  // The names of the last answer, so that the choice keeps them while another preset is read.
  const [names, setNames] = useState<string[]>([]);
  const known = values.data?.presets;
  if (known && known !== names) setNames(known);
  const named = names.filter((name) => !name.startsWith(PLAN_PREFIX));
  if (preset !== undefined && planKey === null && !named.includes(preset)) named.push(preset);
  const isNew = ready && planKey === null && known !== undefined && !known.includes(preset);
  const reach = plan
    ? t('presetsPage.onPlan', { count: plan.tenantCount, plan: plan.name || plan.key })
    : t('presetsPage.onNamed');

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {canWrite ? null : (
        <p data-slot="presets-read-only" className="m-0 text-sm text-muted-foreground">
          {t('presetsPage.readOnly')}
        </p>
      )}
      <Field id="preset-choice" label={t('presetsPage.preset')}>
        {(control) => (
          <select
            {...control}
            className="h-9 w-full max-w-sm rounded-md border bg-transparent px-3 text-sm"
            value={preset ?? ''}
            onChange={(event) => choose(event.target.value)}
          >
            {preset === undefined || wrong || noPlan ? (
              <option value={preset ?? ''}>{preset ?? t('presetsPage.choose')}</option>
            ) : null}
            <optgroup label={t('presetsPage.ofPlans')}>
              {plans.map((p) => (
                <option key={p.key} value={`${PLAN_PREFIX}${p.key}`}>
                  {p.status === 'retired'
                    ? t('presetsPage.retired', { plan: p.name || p.key })
                    : p.name || p.key}
                </option>
              ))}
            </optgroup>
            <optgroup label={t('presetsPage.named')}>
              {named
                .filter((name) => !wrong || name !== preset)
                .sort()
                .map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
            </optgroup>
          </select>
        )}
      </Field>
      {wrong || noPlan ? (
        <p role="alert" data-slot="preset-wrong" className="m-0 text-sm text-destructive">
          {t(wrong ? 'presetsPage.wrongName' : 'presetsPage.noPlan', { name: preset })}
        </p>
      ) : null}
      {isNew ? (
        <p data-slot="preset-new" className="m-0 text-sm">
          {t('presetsPage.newNote')}
        </p>
      ) : null}
      {ready ? (
        // Anew per preset: no open drawer, question or message of another one carries over.
        <PageState
          key={preset}
          query={values}
          loading={t('presetsPage.loadingValues')}
          failed={t('presetsPage.valuesFailed')}
        >
          {(data) => (
            <Values
              preset={preset}
              data={data}
              modules={modules}
              canWrite={canWrite}
              reach={reach}
            />
          )}
        </PageState>
      ) : null}
    </div>
  );
}

function Values({
  preset,
  data,
  modules,
  canWrite,
  reach,
}: {
  preset: string;
  data: PresetData;
  modules: Modules;
  canWrite: boolean;
  /** Which workspaces a change reaches, in words. */
  reach: string;
}) {
  const { t, i18n } = useTranslation('admin');
  const client = useQueryClient();
  const [opened, setOpened] = useState<Opened | null>(null);
  const [removal, setRemoval] = useState<Removal | null>(null);
  const [said, setSaid] = useState<Said | null>(null);
  const sameStaff = useSameStaff(removal?.open === true);
  // The names the customer's own page gives them.
  const moduleName = (module: string) =>
    t(`shell:moduleSettings.modules.${module}.title`, { defaultValue: module });
  // The answer names who changed a value by id only. The names are not asked for here: they are
  // known when the reader has seen the list of the staff, else nobody is named.
  const me = useQuery(meQuery()).data?.staffId;
  const staff = useQuery({ ...staffUsersQuery(), enabled: false }).data?.users;
  const when = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' });
  const rowOf = (module: string, key: string) =>
    data.rows.find((r) => r.module === module && r.key === key);
  const unused = data.rows.filter(
    (r) => !modules.some((m) => m.module === r.module && m.settings.some((s) => s.key === r.key)),
  );

  /** The count of workspaces is said before every change: it is asked again. */
  const countAgain = () =>
    void client.invalidateQueries({ queryKey: plansListQuery().queryKey, exact: true });
  const open = (module: string, setting: Declaration) => {
    setSaid(null);
    countAgain();
    setOpened((last) => ({
      id: (last?.id ?? 0) + 1,
      open: true,
      target: { preset, module, setting, row: rowOf(module, setting.key) },
    }));
  };
  const close = () => setOpened((last) => (last ? { ...last, open: false } : last));
  const ask = (module: string, key: string, name: string, read: boolean) => {
    setSaid(null);
    countAgain();
    setRemoval({ open: true, preset, module, key, name, read });
  };

  const remove = async (q: Removal) => {
    setRemoval({ ...q, problem: undefined });
    const at = { module: q.module, key: q.key };
    const isMine = sameSession();
    const refuse = (keys: string[] | null) =>
      setRemoval({ ...q, problem: keys ? t(keys) : undefined });
    try {
      await sameStaff();
      await api.staff.settingPresets.remove({ preset: q.preset, ...at });
    } catch (error) {
      const code = errorCode(error);
      if (code === 'VALIDATION' || code === 'FORBIDDEN' || code === 'CONFLICT') {
        if (code === 'FORBIDDEN') {
          void client.invalidateQueries({ queryKey: meQuery().queryKey });
        }
        return refuse(issueText(NS, error, []).problem);
      }
      // No answer that says anything: the value may be gone all the same.
      const now = await readAgain(client, q.preset).catch(() => null);
      if (!now) return refuse(issueKeys(NS, 'unchecked'));
      if (now.rows.some((r) => r.module === q.module && r.key === q.key)) {
        return refuse(issueKeys(NS, 'unknown'));
      }
    }
    if (isMine()) await storeChange(client, q.preset, at, null);
    setRemoval({ ...q, open: false });
    setSaid({ row: `${q.module}/${q.key}`, key: 'removed' });
  };

  /** The answer beside the row that was changed; the region is there before it speaks. */
  const answer = (row: string) => (
    <p role="status" aria-live="polite" data-slot="preset-said" className="m-0 text-sm">
      {said?.row === row ? t(`presetsPage.${said.key}`) : ''}
    </p>
  );
  const changedLine = (row: SettingPresetRow) => {
    if (row.updatedAt === '') return null;
    const { updatedBy } = row;
    const who = staff?.find((user) => user.staffId === updatedBy)?.name;
    const words =
      updatedBy === null
        ? 'changedOutside'
        : updatedBy === me
          ? 'changedByYou'
          : who
            ? 'changedBy'
            : 'changedAt';
    return (
      <p className="m-0 text-[13px] text-muted-foreground">
        {t(`presetsPage.${words}`, { when: when.format(new Date(row.updatedAt)), who })}
      </p>
    );
  };
  /** "Remove" stays where there is nothing to remove, so that the focus can come back to it. */
  const removeButton = (
    module: string,
    key: string,
    name: string,
    { there, read }: { there: boolean; read: boolean },
  ) => (
    <Button
      type="button"
      variant="ghost"
      aria-label={t('presetsPage.removeName', { name })}
      aria-disabled={!there || undefined}
      className={there ? undefined : 'opacity-50'}
      onClick={() => (there ? ask(module, key, name, read) : undefined)}
    >
      {t('presetsPage.remove')}
    </Button>
  );

  // A value that was removed and is no longer declared has no row left to speak beside.
  const goneSaid =
    said?.key === 'removed' &&
    !modules.some((m) => m.settings.some((s) => `${m.module}/${s.key}` === said.row));

  return (
    <div className="flex min-w-0 flex-col gap-8">
      {modules
        .filter((m) => m.settings.length > 0)
        .map(({ module, settings }) => (
          <section key={module} data-module={module} className="flex min-w-0 flex-col gap-3">
            <h2 className="m-0 text-lg font-semibold">{moduleName(module)}</h2>
            {settings.map((setting) => {
              const row = rowOf(module, setting.key);
              const name = t(setting.labelKey);
              const id = `preset-${module}-${setting.key.replaceAll('.', '-')}`;
              const field = fieldOf(setting);
              const settable = setting.scopes.includes('preset');
              const fits = !row || fitsField(field, row.value);
              return (
                <article
                  key={setting.key}
                  data-setting={`${module}/${setting.key}`}
                  aria-labelledby={`${id}-name`}
                  className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4"
                >
                  <div className="flex flex-col gap-1">
                    <h3 id={`${id}-name`} className="m-0 text-base font-bold">
                      {name}
                    </h3>
                    {setting.helpKey === null ? null : (
                      <p className="m-0 text-sm text-muted-foreground">{t(setting.helpKey)}</p>
                    )}
                  </div>
                  <ShownValue
                    id={`${id}-default`}
                    of={name}
                    label={t('presetsPage.builtIn')}
                    field={field}
                    value={setting.default}
                  />
                  {!settable ? (
                    <p data-slot="preset-tenant-only" className="m-0 text-sm">
                      {t('presetsPage.byWorkspace')}
                    </p>
                  ) : row ? (
                    <div data-slot="preset-value" className="flex min-w-0 flex-col gap-1">
                      {fits ? (
                        <ShownValue
                          id={`${id}-value`}
                          of={name}
                          label={t('presetsPage.inPreset')}
                          field={field}
                          value={row.value}
                        />
                      ) : (
                        <>
                          <p data-slot="preset-unfit" className="m-0 text-sm">
                            {t('presetsPage.unfit')}
                          </p>
                          <code dir="ltr" className="text-sm break-all">
                            {JSON.stringify(row.value)}
                          </code>
                        </>
                      )}
                      {changedLine(row)}
                    </div>
                  ) : (
                    <p data-slot="preset-unset" className="m-0 text-sm">
                      {t('presetsPage.unset')}
                    </p>
                  )}
                  {!settable && row ? (
                    <p className="m-0 text-sm">{t('presetsPage.storedUnread')}</p>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-2">
                    {settable ? (
                      <Button
                        type="button"
                        variant="outline"
                        aria-label={t(canWrite ? 'presetsPage.setName' : 'presetsPage.viewName', {
                          name,
                        })}
                        onClick={() => open(module, setting)}
                      >
                        {t(canWrite ? 'presetsPage.set' : 'presetsPage.view')}
                      </Button>
                    ) : null}
                    {canWrite && (settable || row)
                      ? removeButton(module, setting.key, name, {
                          there: row !== undefined,
                          read: settable && fits,
                        })
                      : null}
                    {answer(`${module}/${setting.key}`)}
                  </div>
                </article>
              );
            })}
          </section>
        ))}
      {unused.length > 0 || goneSaid ? (
        <section data-slot="preset-unused" className="flex min-w-0 flex-col gap-3">
          <h2 className="m-0 text-lg font-semibold">{t('presetsPage.unused')}</h2>
          <p className="m-0 text-sm text-muted-foreground">{t('presetsPage.unusedText')}</p>
          {answer(goneSaid && said ? said.row : '')}
          {unused.map((row) => {
            const name = `${row.module}: ${row.key}`;
            return (
              <article
                key={`${row.module}/${row.key}`}
                data-setting={`${row.module}/${row.key}`}
                className="flex min-w-0 flex-col gap-2 rounded-xl border bg-card p-4"
              >
                <h3 className="m-0 text-base font-bold break-words">{name}</h3>
                <code dir="ltr" className="text-sm break-all">
                  {JSON.stringify(row.value)}
                </code>
                {changedLine(row)}
                {canWrite ? (
                  <div>{removeButton(row.module, row.key, name, { there: true, read: false })}</div>
                ) : null}
              </article>
            );
          })}
        </section>
      ) : null}
      {opened ? (
        <ValueForm
          key={opened.id}
          open={opened.open}
          target={opened.target}
          canWrite={canWrite}
          reach={reach}
          onClose={close}
          onSaved={() => {
            close();
            setSaid({
              row: `${opened.target.module}/${opened.target.setting.key}`,
              key: 'saved',
            });
          }}
        />
      ) : null}
      <ConfirmDialog
        open={removal?.open === true}
        title={t('presetsPage.removeTitle', { name: removal?.name ?? '' })}
        text={
          removal?.read === false ? (
            t('presetsPage.removeUnread')
          ) : (
            <>
              <span className="block">{t('presetsPage.removeText')}</span>
              <span data-slot="preset-reach" className="block">
                {reach}
              </span>
            </>
          )
        }
        confirm={t('presetsPage.remove')}
        destructive
        problem={removal?.problem}
        onConfirm={() => (removal ? remove(removal) : undefined)}
        onClose={() => setRemoval((q) => (q ? { ...q, open: false } : q))}
      />
    </div>
  );
}
