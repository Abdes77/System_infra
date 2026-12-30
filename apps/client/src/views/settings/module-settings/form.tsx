// `/settings/modules/$module` (TUI08, QU08.12): one form for every module, one row per setting,
// each saved on its own with the version it was read with. A row keeps what was typed until it is
// saved, reset or given up, whatever is read again meanwhile; a change someone else made is
// refused by the server and then shown beside the typed value.
import { useNamespacesOf, useTranslation } from '@erp/i18n';
import { currencyDigits } from '@erp/money';
import { Alert, AlertDescription, Button, Card, CardContent, Label } from '@erp/ui';
import {
  SettingField,
  type SettingFieldDescription,
  type SettingProblem,
} from '@erp/ui/setting-field';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { api, errorCode, meQuery, queryClient } from '../../../api';
import { type OwnWork, ownWork } from '../../../own-api';
import {
  fieldOf,
  type Issue,
  type ModuleView,
  type Setting,
  ShownValue,
  Source,
  useFieldTexts,
} from './source';

export const LIST_KEY = ['settings-modules'] as const;
/** The same key as `/settings/navigation` uses for its module, so both show one answer. */
export const moduleQuery = (module: string) => ({
  queryKey: ['settings-module', module] as const,
  queryFn: () => api.settings.module.get({ module }),
});

/** What the loader read is drawn as it is; an answer that was marked old is read again. */
export const ONCE = {
  refetchOnMount: (query: { state: { isInvalidated: boolean } }) => query.state.isInvalidated,
  retryOnMount: false,
} as const;

/** "Try again" leaves the page while it loads: where the focus goes when it is back. */
export function useRetry(failed: boolean, ready: boolean, titleId: string) {
  const retried = useRef(false);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!retried.current) return;
    const active = document.activeElement;
    const lost = !active?.isConnected || active === document.body;
    if (failed) {
      if (lost) button.current?.focus();
    } else if (ready) {
      retried.current = false;
      if (lost) document.getElementById(titleId)?.focus();
    }
  }, [failed, ready, titleId]);
  return {
    button,
    mark: () => {
      retried.current = true;
    },
  };
}

function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
  );
}

/** A value as it may come back: the server trims its texts. */
const trimmed = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value), (_, part) => (typeof part === 'string' ? part.trim() : part));

type ErrorData = { reason?: unknown; issues?: { path: string; code: string }[] };
const dataOf = (error: unknown): ErrorData => (error as { data?: ErrorData } | null)?.data ?? {};

/**
 * The contract refuses one thing of a value before the store sees it: its size. Its issues are the
 * schema's own, with the path as a list.
 */
const refusedByContract = (error: unknown): boolean =>
  (dataOf(error).issues ?? []).some((i) => (i.path as unknown as unknown[])[0] === 'value');

/** The server's issues of the value (`value.<path>`), as the field places them. */
function problemsOf(error: unknown): SettingProblem[] {
  return (dataOf(error).issues ?? [])
    .filter((i) => i.path === 'value' || i.path.startsWith('value.'))
    .map((i) => ({ path: i.path.split('.').slice(1), code: i.code }));
}

/**
 * Reads the module again. A read that is on its way was asked before the write, so it is dropped
 * first; `patch` puts the answered write in the cache, so a failed read shows no old value.
 */
async function reread(
  cache: OwnWork['cache'],
  module: string,
  patch?: (view: ModuleView) => ModuleView,
): Promise<void> {
  const { queryKey } = moduleQuery(module);
  await cache.cancelQueries({ queryKey, exact: true });
  if (patch) cache.setQueryData<ModuleView>(queryKey, (view) => (view ? patch(view) : view));
  await cache.invalidateQueries({ queryKey, exact: true });
}

const patched = (key: string, change: (s: Setting) => Setting) => (view: ModuleView) => ({
  ...view,
  settings: view.settings.map((s) => (s.key === key ? change(s) : s)),
  issues: view.issues.filter((i) => !(i.key === key && i.layer === 'tenant')),
});

