// The switches of the automations: the card for all of them, the menu of one, and the drawer for
// one automation or one tenant. "Use the version of the code" is asked before it is turned on.
// Without `automations.manage` the switches are words, not controls.
import type { AutomationSummary, AutomationSwitch } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  Switch,
} from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { errorCode, tenantsQuery } from '../../api';
import {
  ChoiceRow,
  ConfirmDialog,
  conflictReason,
  Field,
  FormDrawer,
  issueText,
  useMay,
} from '../../views/page-parts';
import { useAutomationNames } from './names';
import { type SwitchInput, tenantSwitchesQuery, useSwitchChange, when } from './queries';

const FIELDS = ['freeze', 'base'] as const;
type SwitchField = (typeof FIELDS)[number];
type Values = Record<SwitchField, boolean>;

type Notes = Partial<Record<SwitchField, string>>;

/** Which wider switches hold a switch on anyway: that of all, of the automation, of the tenant. */
function useWiderNotes() {
  const { t } = useTranslation('admin');
  return (
    all: Values,
    automation?: Values | undefined,
    tenant?: Values | undefined,
  ): Record<SwitchField, string> => {
    const note = (field: SwitchField) =>
      [
        all[field] ? t('automations.wider.all') : '',
        automation?.[field] ? t('automations.wider.automation') : '',
        tenant?.[field] ? t('automations.wider.tenant') : '',
      ]
        .filter(Boolean)
        .join(' ');
    return { freeze: note('freeze'), base: note('base') };
  };
}

/** Both switches as words; `notes` says what holds anyway through a wider switch. */
function SwitchWords({ values, notes }: { values: Values; notes?: Notes }) {
  const { t } = useTranslation('admin');
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm">
      {FIELDS.map((field) => (
        <li key={field} data-switch={field}>
          {t(`automations.switch.${field}.${values[field] ? 'isOn' : 'isOff'}`)}
          {notes?.[field] ? ` ${notes[field]}` : ''}
        </li>
      ))}
    </ul>
  );
}

/** The two switches as controls; `notes` says what holds anyway through a wider switch. */
function SwitchRows({
  values,
  notes,
  onChange,
}: {
  values: Values;
  notes?: Notes;
  onChange: (field: SwitchField, on: boolean) => void;
}) {
  const { t } = useTranslation('admin');
  // The card and the drawer draw these rows at once: each has ids of its own.
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      {FIELDS.map((field) => (
        <ChoiceRow
          key={field}
          control={
            <Switch
              data-switch={field}
              checked={values[field]}
              onCheckedChange={(on) => onChange(field, on)}
              aria-labelledby={`${id}-${field}-name`}
              aria-describedby={`${id}-${field}-help`}
            />
          }
        >
          <span id={`${id}-${field}-name`} className="block font-semibold">
            {t(`automations.switch.${field}.name`)}
          </span>
          <span id={`${id}-${field}-help`} className="block text-muted-foreground">
            {t(`automations.switch.${field}.help`)}
            {notes?.[field] ? ` ${notes[field]}` : ''}
          </span>
        </ChoiceRow>
      ))}
    </div>
  );
}

