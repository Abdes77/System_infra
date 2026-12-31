// The drawer that makes a public link (autobuild/SPEC.md QU23.32): record, then from
// `portalLinks.options` the role, the page and what anybody with the address sees, the end and a
// note. The form's state is `link-form.ts`.
//
// The address of the link holds its token and is answered once. It lives in the state of
// `LinkDrawer` alone and goes with it: the call hands it over there and answers nothing to the
// mutation, so it is in no cache; it is never logged, stored or put in an address or a `title`.
import { RecordPicker, useLabels } from '@erp/blocks';
import type { ResolvedRecordType } from '@erp/config';
import { type LocalizedText, text, useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, Button, Input, Label } from '@erp/ui';
import { SELECT_CLASS } from '@erp/ui/page-parts';
import { useMutation, useQuery } from '@tanstack/react-query';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { configQuery, errorCode, queryClient } from '../../../api';
import { ownWork } from '../../../own-api';
import type { PageMe } from '../../../page-chunk';
import { FormDrawer } from '../parts/FormDrawer';
import { PageStateView } from '../parts/PageFrame';
import { linkOpen, portalPage } from '../portal/access';
import { PageLink } from '../portal/PageLink';
import {
  boundsAt,
  endAllowed,
  firstEnd,
  instantOf,
  type LinkRole,
  type LinkValues,
  NOTE_MAX,
  NOTHING,
  noteLength,
  pageOf,
  roleOf,
  toInput,
} from './link-form';
import { LINKS_KEY, type LinkOptions, optionsQuery } from './queries';
import { type LinkField, maybeMade, type Refusal, refusalOf } from './texts';

const HINT = 'text-[13px] text-muted-foreground';
const WRONG = 'text-[13px] text-destructive';

