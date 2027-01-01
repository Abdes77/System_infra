// The drawer that invites a customer to the portal and changes one (autobuild/SPEC.md QU23.27).
// The form's state is `person-form.ts`. A save that meets a newer version reads the person again,
// keeps what was typed, shows the stored value under every field that differs and sends the new
// version with the next save.
import { RecordPicker } from '@erp/blocks';
import { isPortalRole, type ResolvedRecordType } from '@erp/config';
import { text, useTranslation } from '@erp/i18n';
import { Checkbox, Input, Label } from '@erp/ui';
import { SELECT_CLASS } from '@erp/ui/page-parts';
import { conflictReason } from '@erp/ui/problem';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { configQuery, errorCode, queryClient } from '../../../api';
import { type OwnWork, ownWork } from '../../../own-api';
import { canOpenBuilder } from '../../can-open-builder';
import { FormDrawer } from '../parts/FormDrawer';
import { PageStateView } from '../parts/PageFrame';
import { besideRow } from './PersonActions';
import {
  changeOf,
  differing,
  inviteInput,
  type PersonField,
  type PersonValues,
  rebase,
  recordMissing,
  storedAlready,
  valuesOf,
} from './person-form';
import { PEOPLE_KEY, type PortalUserRow } from './queries';
import { refusalOf } from './texts';

const HINT = 'text-[13px] text-muted-foreground';
const WRONG = 'text-[13px] text-destructive';

/** The person as stored now, or null when removed. Searched by the address first. */
async function readPerson(work: OwnWork, { id, email }: PortalUserRow) {
  const near = await work.api.portalUsers.list({ limit: 100, search: email });
  const found = near.users.find((user) => user.id === id);
  if (found) return found;
  // The address was changed meanwhile: the whole list is gone through.
  let cursor: string | null = null;
  do {
    const page: Awaited<ReturnType<typeof work.api.portalUsers.list>> =
      await work.api.portalUsers.list({ limit: 100, ...(cursor ? { cursor } : {}) });
    const there = page.users.find((user) => user.id === id);
    if (there) return there;
    cursor = page.nextCursor;
  } while (cursor);
  return null;
}

type Gone = (id: string) => boolean;
type Config = Awaited<ReturnType<OwnWork['api']['config']['resolved']>>;
const CONFIG_KEY = configQuery().queryKey;

const portalRoles = (config: Config | undefined) => config?.config.roles.filter(isPortalRole) ?? [];
/** Which roles are none of the portal's any more; none while the roles are not read. */
const goneIn =
  (config: Config | undefined): Gone =>
  (id) =>
    config !== undefined && !portalRoles(config).some((role) => role.id === id);

/**
 * `gone`, sure for the roles of `row`: one that was made since this page read the roles looks gone too,
 * and a save would take it away. The roles are read again then; rejects when they cannot be.
 */
async function sureGone(work: OwnWork, row: PortalUserRow, gone: Gone): Promise<Gone> {
  if (!row.roleIds.some(gone)) return gone;
  await work.cache.invalidateQueries({ queryKey: CONFIG_KEY }, { throwOnError: true });
  return goneIn(work.cache.getQueryData(CONFIG_KEY));
}

type Sent = { values: PersonValues; stored: PortalUserRow | null; gone: Gone };
type Saved =
  | { kind: 'saved'; row: PortalUserRow }
  | { kind: 'conflict'; row: PortalUserRow | null | 'unread' };

async function save(work: OwnWork, { values, stored, gone: seen }: Sent): Promise<Saved> {
  if (!stored) {
    return { kind: 'saved', row: await work.api.portalUsers.invite(inviteInput(values)) };
  }
  const gone = await sureGone(work, stored, seen);
  try {
    const row = await work.api.portalUsers.update({
      id: stored.id,
      version: stored.version,
      ...changeOf(values, valuesOf(stored), gone),
    });
    return { kind: 'saved', row };
  } catch (error) {
    // `NOT_FOUND` is said of a person who was removed, and of a company without the portal: read again,
    // the list tells the two apart.
    const missing = errorCode(error) === 'NOT_FOUND';
    if (!missing && conflictReason(error) !== 'version') throw error;
    const row = await readPerson(work, stored).catch(() => 'unread' as const);
    if (missing && row !== null) throw error;
    if (row === null || row === 'unread') return { kind: 'conflict', row };
    const goneNow = await sureGone(work, row, gone).catch(() => null);
    if (!goneNow) return { kind: 'conflict', row: 'unread' };
    // An earlier save whose answer was lost has stored it: nobody else was at work.
    const own = storedAlready(values, valuesOf(stored), valuesOf(row), goneNow);
    return { kind: own ? 'saved' : 'conflict', row };
  }
}