/** The question before the version of the code is used. */
function AskBase({
  open,
  target,
  busy,
  onConfirm,
  onClose,
}: {
  open: boolean;
  target: string;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation('admin');
  return (
    <ConfirmDialog
      open={open}
      title={t('automations.confirmBase.title')}
      text={t('automations.confirmBase.text', { target })}
      confirm={t('automations.confirmBase.confirm')}
      busy={busy ?? false}
      onConfirm={onConfirm}
      onClose={onClose}
    />
  );
}

/** The words after a change: what now holds for `target`. */
function useSaid() {
  const { t } = useTranslation('admin');
  return (target: string, values: Values) =>
    t('automations.saved', {
      target,
      freeze: t(`automations.switch.freeze.${values.freeze ? 'isOn' : 'isOff'}`),
      base: t(`automations.switch.base.${values.base ? 'isOn' : 'isOff'}`),
    });
}

/** The card "All automations". A switch is sent as soon as it is turned. */
export function AllSwitches({
  all,
  mayManage,
  onSaid,
  onTenant,
}: {
  all: AutomationSwitch;
  mayManage: boolean;
  onSaid: (said: string) => void;
  onTenant: () => void;
}) {
  const { t, i18n } = useTranslation('admin');
  const said = useSaid();
  const change = useSwitchChange();
  const [asking, setAsking] = useState(false);
  const target = t('automations.allTarget');
  const send = (field: SwitchField, on: boolean) => {
    if (change.isPending) return;
    onSaid('');
    change.mutate(
      { scope: 'all', [field]: on, rev: all.rev },
      {
        onSuccess: (now) => onSaid(said(target, now)),
        // Only the question this change was asked in: another may have been opened since.
        onSettled: () => (field === 'base' && on ? setAsking(false) : undefined),
      },
    );
  };
  // Here nothing typed is kept: after `stale` the switches show what somebody else has set.
  const problem = change.isError
    ? conflictReason(change.error) === 'stale'
      ? 'automations.staleAll'
      : issueText('automations', change.error).problem
    : null;
  return (
    <section
      aria-labelledby="automations-all"
      data-slot="all-switches"
      className="flex flex-col gap-2 rounded-xl border bg-card p-4"
    >
      <h2 id="automations-all" className="m-0 text-base font-bold">
        {t('automations.all')}
      </h2>
      {mayManage ? (
        <SwitchRows
          values={all}
          onChange={(field, on) => {
            if (field === 'base' && on) setAsking(true);
            else send(field, on);
          }}
        />
      ) : (
        <SwitchWords values={all} />
      )}
      {all.at ? (
        <p className="m-0 text-[13px] text-muted-foreground">
          {t('automations.lastSwitched', {
            who: all.setByName ?? t('automations.someone'),
            at: when(all.at, i18n.language),
          })}
        </p>
      ) : null}
      {problem ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {t(problem)}
        </p>
      ) : null}
      {mayManage ? (
        <Button type="button" variant="outline" className="w-fit" onClick={onTenant}>
          {t('automations.forTenant')}
        </Button>
      ) : null}
      <AskBase
        open={asking}
        target={target}
        busy={change.isPending}
        onConfirm={() => send('base', true)}
        onClose={() => setAsking(false)}
      />
    </section>
  );
}

/** What a drawer is about: one automation, or one tenant (of one automation, or of all: key ''). */
export type DrawerTarget = { kind: 'automation' | 'tenant'; key: string };