export function LinkDrawer({ me, onClose }: { me: PageMe; onClose: () => void }) {
  const { t, i18n } = useTranslation('portalSettings');
  const lang = i18n.language;
  const ids = useId();
  const [work] = useState(ownWork);
  const [openedAt] = useState(Date.now);
  const [values, setValues] = useState<LinkValues>(NOTHING);
  /** What the form itself found wrong when it was to be saved. */
  const [wrong, setWrong] = useState<Refusal['fields']>({});
  /** The address of the link that was made, while it is shown. */
  const [address, setAddress] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const config = useQuery(configQuery(), queryClient);

  const { typeId, recordId } = values;
  const asked = useQuery(
    { ...optionsQuery(typeId, recordId ?? ''), enabled: recordId !== null && address === null },
    queryClient,
  );
  const options = recordId === null ? undefined : asked.data;

  const making = useMutation(
    {
      mutationFn: async (input: Parameters<typeof work.api.portalLinks.create>[0]) => {
        const { url } = await work.api.portalLinks.create(input);
        setAddress(url);
      },
      gcTime: 0,
      onSuccess: () => {
        making.reset();
        void work.cache.invalidateQueries({ queryKey: LINKS_KEY });
      },
      onError: (error) => {
        // If it was made after all, the list has it: it can be revoked there.
        if (maybeMade(error)) void work.cache.invalidateQueries({ queryKey: LINKS_KEY });
      },
    },
    queryClient,
  );
  const saving = making.isPending;

  const types: ResolvedRecordType[] = (config.data?.config.recordTypes ?? []).filter(
    (type) => type.access.read.allow,
  );
  // A type whose records have no name is not offered: nobody could tell what they share.
  const named = types
    .filter((type) => type.labelFieldId)
    .sort((a, b) => text(a.name, lang).localeCompare(text(b.name, lang), lang));

  const role = options && roleOf(options, values);
  const page = pageOf(role, values);
  const end = values.end ?? (options ? firstEnd(options, openedAt) : '');
  const usable = options?.portalOn === true && options.roles.length > 0;

  const createRefusal = refusalOf('create', making.error);
  const optionsRefusal = refusalOf('options', recordId === null ? null : asked.error);
  const fields = { ...optionsRefusal.fields, ...createRefusal.fields, ...wrong };
  const portalOff = options?.portalOn === false || createRefusal.portalOff === true;

  function change(next: Partial<LinkValues>) {
    if (saving) return;
    setWrong({});
    // What was refused is said until the next change; the form is another one then.
    making.reset();
    setValues((old) => ({ ...old, ...next }));
  }

  function submit() {
    if (saving || address !== null || !options || !usable || recordId === null) return;
    const instant = instantOf(end);
    const found: Refusal['fields'] = {
      ...(role ? {} : { role: 'links.form.errors.role_missing' }),
      ...(role && !page ? { page: 'links.form.errors.page_missing' } : {}),
      ...(instant === null
        ? { end: 'links.form.errors.end_missing' }
        : endAllowed(instant, options, Date.now())
          ? {}
          : { end: 'links.form.errors.end_range' }),
      ...(noteLength(values.note) > NOTE_MAX ? { note: 'links.form.errors.note_long' } : {}),
    };
    setWrong(found);
    making.reset();
    const [first] = Object.keys(found);
    if (first !== undefined) document.getElementById(`${ids}-${first}`)?.focus();
    if (first !== undefined || !role || !page || instant === null) return;
    const note = values.note.trim();
    making.mutate({
      typeId,
      recordId,
      roleId: role.id,
      pageId: page.id,
      ...(values.paramName ? { paramName: values.paramName } : {}),
      expiresAt: instant,
      ...(note ? { note } : {}),
    });
  }

  const date = (at: number | string, zone?: 'long') =>
    new Intl.DateTimeFormat(lang, {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      ...(zone ? { timeZoneName: zone } : {}),
    }).format(new Date(at));
  const range = (limits: LinkOptions) => {
    const { from, to } = boundsAt(limits, Date.now());
    return { from: date(from), to: date(to) };
  };

  /** A field with its label, its control and what is wrong with it. */
  const field = (
    name: LinkField,
    control: (at: {
      id: string;
      'aria-invalid': true | undefined;
      'aria-describedby': string | undefined;
    }) => ReactNode,
    hint?: ReactNode,
  ) => {
    const id = `${ids}-${name}`;
    const errorKey = fields[name];
    const described = [errorKey ? `${id}-error` : '', hint ? `${id}-hint` : ''].join(' ').trim();
    return (
      <div className="flex min-w-0 flex-col gap-1.5" data-field={name}>
        <Label htmlFor={id}>{t(`links.form.${name}`)}</Label>
        {control({
          id,
          'aria-invalid': errorKey ? true : undefined,
          'aria-describedby': described || undefined,
        })}
        {errorKey ? (
          <p id={`${id}-error`} role="alert" className={WRONG}>
            {t(errorKey, name === 'end' && options ? range(options) : {})}
          </p>
        ) : null}
        {hint ? (
          <p id={`${id}-hint`} className={HINT}>
            {hint}
          </p>
        ) : null}
      </div>
    );
  };

  const recordFields = (
    <>
      <div className="flex min-w-0 flex-col gap-1.5">
        <Label htmlFor={`${ids}-type`}>{t('people.form.type')}</Label>
        <select
          id={`${ids}-type`}
          name="type"
          className={SELECT_CLASS}
          value={typeId}
          onChange={(event) =>
            change({
              typeId: event.target.value,
              recordId: null,
              roleId: '',
              pageId: '',
              paramName: '',
            })
          }
        >
          <option value="">{t('links.form.choose')}</option>
          {named.map((type) => (
            <option key={type.id} value={type.id}>
              {text(type.name, lang)}
            </option>
          ))}
        </select>
      </div>
      {typeId === ''
        ? null
        : field('record', ({ id, 'aria-describedby': describedBy }) => (
            <RecordPicker
              key={typeId}
              id={id}
              typeId={typeId}
              recordTypes={types}
              value={recordId}
              disabled={saving}
              onChange={(next) => change({ recordId: next, roleId: '', pageId: '', paramName: '' })}
              {...(describedBy ? { describedBy } : {})}
            />
          ))}
    </>
  );

  /** A select of the drawer; `none` stands first while nothing is chosen, or always. */
  const select = (
    name: 'role' | 'page' | 'param',
    value: string,
    choices: readonly { id: string; label: string }[],
    onChange: (value: string) => void,
    none?: string,
  ) =>
    field(name, (at) => (
      <select
        {...at}
        name={name}
        className={SELECT_CLASS}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {none === undefined ? null : <option value="">{none}</option>}
        {choices.map((choice) => (
          <option key={choice.id} value={choice.id}>
            {choice.label}
          </option>
        ))}
      </select>
    ));

  const shareFields = (from: LinkOptions) => {
    const { from: first, to: last } = boundsAt(from, Date.now());
    const instant = instantOf(end);
    return (
      <>
        {select(
          'role',
          role?.id ?? '',
          from.roles.map(({ id, name }) => ({ id, label: text(name, lang) })),
          (roleId) => change({ roleId, pageId: '', paramName: '' }),
          role ? undefined : t('links.form.choose'),
        )}
        {role
          ? select(
              'page',
              page?.id ?? '',
              role.pages.map(({ id, title }) => ({ id, label: text(title, lang) })),
              (pageId) => change({ pageId, paramName: '' }),
              page ? undefined : t('links.form.choose'),
            )
          : null}
        {page && (page.paramNames.length > 1 || fields.param)
          ? select(
              'param',
              values.paramName,
              page.paramNames.map((name) => ({ id: name, label: name })),
              (paramName) => change({ paramName }),
              t('links.form.paramAuto'),
            )
          : null}
        {role && recordId !== null ? (
          <Seen role={role} typeId={typeId} recordId={recordId} types={types} />
        ) : null}
        {field(
          'end',
          (at) => (
            <Input
              {...at}
              name="end"
              type="datetime-local"
              min={toInput(first)}
              max={toInput(last)}
              value={end}
              onChange={(event) => change({ end: event.target.value })}
            />
          ),
          instant === null ? null : t('links.form.endsAt', { date: date(instant, 'long') }),
        )}
        {field(
          'note',
          (at) => (
            <Input
              {...at}
              name="note"
              autoComplete="off"
              value={values.note}
              onChange={(event) => change({ note: event.target.value })}
            />
          ),
          t('links.form.noteHint', { count: noteLength(values.note), max: NOTE_MAX }),
        )}
      </>
    );
  };

  const unusable = (from: LinkOptions) =>
    from.unusable.length === 0 ? null : (
      <div data-slot="unusable-roles" className="flex flex-col gap-1">
        <p className="text-[13px] font-bold">{t('links.form.unusable')}</p>
        <ul className="flex flex-col gap-1">
          {from.unusable.map(({ id, name, fault }) => (
            <li key={id} className={HINT}>
              <bdi className="font-medium">{text(name, lang)}</bdi>: {t(`links.faults.${fault}`)}
            </li>
          ))}
        </ul>
      </div>
    );

  const afterRecord = () => {
    if (portalOff) {
      return (
        <div data-slot="portal-off" className="flex flex-col gap-2">
          <p role="status" className="text-sm">
            {t('links.form.portalOff')}
          </p>
          {linkOpen(portalPage, me) ? (
            <PageLink page={portalPage} text={t('links.form.toPortal')} />
          ) : null}
        </div>
      );
    }
    if (recordId === null || optionsRefusal.fields.record) return null;
    return (
      <PageStateView
        state={
          options
            ? { kind: 'ready' }
            : asked.isError
              ? {
                  kind: 'error',
                  onRetry: () => void asked.refetch(),
                  text: t(optionsRefusal.general ?? ''),
                }
              : { kind: 'loading' }
        }
      >
        {options ? (
          <div className="flex flex-col gap-4">
            {usable ? (
              shareFields(options)
            ) : (
              <p role="status" className="text-sm" data-slot="no-role">
                {t(options.unusable.length > 0 ? 'links.form.noneUsable' : 'links.form.noRole')}
              </p>
            )}
            {unusable(options)}
          </div>
        ) : null}
      </PageStateView>
    );
  };

  if (address !== null) {
    return (
      <FormDrawer
        open
        title={t('links.address.title')}
        description={t('links.address.help')}
        dirty={!copied}
        saving={false}
        noSave
        cancelLabel={t('common:close')}
        leave={{
          title: t('links.address.leave.title'),
          text: t('links.address.leave.text'),
          keep: t('links.address.leave.keep'),
          leave: t('links.address.leave.leave'),
        }}
        onSubmit={() => {}}
        onClose={onClose}
      >
        <Address address={address} onCopied={() => setCopied(true)} />
      </FormDrawer>
    );
  }

  const quota = (making.error as { data?: { used?: number; limit?: number } } | null)?.data;
  const general = createRefusal.general;
  return (
    <FormDrawer
      open
      title={t('links.new')}
      description={t('links.form.help')}
      dirty={typeId !== ''}
      saving={saving}
      saveLabel={t('links.form.save')}
      canSave={usable}
      {...(recordId === null ? { cannotSaveReason: t('links.form.needRecord') } : {})}
      noSave={portalOff}
      problem={
        general
          ? t(general, errorCode(making.error) === 'QUOTA_EXCEEDED' ? { ...quota } : {})
          : undefined
      }
      onSubmit={submit}
      onClose={onClose}
    >
      {/* What is being sent does not change: the address that comes back is that of this record. */}
      <fieldset disabled={saving} className="flex min-w-0 flex-col gap-4">
        <PageStateView
          state={
            config.data
              ? named.length > 0
                ? { kind: 'ready' }
                : { kind: 'empty', text: t('people.form.noNamedType') }
              : config.isError
                ? { kind: 'error', onRetry: () => void config.refetch() }
                : { kind: 'loading' }
          }
        >
          <div className="flex flex-col gap-4">
            {recordFields}
            {afterRecord()}
          </div>
        </PageStateView>
      </fieldset>
    </FormDrawer>
  );
}