/** The member of a navigation choice is an id: the field says so, the page links to the names. */
function withMemberHelp(field: SettingFieldDescription): SettingFieldDescription {
  const list = field as {
    kind: string;
    item?: { kind: string; properties?: { name: string; helpKey: string | null }[] };
  };
  if (list.kind !== 'list' || !list.item?.properties) return field;
  return {
    ...list,
    item: {
      ...list.item,
      properties: list.item.properties.map((p) =>
        p.name === 'user' ? { ...p, helpKey: 'shell:moduleSettings.memberIdHelp' } : p,
      ),
    },
  } as SettingFieldDescription;
}

/** What the person changed, and the version the row had when they began. */
type Edit = { version: number | null; value: unknown };
type Note = 'saved' | 'resetDone' | 'notSaved' | 'refused' | 'readOnly' | 'conflict' | 'changed';
const QUIET: ReadonlySet<Note> = new Set<Note>(['saved', 'resetDone', 'refused']);

function SettingRow({
  work,
  module,
  setting,
  issues,
  readOnly,
  onGone,
}: {
  /** Of the person who opened the page: a late answer changes nothing of somebody else's. */
  work: OwnWork;
  module: string;
  setting: Setting;
  issues: readonly Issue[];
  readOnly: boolean;
  onGone(): void;
}) {
  const { t } = useTranslation('shell');
  const { texts, lang } = useFieldTexts();
  const [edit, setEdit] = useState<Edit | null>(null);
  const [shape, setShape] = useState<readonly SettingProblem[]>([]);
  const [refused, setRefused] = useState<readonly SettingProblem[]>([]);
  const [note, setNote] = useState<Note | null>(null);
  const [busy, setBusy] = useState(false);
  // A new key drops what is typed, also when the value it goes back to is the same.
  const [fresh, setFresh] = useState(0);
  const sending = useRef(false);
  const acted = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const resetButton = useRef<HTMLButtonElement>(null);

  // A control that was used and then went away or was disabled hands the focus to its setting.
  useEffect(() => {
    if (!acted.current || busy) return;
    acted.current = false;
    const active = document.activeElement as HTMLButtonElement | null;
    // After a reset its button goes with the next read, which may be drawn a turn later.
    const going = note === 'resetDone' && active === resetButton.current;
    if (!active?.isConnected || active === document.body || active.disabled || going) {
      heading.current?.focus();
    }
  }, [busy, note]);

  const id = `module-setting-${setting.key.replaceAll('.', '-')}`;
  const name = t(setting.labelKey);
  const members = module === 'shell' && setting.key === 'navigation.members';
  const field = members ? withMemberHelp(fieldOf(setting.field)) : fieldOf(setting.field);
  const editable = setting.tenantEditable && !readOnly;
  // Against the value in force now: the old one typed again after someone's change is a change too.
  const dirty = edit !== null && !same(edit.value, setting.value);
  const conflict = note === 'conflict' && edit !== null && setting.tenantVersion !== edit.version;
  const started = (): Edit => ({ version: setting.tenantVersion, value: setting.value });

  const discard = () => {
    setEdit(null);
    setShape([]);
    setRefused([]);
    setFresh((n) => n + 1);
  };

  const newest = () =>
    work.cache
      .getQueryData<ModuleView>(moduleQuery(module).queryKey)
      ?.settings.find((s) => s.key === setting.key);

  /**
   * One write at a time: the guard holds before the buttons are drawn disabled. After an error that
   * says nothing about the write, and after a newer version, which an earlier try without an answer
   * may have made, `landed` tells from the newest answer whether it is in force.
   */
  async function send(
    write: () => Promise<void>,
    landed: (now: Setting) => boolean,
    done: () => void,
  ): Promise<void> {
    if (sending.current) return;
    sending.current = true;
    acted.current = true;
    setBusy(true);
    setNote(null);
    setRefused([]);
    try {
      await write();
      done();
    } catch (error) {
      const code = errorCode(error);
      if (code === 'NOT_FOUND') {
        onGone();
      } else if (code === 'CONFLICT' && dataOf(error).reason === 'version') {
        await reread(work.cache, module);
        const now = newest();
        if (now && landed(now)) done();
        // With something typed there is a choice to make; without, the newest value is on screen.
        else setNote(edit ? 'conflict' : 'changed');
      } else if (code === 'BAD_REQUEST' && refusedByContract(error)) {
        setRefused([{ path: [], code: 'too_large' }]);
        setNote('refused');
      } else if (code === 'VALIDATION') {
        const problems = problemsOf(error);
        setRefused(problems);
        setNote(problems.length > 0 ? 'refused' : 'notSaved');
      } else if (code === 'TENANT_READ_ONLY') {
        setNote('readOnly');
        void work.cache.invalidateQueries({ queryKey: meQuery().queryKey });
      } else {
        // The write may have arrived all the same: then it is said, not "try again".
        await reread(work.cache, module);
        const now = newest();
        if (now && landed(now)) done();
        else setNote('notSaved');
      }
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  const save = async (expectedVersion: number | null): Promise<void> => {
    if (!edit) return;
    const { value } = edit;
    // "Use mine" was said about the version on screen: a next try stands on that one too.
    setEdit({ value, version: expectedVersion });
    const write = async () => {
      const answer = await work.api.settings.module.set({
        module,
        key: setting.key,
        value,
        expectedVersion,
      });
      await reread(
        work.cache,
        module,
        patched(setting.key, (s) => ({
          ...s,
          value,
          source: 'tenant',
          tenant: { value, version: answer.version, valid: true },
          tenantVersion: answer.version,
        })),
      );
    };
    await send(
      write,
      (now) =>
        now.tenantVersion !== expectedVersion &&
        now.tenant !== null &&
        same(trimmed(now.value), trimmed(value)),
      () => {
        void work.cache.invalidateQueries({ queryKey: meQuery().queryKey });
        setEdit(null);
        setShape([]);
        setNote('saved');
      },
    );
  };

  const reset = () => {
    const expectedVersion = edit ? edit.version : setting.tenantVersion;
    if (expectedVersion === null) {
      // Someone's first value came in while this one was typed: the same choice as after a save.
      acted.current = true;
      setNote('conflict');
      return;
    }
    const write = async () => {
      await work.api.settings.module.reset({ module, key: setting.key, expectedVersion });
      await reread(
        work.cache,
        module,
        patched(setting.key, (s) => ({
          ...s,
          value: s.inherited.value,
          source: s.inherited.source,
          tenant: null,
        })),
      );
    };
    void send(
      write,
      (now) => now.tenant === null,
      () => {
        void work.cache.invalidateQueries({ queryKey: meQuery().queryKey });
        discard();
        setNote('resetDone');
      },
    );
  };

  return (
    <Card data-setting={setting.key} className="gap-0 py-4">
      <CardContent className="flex min-w-0 flex-col gap-3 px-4">
        <div className="flex flex-col gap-1">
          <h3 ref={heading} tabIndex={-1} className="m-0 text-base font-bold">
            <Label id={`${id}-label`} htmlFor={id} className="text-base font-bold">
              {name}
            </Label>
          </h3>
          {setting.helpKey === null ? null : (
            <p className="m-0 text-sm text-muted-foreground">{t(setting.helpKey)}</p>
          )}
          {members ? (
            <p className="m-0 text-sm">
              <Link
                to="/settings/navigation"
                className="inline-flex items-center underline max-md:min-h-11"
              >
                {t('moduleSettings.chooseByName')}
              </Link>
            </p>
          ) : null}
        </div>
        <SettingField
          key={fresh}
          id={id}
          field={field}
          value={edit ? edit.value : setting.value}
          disabled={!editable || busy}
          problems={refused}
          texts={texts}
          lang={lang}
          currencyDigits={currencyDigits}
          onChange={(value) => {
            // The places of the server's problems move when entries do.
            setRefused([]);
            const back = same(value, setting.value);
            // A conflict stays open while its value is worked on; back at the newest value it ends.
            setNote((n) => (n === 'conflict' && !back ? n : null));
            setEdit((e) => (back ? null : { version: (e ?? started()).version, value }));
          }}
          onShapeChange={(problems) => {
            setShape(problems);
            if (problems.length === 0) return;
            setRefused([]);
            setNote((n) => (n === 'conflict' ? n : null));
            // Unreadable text is kept too: the value it stands on must not change under it.
            setEdit((e) => e ?? started());
          }}
        />
        <Source id={id} setting={setting} field={field} issues={issues} />
        {conflict ? (
          <div
            data-slot="setting-conflict"
            className="flex min-w-0 flex-col items-start gap-2 rounded-lg border border-border p-3"
          >
            <div className="w-full min-w-0">
              <ShownValue
                id={`${id}-newest`}
                label={t('moduleSettings.newest')}
                field={field}
                value={setting.value}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={!editable || busy || shape.length > 0}
                onClick={() => void save(setting.tenantVersion)}
              >
                {t('moduleSettings.useMine')}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  acted.current = true;
                  discard();
                  setNote(null);
                }}
              >
                {t('moduleSettings.useTheirs')}
              </Button>
            </div>
          </div>
        ) : null}
        {setting.tenantEditable && !conflict ? (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              aria-label={t('moduleSettings.saveFor', { name })}
              disabled={!editable || busy || !dirty || shape.length > 0}
              onClick={() => void save(edit?.version ?? null)}
            >
              {t('moduleSettings.save')}
            </Button>
            {setting.tenant !== null ? (
              <Button
                ref={resetButton}
                type="button"
                variant="outline"
                aria-label={t('moduleSettings.resetFor', { name })}
                disabled={!editable || busy}
                onClick={reset}
              >
                {t('moduleSettings.reset')}
              </Button>
            ) : null}
          </div>
        ) : null}
        <p role="status" data-slot="setting-note" className="m-0 text-sm">
          {note && QUIET.has(note) ? t(`moduleSettings.${note}`) : ''}
        </p>
        {note && !QUIET.has(note) ? (
          <p role="alert" data-slot="setting-refusal" className="m-0 text-sm text-destructive">
            {t(`moduleSettings.${note}`)}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function ModuleForm({ module, readOnly }: { module: string; readOnly: boolean }) {
  const { t } = useTranslation('shell');
  const navigate = useNavigate();
  const [work] = useState(ownWork);
  const view = useQuery({ ...moduleQuery(module), ...ONCE }, queryClient);
  // The texts of a setting may be in a part of the catalog that no other page loads.
  const named = useNamespacesOf(view.data?.settings);
  const ready = view.data !== undefined && named;
  const retry = useRetry(view.isError, ready && !view.isError, 'modules-title');
  // An unknown name, or one no module can have (refused by the contract).
  const code = errorCode(view.error);
  const gone = code === 'NOT_FOUND' || code === 'BAD_REQUEST';

  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  const leave = () => {
    // An answer that comes after the page was left moves nobody.
    if (!here.current || !work.cache.mine()) return;
    void work.cache.invalidateQueries({ queryKey: LIST_KEY });
    // A feature that was switched off answers "not found" too: `me` says which it is.
    void work.cache.invalidateQueries({ queryKey: meQuery().queryKey });
    void navigate({
      to: '/settings/modules' as string,
      replace: true,
      state: { moduleGone: true } as never,
    });
  };
  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  useEffect(() => {
    if (gone) leaveRef.current();
  }, [gone]);

  const unknown = view.data?.issues.filter((i) => i.reason === 'unknown_key') ?? [];
  return (
    <>
      <p className="m-0 text-sm">
        <Link
          to={'/settings/modules' as string}
          className="inline-flex items-center underline max-md:min-h-11"
        >
          {t('moduleSettings.all')}
        </Link>
      </p>
      <h2 className="m-0 text-xl font-semibold">
        {t(`moduleSettings.modules.${module}.title`, { defaultValue: module })}
      </h2>
      {view.isError && !gone ? (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-col items-start gap-2">
            {t('moduleSettings.loadFailed')}
            <Button
              ref={retry.button}
              type="button"
              variant="outline"
              onClick={() => {
                retry.mark();
                void view.refetch();
              }}
            >
              {t('moduleSettings.retry')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      {!ready && !view.isError ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t('moduleSettings.loading')}
        </p>
      ) : null}
      {view.data && named ? (
        <>
          {unknown.map((issue) => (
            <p key={`${issue.layer} ${issue.key}`} className="m-0 text-sm">
              {t('moduleSettings.unknownStored', { key: issue.key })}
            </p>
          ))}
          {view.data.settings.length === 0 ? (
            <p className="m-0 text-sm text-muted-foreground">{t('moduleSettings.noSettings')}</p>
          ) : null}
          {view.data.settings.map((setting) => (
            <SettingRow
              key={setting.key}
              work={work}
              module={module}
              setting={setting}
              issues={(view.data?.issues ?? []).filter(
                (i) => i.key === setting.key && i.reason !== 'unknown_key',
              )}
              readOnly={readOnly}
              onGone={leave}
            />
          ))}
        </>
      ) : null}
    </>
  );
}