/** The menu "Switches" of one automation. */
export function SwitchMenu({
  name,
  automationKey,
  onOpen,
}: {
  name: string;
  automationKey: string;
  onOpen: (target: DrawerTarget) => void;
}) {
  const { t } = useTranslation('admin');
  const chosen = useRef<DrawerTarget | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const item = (kind: DrawerTarget['kind'], label: string) => (
    <DropdownMenuItem
      className="max-md:min-h-11"
      onSelect={() => {
        chosen.current = { kind, key: automationKey };
      }}
    >
      {label}
    </DropdownMenuItem>
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          ref={trigger}
          type="button"
          variant="outline"
          className="w-fit"
          aria-label={t('automations.switchesOf', { name })}
        >
          {t('automations.switches')}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        // The drawer opens once the menu has closed, with the focus on the menu's button, so
        // that the drawer gives it back there.
        onCloseAutoFocus={(event) => {
          const target = chosen.current;
          if (!target) return;
          chosen.current = null;
          event.preventDefault();
          trigger.current?.focus();
          onOpen(target);
        }}
      >
        {item('automation', t('automations.forAutomation'))}
        {item('tenant', t('automations.forTenant'))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Finds a tenant: by name for who may see tenants, else by its id. */
function TenantPicker({
  chosen,
  onChoose,
  missing,
}: {
  chosen: string;
  onChoose: (tenantId: string) => void;
  missing?: boolean;
}) {
  const { t } = useTranslation('admin');
  const mayList = useMay('tenants.read');
  const [typed, setTyped] = useState('');
  const held = useQuery({ ...tenantSwitchesQuery(chosen), enabled: chosen !== '' });
  const search = typed.trim();
  const found = useQuery({
    ...tenantsQuery({ search, status: 'active' }),
    enabled: mayList && search !== '',
  });
  // The control that was used goes away; the focus moves to what took its place.
  const moved = useRef(false);
  const another = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const picked = held.data !== undefined;
  useEffect(() => {
    if (!moved.current) return;
    if (picked) another.current?.focus();
    else if (chosen === '') box.current?.querySelector('input')?.focus();
    else return;
    moved.current = false;
  });
  const choose = (id: string) => {
    moved.current = true;
    if (id === chosen && id !== '') void held.refetch();
    else onChoose(id);
  };
  if (held.data) {
    return (
      <div data-slot="chosen-tenant" className="flex flex-wrap items-center gap-3">
        <p className="m-0 min-w-0 break-words text-sm">
          {t('automations.tenant.chosen', { name: held.data.tenant.name })}
        </p>
        <Button ref={another} type="button" variant="outline" onClick={() => choose('')}>
          {t('automations.tenant.another')}
        </Button>
      </div>
    );
  }
  const refused = held.isError
    ? errorCode(held.error) === 'NOT_FOUND'
      ? t('automations.tenant.notFound')
      : errorCode(held.error) === 'VALIDATION'
        ? t('automations.tenant.invalidId')
        : t('automations.tenant.failed')
    : missing
      ? t('automations.tenant.missing')
      : undefined;
  return (
    <div ref={box} className="flex min-w-0 flex-col gap-2">
      <Field
        id="switch-tenant"
        label={mayList ? t('automations.tenant.search') : t('automations.tenant.id')}
        required
        error={refused}
      >
        {(control) => (
          <Input
            {...control}
            autoComplete="off"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            // Enter looks up; it does not save the form around the field.
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              if (!mayList && search !== '') choose(search);
            }}
          />
        )}
      </Field>
      {mayList ? null : (
        <Button
          type="button"
          variant="outline"
          className="w-fit"
          onClick={() => (search === '' ? undefined : choose(search))}
        >
          {t('automations.tenant.show')}
        </Button>
      )}
      {chosen !== '' && held.isPending ? (
        <span role="status" className="text-sm text-muted-foreground">
          {t('automations.tenant.loading')}
        </span>
      ) : null}
      {mayList && search !== '' ? (
        found.data ? (
          found.data.tenants.length === 0 ? (
            <p role="status" className="m-0 text-sm">
              {t('automations.tenant.none')}
            </p>
          ) : (
            <>
              <ul
                aria-label={t('automations.tenant.results')}
                className="m-0 flex list-none flex-col gap-1 p-0"
              >
                {found.data.tenants.map((tenant) => (
                  <li key={tenant.id}>
                    <Button
                      type="button"
                      variant="outline"
                      className="h-auto min-h-9 w-full justify-start text-start whitespace-normal"
                      onClick={() => choose(tenant.id)}
                    >
                      {t('automations.tenant.result', {
                        name: tenant.name,
                        subdomain: tenant.subdomain,
                      })}
                    </Button>
                  </li>
                ))}
              </ul>
              {found.data.nextCursor === null ? null : (
                <p className="m-0 text-sm text-muted-foreground">{t('automations.tenant.more')}</p>
              )}
            </>
          )
        ) : found.isError ? (
          <p role="alert" className="m-0 text-sm text-destructive">
            {t('automations.tenant.searchFailed')}
          </p>
        ) : (
          <span role="status" className="text-sm text-muted-foreground">
            {t('automations.tenant.loading')}
          </span>
        )
      ) : null}
    </div>
  );
}

/** The switches of a tenant and what holds anyway, for who may only read. */
export function TenantCard({ all, items }: { all: AutomationSwitch; items: AutomationSummary[] }) {
  const { t } = useTranslation('admin');
  const names = useAutomationNames();
  const wider = useWiderNotes();
  const [tenantId, setTenantId] = useState('');
  const held = useQuery({ ...tenantSwitchesQuery(tenantId), enabled: tenantId !== '' });
  const stored = (key: string) => held.data?.items.find((item) => item.key === key);
  return (
    <section
      aria-labelledby="automations-tenant"
      data-slot="tenant-switches"
      className="flex flex-col gap-3 rounded-xl border bg-card p-4"
    >
      <h2 id="automations-tenant" className="m-0 text-base font-bold">
        {t('automations.tenant.title')}
      </h2>
      <TenantPicker chosen={tenantId} onChoose={setTenantId} />
      {held.data
        ? ['', ...items.map((item) => item.key)].map((key) => (
            <div key={key} data-tenant-switch={key}>
              <h3 className="m-0 text-sm font-semibold">
                {key === '' ? t('automations.all') : names.name(key)}
              </h3>
              <SwitchWords
                values={stored(key) ?? { freeze: false, base: false }}
                notes={wider(
                  all,
                  items.find((item) => item.key === key)?.switch,
                  key === '' ? undefined : stored(''),
                )}
              />
            </div>
          ))
        : null}
    </section>
  );
}

/** The drawer of the switches of one automation or one tenant. */
export function SwitchDrawer({
  open,
  target,
  all,
  items,
  onClose,
  onSaid,
}: {
  open: boolean;
  target: DrawerTarget;
  all: AutomationSwitch;
  items: AutomationSummary[];
  onClose: () => void;
  onSaid: (said: string) => void;
}) {
  const { t } = useTranslation('admin');
  const names = useAutomationNames();
  const said = useSaid();
  const wider = useWiderNotes();
  const change = useSwitchChange();
  const forTenant = target.kind === 'tenant';
  const [tenantId, setTenantId] = useState('');
  const [key, setKey] = useState(target.key);
  const [typed, setTyped] = useState<Partial<Values>>({});
  const [missing, setMissing] = useState(false);
  const [asking, setAsking] = useState(false);
  const held = useQuery({ ...tenantSwitchesQuery(tenantId), enabled: tenantId !== '' });

  const own = items.find((item) => item.key === key);
  const row = forTenant ? held.data?.items.find((item) => item.key === key) : own?.switch;
  const stored = row ?? { freeze: false, base: false, rev: 0 };
  // What was typed stays; a switch that was not touched shows what is stored now.
  const values: Values = {
    freeze: typed.freeze ?? stored.freeze,
    base: typed.base ?? stored.base,
  };
  const changed = FIELDS.some((field) => values[field] !== stored[field]);
  const ready = !forTenant || held.data !== undefined;
  const automation = key === '' ? t('automations.allTarget') : names.name(key);
  const what = forTenant
    ? t('automations.tenantTarget', { automation, tenant: held.data?.tenant.name ?? '' })
    : automation;

  const everyOfTenant = held.data?.items.find((item) => item.key === '');
  const notes = forTenant
    ? wider(all, own?.switch, key === '' ? undefined : everyOfTenant)
    : wider(all);

  const send = () => {
    const input: SwitchInput = {
      scope: target.kind,
      ...(forTenant ? { tenantId } : {}),
      ...(key === '' ? {} : { key }),
      ...values,
      rev: stored.rev,
    };
    change.mutate(input, {
      onSuccess: (now) => {
        onSaid(said(what, now));
        onClose();
      },
    });
  };
  const submit = () => {
    if (!ready) return setMissing(true);
    if (!changed) {
      onSaid(t('automations.unchanged'));
      return onClose();
    }
    if (values.base && !stored.base) setAsking(true);
    else send();
  };
  const problem = change.isError ? issueText('automations', change.error).problem : null;

  return (
    <FormDrawer
      open={open}
      title={
        forTenant
          ? t('automations.drawer.tenant')
          : t('automations.drawer.automation', { name: automation })
      }
      dirty={ready && changed}
      busy={change.isPending}
      problem={problem ? t(problem) : undefined}
      onSubmit={submit}
      onClose={onClose}
    >
      {forTenant ? (
        <>
          <TenantPicker
            chosen={tenantId}
            missing={missing}
            onChoose={(id) => {
              setTenantId(id);
              setTyped({});
              setMissing(false);
              change.reset();
            }}
          />
          <Field id="switch-automation" label={t('automations.tenant.automation')}>
            {(control) => (
              <select
                {...control}
                className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                value={key}
                onChange={(event) => {
                  setKey(event.target.value);
                  setTyped({});
                  change.reset();
                }}
              >
                <option value="">{t('automations.all')}</option>
                {items.map((item) => (
                  <option key={item.key} value={item.key}>
                    {names.name(item.key)}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </>
      ) : null}
      {ready ? (
        <SwitchRows
          values={values}
          notes={notes}
          onChange={(field, on) => setTyped((now) => ({ ...now, [field]: on }))}
        />
      ) : null}
      <AskBase
        open={asking}
        target={what}
        onConfirm={() => {
          setAsking(false);
          send();
        }}
        onClose={() => setAsking(false)}
      />
    </FormDrawer>
  );
}