/** What anybody with the address sees through the role, and what the role alone would show. */
function Seen({
  role,
  typeId,
  recordId,
  types,
}: {
  role: LinkRole;
  typeId: string;
  recordId: string;
  types: readonly ResolvedRecordType[];
}) {
  const { t, i18n } = useTranslation('portalSettings');
  const lang = i18n.language;
  const names = useLabels(typeId, [recordId]);
  const nameOf = (id: string, which: (type: ResolvedRecordType) => LocalizedText) => {
    const type = types.find((candidate) => candidate.id === id);
    return type ? text(which(type), lang) : t('people.form.hiddenType');
  };
  const listOf = (typeIds: readonly string[]) =>
    new Intl.ListFormat(lang, { type: 'conjunction' }).format([
      ...new Set(typeIds.map((id) => nameOf(id, (type) => type.pluralName))),
    ]);
  const label = names.labels[recordId];
  // Only an empty label says that the record has no name: one that is missing was not read.
  const unnamed = label === '' ? t('people.recordUnnamed') : t('links.form.chosenRecord');
  const name = label || (names.status === 'pending' ? '…' : unnamed);
  const record = `${name} (${nameOf(typeId, (type) => type.name)})`;
  return (
    <Alert role="status" data-slot="link-sees">
      <AlertDescription>
        <p>
          {role.shownTypeIds.length > 0
            ? t('links.form.seesMore', { record, types: listOf(role.shownTypeIds) })
            : t('links.form.sees', { record })}
        </p>
        {role.leftOutTypeIds.length > 0 ? (
          <p>{t('links.form.leftOut', { types: listOf(role.leftOutTypeIds) })}</p>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}

/** The address, marked, to be copied by the button or by hand. */
function Address({ address, onCopied }: { address: string; onCopied: () => void }) {
  const { t } = useTranslation('portalSettings');
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [said, setSaid] = useState<'copied' | 'byHand' | null>(null);
  const mark = () => {
    input.current?.focus();
    input.current?.select();
  };
  useEffect(() => {
    input.current?.select();
    input.current?.focus();
  }, []);

  const done = () => {
    setSaid('copied');
    onCopied();
  };
  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
      done();
    } catch {
      // No clipboard, or not allowed: the person copies what is marked.
      mark();
      setSaid('byHand');
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{t('links.address.label')}</Label>
      <div className="flex min-w-0 gap-2">
        <Input
          ref={input}
          id={id}
          readOnly
          dir="ltr"
          className="max-md:h-11"
          autoComplete="off"
          spellCheck={false}
          aria-describedby={`${id}-once`}
          value={address}
          onFocus={(event) => event.target.select()}
          onCopy={({ currentTarget: { selectionStart, selectionEnd } }) => {
            // A part of it opens nothing.
            if (selectionStart === 0 && selectionEnd === address.length) done();
          }}
        />
        <Button
          type="button"
          variant="outline"
          className="max-md:h-11"
          // Never rejects: a failure is said below.
          onClick={() => void copy()}
        >
          {t('links.address.copy')}
        </Button>
      </div>
      <p role="status" className="min-h-5 text-[13px]">
        {said ? t(`links.address.${said}`) : ''}
      </p>
      <p id={`${id}-once`} className="text-sm font-medium">
        {t('links.address.once')}
      </p>
    </div>
  );
}
