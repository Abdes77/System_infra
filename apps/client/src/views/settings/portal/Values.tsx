// The portal's values (autobuild/SPEC.md QU23.25): its address, whether it is on, its title and how
// long a session lasts, in one form with one save. The form's state is `values-form.ts`. A save that
// meets a newer version reads the stored values again, keeps what was typed and shows the stored
// value under every field that differs; the next save sends the new version.
import { useTranslation } from '@erp/i18n';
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
  Switch,
} from '@erp/ui';
import { useMutation } from '@tanstack/react-query';
import { type FormEvent, useEffect, useId, useReducer, useState } from 'react';
import { queryClient } from '../../../api';
import { type OwnWork, ownWork } from '../../../own-api';
import { CopyButton } from '../email/common';
import { conflictReason } from '../parts/problem';
import { useReturnFocus } from '../parts/return-focus';
import { PORTAL_KEY, type PortalRead } from './queries';
import { refusalOf } from './texts';
import {
  changedFields,
  DAYS_MAX,
  type Field,
  formReducer,
  HOURS_MAX,
  invalidFields,
  type PortalSettings,
  sameSettings,
  settingsOf,
  signsOut,
  startForm,
  TITLE_MAX,
  type Values as Typed,
  valuesOf,
} from './values-form';

type Sent = { values: Typed; settings: PortalSettings; base: PortalRead };
type Saved = { kind: 'saved' | 'conflict'; read: PortalRead } | { kind: 'unread' };

/**
 * One save. At a conflict the stored values are read; when they are what was sent, it is stored (an
 * earlier save had no answer). All of it is `work` of the member who pressed.
 */
async function save(work: OwnWork, { settings, base }: Sent): Promise<Saved> {
  try {
    const { version } = await work.api.portalSettings.set({ ...settings, version: base.version });
    return { kind: 'saved', read: { ...base, settings, version } };
  } catch (error) {
    if (conflictReason(error) !== 'version') throw error;
    const read = await work.api.portalSettings.get().catch(() => null);
    if (!read) return { kind: 'unread' };
    return { kind: sameSettings(read.settings, settings) ? 'saved' : 'conflict', read };
  }
}

const HINT = 'text-[13px] text-muted-foreground';
const CONTROL = 'max-md:h-11';