export function PersonDrawer({
  user,
  me,
  onClose,
  onSaved,
  onGone,
}: {
  /** The person to change, as the row had them at the opening; null invites a new one. */
  user: PortalUserRow | null;
  me: { features: readonly string[]; grants: Readonly<Record<string, boolean>> };
  onClose: () => void;
  /** Called with what is to be said after a save. */
  onSaved: (message: string) => void;
  /** Called before the closing when somebody else removed the person, with what is to be said. */
  onGone: (message: string) => void;
}) {
  const { t, i18n } = useTranslation('portalSettings');
  const ids = useId();
  const [work] = useState(ownWork);
  // The stored person the form compares against, as read at the opening or after a conflict.
  const [stored, setStored] = useState(user);
  const [values, setValues] = useState(() => valuesOf(user));
  const [conflict, setConflict] = useState<'reloaded' | 'unread' | 'gone' | null>(null);
  const [noRecord, setNoRecord] = useState(false);
  const config = useQuery(configQuery(), queryClient);

  const saving = useMutation(
    {
      mutationFn: (sent: Sent) => save(work, sent),
      onSuccess: async (result, sent) => {
        if (!work.cache.mine()) return;
        if (result.kind === 'saved') {
          await work.cache.invalidateQueries({ queryKey: PEOPLE_KEY });
          if (!work.cache.mine()) return;
          onSaved(
            sent.stored
              ? t('people.form.saved', { name: result.row.name })
              : t('people.form.invited', { email: result.row.email }),
          );
          onClose();
          return;
        }
        const { row } = result;
        if (row === 'unread') return setConflict('unread');
        if (row === null) {
          // The row goes first, so that the closing knows that what opened the drawer is gone.
          await work.cache.invalidateQueries({ queryKey: PEOPLE_KEY });
          if (work.cache.mine()) setConflict('gone');
          return;
        }
        const was = valuesOf(sent.stored);
        setStored(row);
        setValues((typed) => rebase(typed, was, valuesOf(row)));
        setConflict('reloaded');
        void work.cache.invalidateQueries({ queryKey: PEOPLE_KEY });
      },
      onError: (error, sent) => {
        // It may have been saved all the same: the list behind the drawer shows whether it was.
        const { general } = refusalOf(sent.stored ? 'change' : 'invite', error);
        if (general.includes('people.form.errors.general') && work.cache.mine())
          void work.cache.invalidateQueries({ queryKey: PEOPLE_KEY });
      },
    },
    queryClient,
  );

  const lang = i18n.language;
  const refusal = refusalOf(stored ? 'change' : 'invite', saving.error);
  const roles = portalRoles(config.data);
  const types: ResolvedRecordType[] = (config.data?.config.recordTypes ?? []).filter(
    (type) => type.access.read.allow,
  );
  // A type whose records have no name is not offered: nobody could tell whom they choose.
  const named = types
    .filter((type) => type.labelFieldId)
    .sort((a, b) => text(a.name, lang).localeCompare(text(b.name, lang), lang));
  const linked = stored?.record ?? null;
  const linkedType = types.find((type) => type.id === linked?.typeId);
  /** The stored link is to a type that is not offered: it can be kept or taken away. */
  const kept = linked && !named.some((type) => type.id === linked.typeId) ? linked : null;
  const goneRole = goneIn(config.data);
  const roleName = (id: string) => {
    const role = roles.find((r) => r.id === id);
    return role ? text(role.name, lang) : t('people.roleGone');
  };
  // What can be ticked: the portal's roles, and what the person holds, or was ticked here, that is none
  // any more.
  const choices = [
    ...new Set([...roles.map((r) => r.id), ...(stored?.roleIds ?? []), ...values.roleIds]),
  ];

  const storedValues = valuesOf(stored);
  const changed = stored ? differing(values, storedValues) : differing(values, valuesOf(null));
  // The server ends the sessions at a new address only; another record counts from the next request.
  const consequence =
    stored === null
      ? null
      : changed.includes('email')
        ? 'signsOut'
        : changed.includes('record')
          ? 'staysSignedIn'
          : null;

  function change(next: Partial<PersonValues>) {
    setNoRecord(false);
    // What was refused is said until the next change; the form is another one then.
    if (!saving.isPending) saving.reset();
    setValues((old) => ({ ...old, ...next }));
  }

  function chooseType(typeId: string) {
    change({ typeId, recordId: linked && linked.typeId === typeId ? linked.id : null });
  }

  function submit() {
    if (saving.isPending) return;
    const missing = recordMissing(values);
    setNoRecord(missing);
    if (missing) {
      document.getElementById(`${ids}-record`)?.focus();
      return;
    }
    setConflict(null);
    saving.reset();
    if (stored && changed.length === 0) onClose();
    else saving.mutate({ values, stored, gone: goneRole });
  }

  const typeName = (typeId: string) => {
    const type = types.find((candidate) => candidate.id === typeId);
    return type ? text(type.name, lang) : t('people.form.hiddenType');
  };
  const storedText = (field: PersonField): string => {
    if (field === 'email' || field === 'name') return storedValues[field];
    if (field === 'roleIds') {
      return storedValues.roleIds.map(roleName).join(', ') || t('people.noRole');
    }
    if (!linked) return t('people.noRecord');
    return `${typeName(linked.typeId)}: ${linked.label ?? t('people.recordHidden')}`;
  };

  /** What stands under a field: the refusal and the value stored now. */
  const notes = (field: PersonField, errorKey: string | undefined) => {
    const id = `${ids}-${field}`;
    const differs = conflict === 'reloaded' && changed.includes(field);
    return {
      describedBy:
        [errorKey ? `${id}-error` : '', differs ? `${id}-stored` : ''].join(' ').trim() ||
        undefined,
      nodes: (
        <>
          {errorKey ? (
            <p id={`${id}-error`} role="alert" className={WRONG}>
              {t(errorKey)}
            </p>
          ) : null}
          {differs ? (
            <p id={`${id}-stored`} data-stored={field} className={HINT}>
              {t('values.stored', { value: storedText(field) })}
            </p>
          ) : null}
        </>
      ),
    };
  };

  const textField = (field: 'email' | 'name') => {
    const errorKey = refusal.fields[field];
    const { describedBy, nodes } = notes(field, errorKey);
    return (
      <div className="flex min-w-0 flex-col gap-1.5">
        <Label htmlFor={`${ids}-${field}`}>{t(`people.form.${field}`)}</Label>
        <Input
          id={`${ids}-${field}`}
          name={field}
          type={field === 'email' ? 'email' : 'text'}
          autoComplete="off"
          aria-invalid={errorKey ? true : undefined}
          aria-describedby={describedBy}
          value={values[field]}
          onChange={(event) => change({ [field]: event.target.value })}
        />
        {nodes}
      </div>
    );
  };

  const recordError = noRecord ? 'people.form.errors.record_missing' : refusal.fields.record;
  const record = notes('record', recordError);
  const keptType = kept ? types.find((type) => type.id === kept.typeId) : undefined;
  const recordFields = (
    <fieldset className="flex min-w-0 flex-col gap-3">
      <legend className="mb-2 text-sm font-bold">{t('people.form.record')}</legend>
      {kept ? (
        <p className={HINT} data-slot="kept-record">
          {linkedType
            ? t('people.form.keptNameless', { type: text(linkedType.name, lang) })
            : t('people.form.keptHidden')}
        </p>
      ) : null}
      {named.length === 0 ? <p className={HINT}>{t('people.form.noNamedType')}</p> : null}
      {named.length > 0 || kept ? (
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor={`${ids}-type`}>{t('people.form.type')}</Label>
          <select
            id={`${ids}-type`}
            name="type"
            className={SELECT_CLASS}
            value={values.typeId}
            onChange={(event) => chooseType(event.target.value)}
          >
            <option value="">{t('people.form.noLink')}</option>
            {kept ? (
              <option value={kept.typeId}>
                {t('people.form.asNow', {
                  type: keptType ? text(keptType.name, lang) : t('people.form.hiddenType'),
                })}
              </option>
            ) : null}
            {named.map((type) => (
              <option key={type.id} value={type.id}>
                {text(type.name, lang)}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      {named.some((type) => type.id === values.typeId) ? (
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor={`${ids}-record`}>{t('people.form.chosenRecord')}</Label>
          {/* Above the box: a refused save puts the focus there, and the open list lies below it. */}
          {record.nodes}
          <RecordPicker
            key={values.typeId}
            id={`${ids}-record`}
            typeId={values.typeId}
            recordTypes={types}
            value={values.recordId}
            onChange={(recordId) => change({ recordId })}
            {...(record.describedBy ? { describedBy: record.describedBy } : {})}
          />
        </div>
      ) : (
        record.nodes
      )}
    </fieldset>
  );

  const rolesError = refusal.fields.roleIds;
  const roleNotes = notes('roleIds', rolesError);
  const builder = me.features.includes('builder') && canOpenBuilder(me.grants);
  const roleFields = (
    <fieldset className="flex min-w-0 flex-col gap-2" aria-describedby={roleNotes.describedBy}>
      <legend className="mb-2 text-sm font-bold">{t('people.form.roles')}</legend>
      {roles.length === 0 ? (
        <p className={HINT}>
          {t('people.form.noPortalRole')}
          {builder ? (
            <>
              {' '}
              <a
                href="/builder"
                target="_blank"
                rel="noopener"
                className="underline underline-offset-4"
              >
                {t('people.form.openBuilder')}
              </a>
            </>
          ) : null}
        </p>
      ) : null}
      {choices.map((roleId) => {
        const id = `${ids}-role-${roleId}`;
        const errorKey = refusal.fields[`roleIds.${roleId}`];
        return (
          <div key={roleId} className="flex flex-col gap-1">
            <div className="flex min-h-6 items-center gap-2 max-md:min-h-11">
              <Checkbox
                id={id}
                checked={values.roleIds.includes(roleId)}
                aria-invalid={errorKey ? true : undefined}
                aria-describedby={errorKey ? `${id}-error` : undefined}
                onCheckedChange={(on) =>
                  change({
                    roleIds:
                      on === true
                        ? [...values.roleIds, roleId]
                        : values.roleIds.filter((held) => held !== roleId),
                  })
                }
              />
              <Label htmlFor={id}>{roleName(roleId)}</Label>
            </div>
            {errorKey ? (
              <p id={`${id}-error`} role="alert" className={WRONG}>
                {t(errorKey)}
              </p>
            ) : null}
          </div>
        );
      })}
      {roleNotes.nodes}
    </fieldset>
  );

  const data = (saving.error as { data?: { used?: number; limit?: number } } | null)?.data;
  const problems = [
    ...(conflict === 'reloaded' ? [t('people.form.changed')] : []),
    ...(conflict === 'unread' ? [t('people.form.errors.unread')] : []),
    ...(conflict === 'gone' ? [t('people.form.errors.gone')] : []),
    ...refusal.general.map((key) =>
      t(key, errorCode(saving.error) === 'QUOTA_EXCEEDED' ? { ...data } : {}),
    ),
  ];

  return (
    <FormDrawer
      open
      title={
        user ? t('people.form.changeTitle', { name: user.name }) : t('people.form.inviteTitle')
      }
      description={t('people.form.help')}
      dirty={changed.length > 0}
      saving={saving.isPending}
      {...(user ? {} : { saveLabel: t('people.form.send') })}
      noSave={conflict === 'gone'}
      problem={
        problems.length > 0
          ? problems.map((line) => (
              <span key={line} className="block">
                {line}
              </span>
            ))
          : undefined
      }
      onSubmit={submit}
      onClose={() => {
        if (conflict === 'gone') onGone(t('people.form.errors.gone'));
        onClose();
      }}
      focusElsewhere={besideRow}
    >
      {textField('email')}
      {textField('name')}
      <PageStateView
        state={
          config.data
            ? { kind: 'ready' }
            : config.isError
              ? { kind: 'error', onRetry: () => void config.refetch() }
              : { kind: 'loading' }
        }
      >
        <div className="flex flex-col gap-4">
          {recordFields}
          {roleFields}
        </div>
      </PageStateView>
      {stored && consequence ? (
        <p role="status" className={HINT} data-slot="consequence">
          {t(`people.form.${consequence}`, { name: stored.name })}
        </p>
      ) : null}
    </FormDrawer>
  );
}