export function Values({ read, tenantName }: { read: PortalRead; tenantName: string }) {
  const { t } = useTranslation('portalSettings');
  const ids = useId();
  const idOf = (field: Field) => `${ids}-${field}`;
  // The shell draws the page anew for another user: this is the member's who sees it now.
  const [work] = useState(ownWork);
  const [form, dispatch] = useReducer(formReducer, read, startForm);
  /** The fields that were wrong when "Save" was pressed, until they are changed. */
  const [wrong, setWrong] = useState<Field[]>([]);
  const [said, setSaid] = useState<'saved' | 'nothing' | null>(null);
  const [asking, setAsking] = useState(false);
  const returnFocus = useReturnFocus();
  const { base, values } = form;
  const stored = valuesOf(base);

  // A newer read (the loader, a reconnect) never replaces what is typed.
  useEffect(() => dispatch({ type: 'read', read }), [read]);

  const saving = useMutation(
    {
      mutationFn: (sent: Sent) => save(work, sent),
      onSuccess: async (result, sent) => {
        if (result.kind === 'unread') return;
        // A read under way would write the old values back.
        await work.cache.cancelQueries({ queryKey: PORTAL_KEY });
        if (!work.cache.mine()) return;
        if (result.kind === 'saved') {
          dispatch({ type: 'saved', sent: sent.values, read: result.read });
          setSaid('saved');
        } else dispatch({ type: 'read', read: result.read });
        work.cache.setQueryData<PortalRead>(PORTAL_KEY, result.read);
      },
    },
    queryClient,
  );
  const refusal = refusalOf('save', saving.error);

  const change = (next: Partial<Typed>) => {
    setSaid(null);
    setWrong((list) => list.filter((field) => !(field in next)));
    // What was refused is said until the next change; the form is another one then.
    if (!saving.isPending) saving.reset();
    dispatch({ type: 'change', values: next });
  };

  const send = () => saving.mutate({ values, settings: settingsOf(values, base), base });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (saving.isPending) return;
    setSaid(null);
    saving.reset();
    const invalid = invalidFields(values);
    setWrong(invalid);
    const [first] = invalid;
    if (first) document.getElementById(idOf(first))?.focus();
    else if (changedFields(values, stored).length === 0) setSaid('nothing');
    else if (stored.enabled && !values.enabled) setAsking(true);
    else send();
  }

  const signed = signsOut(values, base);
  const differing = form.conflicted ? changedFields(values, stored) : [];
  const storedText = (field: Field): string => {
    if (field === 'enabled') return t(stored.enabled ? 'values.on' : 'values.off');
    if (field === 'remember') {
      return stored.remember
        ? t('values.rememberFor', { count: Number(stored.days) })
        : t('values.off');
    }
    return stored[field] === '' ? t('values.noTitle') : stored[field];
  };
  const errorKeyOf = (field: Field): string | undefined =>
    wrong.includes(field) ? `values.errors.${field}` : refusal.fields[field];

  /** What stands under the control of a field, and the attributes that name it. */
  function under(field: Field, hint: string | null) {
    const id = idOf(field);
    const errorKey = errorKeyOf(field);
    const ends = signed[field];
    const lines = [
      hint === null ? null : (
        <p key="hint" id={`${id}-hint`} className={HINT}>
          {hint}
        </p>
      ),
      errorKey === undefined ? null : (
        <p key="error" id={`${id}-error`} role="alert" className="text-[13px] text-destructive">
          {t(errorKey)}
        </p>
      ),
      ends === undefined ? null : (
        <p key="ends" id={`${id}-ends`} data-signs-out={field} className="text-[13px] font-medium">
          {t(`values.signsOut.${ends.key}`, { count: ends.count })}
        </p>
      ),
      differing.includes(field) ? (
        <p key="stored" id={`${id}-stored`} data-stored={field} className={HINT}>
          {t('values.stored', { value: storedText(field) })}
        </p>
      ) : null,
    ].filter((line) => line !== null);
    return {
      lines,
      props: {
        id,
        'aria-invalid': errorKey === undefined ? undefined : true,
        'aria-describedby': lines.map((line) => line.props.id).join(' ') || undefined,
      } as const,
    };
  }

  function switched(field: 'enabled' | 'remember', label: string, hint: string) {
    const { lines, props } = under(field, hint);
    return (
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor={props.id}>{label}</Label>
          {lines}
        </div>
        <Switch
          {...props}
          checked={values[field]}
          onCheckedChange={(on) => change({ [field]: on })}
        />
      </div>
    );
  }

  function typed(field: 'title' | 'hours' | 'days', label: string, hint: string) {
    const { lines, props } = under(field, hint);
    return (
      <div className="flex min-w-0 flex-col gap-1.5">
        <Label htmlFor={props.id}>{label}</Label>
        <Input
          {...props}
          name={field}
          autoComplete="off"
          value={values[field]}
          onChange={(event) => change({ [field]: event.target.value })}
          {...(field === 'title'
            ? { placeholder: tenantName, className: CONTROL }
            : { inputMode: 'numeric', className: `w-24 ${CONTROL}` })}
        />
        {lines}
      </div>
    );
  }

  const problems = [
    ...(form.conflicted ? ['values.changed'] : []),
    ...(saving.data?.kind === 'unread' ? ['values.errors.unread'] : []),
    ...refusal.general,
  ];
  const { portalUrl } = base;

  return (
    <form
      noValidate
      onSubmit={submit}
      data-slot="portal-values"
      className="flex flex-col gap-6 rounded-xl border bg-card p-4 text-card-foreground md:p-6"
    >
      <div className="flex flex-col gap-1.5">
        {portalUrl === '' ? (
          <>
            <span className="text-sm font-medium">{t('values.address')}</span>
            <p data-slot="no-address" className="text-sm">
              {t('values.noAddress')}
            </p>
          </>
        ) : (
          <>
            <Label htmlFor={`${ids}-address`}>{t('values.address')}</Label>
            <Input
              id={`${ids}-address`}
              readOnly
              dir="ltr"
              value={portalUrl}
              className={CONTROL}
              onFocus={(event) => event.target.select()}
            />
            <div className="flex flex-wrap items-center gap-3">
              <CopyButton text={portalUrl} label={t('values.copyAddress')} />
              {base.settings.enabled ? (
                <Button asChild size="sm" variant="outline">
                  <a
                    href={portalUrl}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={t('values.openAddress')}
                  >
                    {t('values.open')}
                  </a>
                </Button>
              ) : (
                <span className={HINT}>{t('values.closed')}</span>
              )}
            </div>
          </>
        )}
      </div>

      {switched('enabled', t('values.enabled'), t('values.enabledHint'))}
      {typed(
        'title',
        t('values.title'),
        t('values.titleHint', { name: tenantName, max: TITLE_MAX }),
      )}
      {typed('hours', t('values.hours'), t('values.hoursHint', { max: HOURS_MAX }))}
      {switched('remember', t('values.remember'), t('values.rememberHint'))}
      {values.remember
        ? typed('days', t('values.days'), t('values.daysHint', { max: DAYS_MAX }))
        : null}

      {problems.length > 0 ? (
        // After another conflict it is another alert, so that it is said again.
        <Alert key={base.version} variant="destructive">
          <AlertDescription>
            {problems.map((key) => (
              <span key={key} className="block">
                {t(key)}
              </span>
            ))}
          </AlertDescription>
        </Alert>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        {/* Not `disabled`, so the focus stays on it; `submit` drops a second press. */}
        <Button
          type="submit"
          aria-disabled={saving.isPending || undefined}
          aria-busy={saving.isPending}
          className={`aria-disabled:opacity-50 ${CONTROL}`}
        >
          {t('common:save')}
        </Button>
        <p role="status" className="text-sm">
          {said === null ? '' : t(`values.${said}`)}
        </p>
      </div>

      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent closeLabel={t('common:close')} className="bg-card" {...returnFocus}>
          <DialogHeader className="px-6 sm:ps-0">
            <DialogTitle className="leading-snug">{t('values.offTitle')}</DialogTitle>
            <DialogDescription>{t('values.offText')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAsking(false)}>
              {t('common:cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                setAsking(false);
                send();
              }}
            >
              {t('values.offConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
  );
}
