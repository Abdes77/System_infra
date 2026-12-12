// `/settings/connections`: the connections of the workspace to outside systems (docs/design/
// part-08.md 4.2). A tenant administrator lists them, adds one with a form drawn from the
// connector type, sets or clears its secrets (write-only: the page only shows "Set" or "Not set"),
// tests it and reads its recent calls. Only for a user who holds `config.edit.workflows` (which
// `customize` implies) in a workspace that has the feature `connectors.core`; everyone else gets
// the not-found page. Data comes only from `api.connections.*`. A secret value lives only in the
// state of an open form and is gone when the form closes.
import { newId } from '@erp/db/id';
import { useTranslation } from '@erp/i18n';
import {
  Alert,
  AlertDescription,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
} from '@erp/ui';
import {
  type QueryClient,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { type FormEvent, useId, useState } from 'react';
import { api, errorCode, meQuery, queryClient } from '../../api';
import type { PageMe } from '../../page-chunk';
import { loadFresh } from '../../page-data';
import { NotFound } from '../not-found';

type ConnectorType = Awaited<ReturnType<typeof api.connections.types>>['types'][number];
type Field = ConnectorType['settings'][number];
type Connection = Awaited<ReturnType<typeof api.connections.list>>['items'][number];
type Call = Awaited<ReturnType<typeof api.connections.calls>>['items'][number];
type JsonObject = Parameters<typeof api.connections.create>[0]['settings'];
type TestResult = Awaited<ReturnType<typeof api.connections.test>>;

const KEY = ['connections'] as const;
const TYPES_KEY = ['connections', 'types'] as const;
const listQuery = () => ({ queryKey: KEY, queryFn: () => api.connections.list() });
const typesOptions = () => ({ queryKey: TYPES_KEY, queryFn: () => api.connections.types() });

/**
 * The route's data loader (`pageChunk` calls it once this chunk is in): the fresh connections and
 * connector types, together, before the page shows, for the user the page lets in (its check,
 * copied) and nobody else (TNAV2S04).
 */
export async function loadData(me: PageMe, client: QueryClient): Promise<void> {
  const allowed =
    me.features.includes('connectors.core') && me.grants['config.edit.workflows'] === true;
  if (!allowed) return;
  await Promise.all([
    loadFresh(KEY, () => client.prefetchQuery(listQuery())),
    loadFresh(TYPES_KEY, () => client.prefetchQuery(typesOptions())),
  ]);
}

/**
 * Refetches the connections after a change: the list and the types in the app's client, where
 * the page reads them, and the calls panels in the page runtime's.
 */
const refreshConnections = (runtime: QueryClient) =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: KEY }),
    runtime === queryClient ? undefined : runtime.invalidateQueries({ queryKey: KEY }),
  ]);

// ---------- pure helpers (tested in test/connections.test.tsx) ----------

/** What a settings field is entered with. */
export type InputKind = 'text' | 'url' | 'number' | 'checkbox' | 'select' | 'textarea';

export function inputKind(type: Field['type']): InputKind {
  switch (type) {
    case 'text':
      return 'text';
    case 'url':
      return 'url';
    case 'number':
      return 'number';
    case 'boolean':
      return 'checkbox';
    case 'choice':
      return 'select';
    case 'json':
      return 'textarea';
  }
}

/** What a form holds for each field: text, or a boolean for a `boolean` field. */
export type FormValues = Record<string, string | boolean>;

/** An empty form for the fields: no text, no tick. */
export function emptyValues(fields: readonly Field[]): FormValues {
  const values: FormValues = {};
  for (const f of fields) values[f.name] = f.type === 'boolean' ? false : '';
  return values;
}

/**
 * The settings object the form stands for, and a code at each field that cannot be turned into a
 * value (a missing required field, a number that is none, JSON that does not parse). Empty fields
 * are left out, so the server's own defaults apply.
 */
export function settingsFromForm(
  fields: readonly Field[],
  values: FormValues,
): { settings: JsonObject; errors: Record<string, string> } {
  const settings: JsonObject = {};
  const errors: Record<string, string> = {};
  for (const f of fields) {
    const raw = values[f.name];
    if (f.type === 'boolean') {
      settings[f.name] = raw === true;
      continue;
    }
    const text = typeof raw === 'string' ? raw.trim() : '';
    const required =
      f.required === true ||
      (f.requiredWhen !== undefined && values[f.requiredWhen.field] === f.requiredWhen.equals);
    if (text === '') {
      if (required) errors[f.name] = 'required';
      continue;
    }
    if (f.type === 'number') {
      const n = Number(text);
      if (Number.isFinite(n)) settings[f.name] = n;
      else errors[f.name] = 'invalid';
    } else if (f.type === 'json') {
      try {
        settings[f.name] = JSON.parse(text) as JsonObject;
      } catch {
        errors[f.name] = 'invalid_json';
      }
    } else {
      settings[f.name] = text;
    }
  }
  return { settings, errors };
}

/** What the user did to one secret in an open form. */
export type SecretEdit = { value: string; clear: boolean };

/**
 * The `secrets` of an `update`: a secret the user did not touch is absent (the server keeps it),
 * a cleared one is `null`, a replaced one is its new value. `undefined` when nothing is left.
 */
export function secretsForUpdate(
  edits: Record<string, SecretEdit>,
): Record<string, string | null> | undefined {
  const out: Record<string, string | null> = {};
  for (const [name, edit] of Object.entries(edits)) {
    if (edit.clear) out[name] = null;
    else if (edit.value !== '') out[name] = edit.value;
  }
  return Object.keys(out).length === 0 ? undefined : out;
}

/** The `secrets` of a `create`: the secrets that were filled in. */
export function secretsForCreate(
  edits: Record<string, SecretEdit>,
): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  for (const [name, edit] of Object.entries(edits)) if (edit.value !== '') out[name] = edit.value;
  return Object.keys(out).length === 0 ? undefined : out;
}

/** The input of `connections.update` from an edit form; fields that did not change are absent. */
export function buildUpdate(
  connection: Pick<Connection, 'id' | 'version' | 'name' | 'status'>,
  form: {
    name: string;
    status: Connection['status'];
    settings?: JsonObject;
    secrets: Record<string, SecretEdit>;
  },
) {
  const secrets = secretsForUpdate(form.secrets);
  const name = form.name.trim();
  return {
    id: connection.id,
    expectedVersion: connection.version,
    ...(name !== connection.name ? { name } : {}),
    ...(form.status !== connection.status ? { status: form.status } : {}),
    ...(form.settings !== undefined ? { settings: form.settings } : {}),
    ...(secrets !== undefined ? { secrets } : {}),
  };
}

/** Whether `buildUpdate` would change anything. */
export function hasChanges(update: ReturnType<typeof buildUpdate>): boolean {
  return Object.keys(update).some((k) => k !== 'id' && k !== 'expectedVersion');
}

export type Issue = { path: string; code: string; message?: string };

/** The issues of a `VALIDATION` answer; none for any other error. */
export function issuesOf(error: unknown): Issue[] {
  if (errorCode(error) !== 'VALIDATION') return [];
  const issues = ((error as { data?: { issues?: unknown } } | null)?.data?.issues ?? []) as Issue[];
  return Array.isArray(issues) ? issues.filter((i) => typeof i?.code === 'string') : [];
}

/** The catalog key (under `connectors:errors`) of an error that is not a field issue. */
export function problemOf(error: unknown): string {
  const code = errorCode(error);
  if (code === 'CONFLICT') return 'conflict';
  if (code === 'NOT_FOUND') return 'notFound';
  if (code === 'FORBIDDEN') return 'forbidden';
  const first = issuesOf(error)[0];
  return first !== undefined ? first.code : 'generic';
}

/** One row of the calls drawer as display text; a missing status or code shows as a dash. */
export function callRow(call: Call, locale?: string) {
  return {
    id: call.id,
    at: formatWhen(call.at, locale),
    source: call.source,
    method: call.method,
    path: call.path,
    status: call.status === null ? '–' : String(call.status),
    code: call.code ?? '–',
    ms: String(call.ms),
  };
}

/** A time in the user's language; the stored text when it cannot be formatted. */
export function formatWhen(iso: string, locale?: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'medium' }).format(
      date,
    );
  } catch {
    return date.toISOString();
  }
}

/**
 * The options of a mutation that carries secret values: TanStack Query keeps a mutation's input
 * (`variables`) in its cache for `gcTime` after the form is gone (five minutes by default); with
 * 0 it is dropped as soon as the form that sent it closes, so no secret outlives its form.
 */
export const SECRET_MUTATION = { gcTime: 0 } as const;

/**
 * The connection an open edit form works on: the current row of the list, so that after a
 * `CONFLICT` (the list is reloaded) the next save sends the current version; `undefined` when the
 * connection is gone.
 */
export function editTarget<T extends { id: string }>(
  items: readonly T[] | undefined,
  id: string | null,
): T | undefined {
  return id === null ? undefined : items?.find((c) => c.id === id);
}

/** The paths of a form the user sees an issue at: `key`, `name`, `connector`, settings, secrets. */
export function formPaths(type: ConnectorType | undefined): Set<string> {
  const paths = new Set(['key', 'name', 'connector']);
  for (const f of type?.settings ?? []) paths.add(`settings.${f.name}`);
  for (const s of type?.secrets ?? []) paths.add(`secrets.${s.name}`);
  return paths;
}

/** A native select styled like `Input`. */
const SELECT_CLASS =
  'h-9 w-full min-w-0 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30';

// ---------- form pieces ----------

type Translate = ReturnType<typeof useTranslation>['t'];

function issueText(t: Translate, issue: Issue): string {
  return t(`errors.${issue.code}`, {
    defaultValue: t('errors.generic'),
    detail: issue.message ?? '',
  });
}

function FieldError({ id, issue }: { id: string; issue: Issue | string | undefined }) {
  const { t } = useTranslation('connectors');
  if (issue === undefined) return null;
  const text = typeof issue === 'string' ? t(`errors.${issue}`) : issueText(t, issue);
  return (
    <p id={id} role="alert" className="text-xs text-destructive">
      {text}
    </p>
  );
}

/** One input for a settings field of the connector type. */
function SettingInput({
  field,
  value,
  issue,
  onChange,
}: {
  field: Field;
  value: string | boolean;
  issue: Issue | string | undefined;
  onChange: (value: string | boolean) => void;
}) {
  const { t } = useTranslation('connectors');
  const id = useId();
  const errorId = `${id}-error`;
  const kind = inputKind(field.type);
  const common = {
    id,
    'aria-invalid': issue !== undefined ? true : undefined,
    'aria-describedby': issue !== undefined ? errorId : undefined,
  } as const;
  const label = t(field.labelKey);
  const marker = field.required === true ? ' *' : '';
  if (kind === 'checkbox') {
    return (
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <Checkbox
            {...common}
            checked={value === true}
            onCheckedChange={(c) => onChange(c === true)}
          />
          <Label htmlFor={id}>{label}</Label>
        </div>
        <FieldError id={errorId} issue={issue} />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>
        {label}
        {marker}
      </Label>
      {kind === 'select' ? (
        <select
          {...common}
          className={SELECT_CLASS}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">{t('choiceNone')}</option>
          {(field.options ?? []).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      ) : kind === 'textarea' ? (
        <Textarea
          {...common}
          dir="ltr"
          spellCheck={false}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <Input
          {...common}
          type={kind}
          dir="ltr"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={field.max !== undefined && kind !== 'number' ? field.max : undefined}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      <FieldError id={errorId} issue={issue} />
    </div>
  );
}

/** The secrets of a connector type: a password input each, and in an edit form "Set"/"Not set". */
function SecretInputs({
  type,
  state,
  edits,
  issues,
  onChange,
}: {
  type: ConnectorType;
  /** The secrets of the saved connection; absent when a connection is being added. */
  state?: Connection['secrets'];
  edits: Record<string, SecretEdit>;
  issues: Record<string, Issue>;
  onChange: (name: string, edit: SecretEdit) => void;
}) {
  const { t } = useTranslation('connectors');
  const base = useId();
  if (type.secrets.length === 0) return null;
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="text-sm font-medium">{t('secrets')}</legend>
      <p className="text-xs text-muted-foreground">{t('secretsHelp')}</p>
      {type.secrets.map((s) => {
        const id = `${base}-${s.name}`;
        const errorId = `${id}-error`;
        const edit = edits[s.name] ?? { value: '', clear: false };
        const saved = state?.find((x) => x.name === s.name);
        const issue = issues[s.name];
        const label = t(s.labelKey);
        return (
          <div key={s.name} className="flex flex-col gap-1" data-secret={s.name}>
            <Label htmlFor={id}>
              {state === undefined ? label : t('secretReplace', { secret: label })}
            </Label>
            {state !== undefined ? (
              <p className="text-xs" data-slot="secret-state" data-set={saved?.set === true}>
                {label}: {saved?.set === true ? t('secretSet') : t('secretNotSet')}
                {edit.clear ? ` (${t('secretClearing')})` : ''}
              </p>
            ) : null}
            <div className="flex gap-2">
              <Input
                id={id}
                type="password"
                autoComplete="new-password"
                dir="ltr"
                spellCheck={false}
                disabled={edit.clear}
                aria-invalid={issue !== undefined ? true : undefined}
                aria-describedby={issue !== undefined ? errorId : undefined}
                value={edit.value}
                onChange={(e) => onChange(s.name, { value: e.target.value, clear: false })}
              />
              {state !== undefined ? (
                <Button
                  type="button"
                  variant="outline"
                  aria-pressed={edit.clear}
                  disabled={saved?.set !== true}
                  aria-label={`${t('secretClear')}: ${label}`}
                  onClick={() => onChange(s.name, { value: '', clear: !edit.clear })}
                >
                  {t('secretClear')}
                </Button>
              ) : null}
            </div>
            <FieldError id={errorId} issue={issue} />
          </div>
        );
      })}
    </fieldset>
  );
}

function issueMap(issues: Issue[], prefix: string): Record<string, Issue> {
  const out: Record<string, Issue> = {};
  for (const i of issues)
    if (i.path.startsWith(`${prefix}.`)) out[i.path.slice(prefix.length + 1)] ??= i;
  return out;
}

/** Issues the form shows nowhere else (a path no input has). */
function GeneralIssues({ issues, shown }: { issues: Issue[]; shown: Set<string> }) {
  const { t } = useTranslation('connectors');
  const rest = issues.filter((i) => !shown.has(i.path));
  if (rest.length === 0) return null;
  return (
    <Alert variant="destructive">
      <AlertDescription>
        {rest.map((i) => (
          <span key={`${i.path}:${i.code}`} className="block">
            {issueText(t, i)}
          </span>
        ))}
      </AlertDescription>
    </Alert>
  );
}

function ProblemAlert({ error, shown }: { error: unknown; shown: Set<string> }) {
  const { t } = useTranslation('connectors');
  if (error === null || error === undefined) return null;
  const issues = issuesOf(error);
  if (issues.length > 0) return <GeneralIssues issues={issues} shown={shown} />;
  return (
    <Alert variant="destructive">
      <AlertDescription>{t(`errors.${problemOf(error)}`)}</AlertDescription>
    </Alert>
  );
}

// ---------- add ----------

function AddDialog({
  types,
  onClose,
  onDone,
}: {
  types: ConnectorType[];
  onClose: () => void;
  onDone: (name: string) => void;
}) {
  const { t } = useTranslation('connectors');
  const client = useQueryClient();
  const base = useId();
  const [id] = useState(() => newId());
  const [connector, setConnector] = useState('');
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [values, setValues] = useState<FormValues>({});
  const [secrets, setSecrets] = useState<Record<string, SecretEdit>>({});
  const [local, setLocal] = useState<Record<string, string>>({});
  const type = types.find((x) => x.key === connector);

  const create = useMutation({
    ...SECRET_MUTATION,
    mutationFn: (input: Parameters<typeof api.connections.create>[0]) =>
      api.connections.create(input),
    onSuccess: () => {
      setSecrets({});
      onDone(name.trim());
    },
    onSettled: () => refreshConnections(client),
  });
  const issues = issuesOf(create.error);
  const at = (path: string) => issues.find((i) => i.path === path);

  function pick(next: string) {
    setConnector(next);
    setValues(emptyValues(types.find((x) => x.key === next)?.settings ?? []));
    setSecrets({});
    setLocal({});
    create.reset();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!type) return;
    const { settings, errors } = settingsFromForm(type.settings, values);
    setLocal(errors);
    if (Object.keys(errors).length > 0) return;
    const given = secretsForCreate(secrets);
    create.mutate({
      id,
      key: key.trim(),
      name: name.trim(),
      connector: type.key,
      settings,
      ...(given !== undefined ? { secrets: given } : {}),
    });
  }

  const settingIssues = issueMap(issues, 'settings');
  const secretIssues = issueMap(issues, 'secrets');
  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent closeLabel={t('common:close')} className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('addTitle')}</DialogTitle>
          <DialogDescription>{t('addDescription')}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4" aria-label={t('addTitle')}>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${base}-type`}>{t('type')}</Label>
            <select
              id={`${base}-type`}
              className={SELECT_CLASS}
              value={connector}
              required
              onChange={(e) => pick(e.target.value)}
            >
              <option value="">{t('typeChoose')}</option>
              {types.map((x) => (
                <option key={x.key} value={x.key}>
                  {t(x.nameKey)}
                </option>
              ))}
            </select>
            <FieldError id={`${base}-type-error`} issue={at('connector')} />
          </div>
          {type ? (
            <>
              <div className="flex flex-col gap-1">
                <Label htmlFor={`${base}-name`}>{t('name')}</Label>
                <Input
                  id={`${base}-name`}
                  required
                  autoComplete="off"
                  value={name}
                  aria-invalid={at('name') !== undefined ? true : undefined}
                  onChange={(e) => setName(e.target.value)}
                />
                <FieldError id={`${base}-name-error`} issue={at('name')} />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor={`${base}-key`}>{t('key')}</Label>
                <Input
                  id={`${base}-key`}
                  required
                  dir="ltr"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  pattern="[a-z][a-z0-9_]{0,39}"
                  aria-describedby={`${base}-key-help`}
                  aria-invalid={at('key') !== undefined ? true : undefined}
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                />
                <p id={`${base}-key-help`} className="text-xs text-muted-foreground">
                  {t('keyHelp')}
                </p>
                <FieldError id={`${base}-key-error`} issue={at('key')} />
              </div>
              {type.settings.map((f) => (
                <SettingInput
                  key={`${type.key}.${f.name}`}
                  field={f}
                  value={values[f.name] ?? (f.type === 'boolean' ? false : '')}
                  issue={local[f.name] ?? settingIssues[f.name]}
                  onChange={(v) => setValues((s) => ({ ...s, [f.name]: v }))}
                />
              ))}
              <SecretInputs
                type={type}
                edits={secrets}
                issues={secretIssues}
                onChange={(n, e) => setSecrets((s) => ({ ...s, [n]: e }))}
              />
            </>
          ) : null}
          <ProblemAlert error={create.error} shown={formPaths(type)} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('cancel')}
            </Button>
            <Button type="submit" disabled={!type || create.isPending}>
              {create.isPending ? t('saving') : t('create')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------- edit ----------

function EditDialog({
  connection,
  type,
  onClose,
  onDone,
}: {
  connection: Connection;
  type: ConnectorType | undefined;
  onClose: () => void;
  onDone: (name: string) => void;
}) {
  const { t } = useTranslation('connectors');
  const client = useQueryClient();
  const base = useId();
  const [name, setName] = useState(connection.name);
  const [status, setStatus] = useState(connection.status);
  const [replace, setReplace] = useState(false);
  const [values, setValues] = useState<FormValues>(() => emptyValues(type?.settings ?? []));
  const [secrets, setSecrets] = useState<Record<string, SecretEdit>>({});
  const [local, setLocal] = useState<Record<string, string>>({});

  const update = useMutation({
    ...SECRET_MUTATION,
    mutationFn: (input: ReturnType<typeof buildUpdate>) => api.connections.update(input),
    onSuccess: () => {
      setSecrets({});
      onDone(name.trim());
    },
    onSettled: () => refreshConnections(client),
  });
  const issues = issuesOf(update.error);
  const at = (path: string) => issues.find((i) => i.path === path);

  const parsed = replace && type ? settingsFromForm(type.settings, values) : undefined;
  const input = buildUpdate(connection, {
    name,
    status,
    secrets,
    ...(parsed ? { settings: parsed.settings } : {}),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (parsed) {
      setLocal(parsed.errors);
      if (Object.keys(parsed.errors).length > 0) return;
    }
    if (hasChanges(input)) update.mutate(input);
  }

  const settingIssues = issueMap(issues, 'settings');
  const secretIssues = issueMap(issues, 'secrets');
  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent closeLabel={t('common:close')} className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('editTitle', { name: connection.name })}</DialogTitle>
          <DialogDescription>{t('editDescription')}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4" aria-label={t('edit')}>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${base}-name`}>{t('name')}</Label>
            <Input
              id={`${base}-name`}
              required
              autoComplete="off"
              value={name}
              aria-invalid={at('name') !== undefined ? true : undefined}
              onChange={(e) => setName(e.target.value)}
            />
            <FieldError id={`${base}-name-error`} issue={at('name')} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${base}-status`}>{t('statusLabel')}</Label>
            <select
              id={`${base}-status`}
              className={SELECT_CLASS}
              value={status}
              onChange={(e) => setStatus(e.target.value === 'disabled' ? 'disabled' : 'active')}
            >
              <option value="active">{t('status.active')}</option>
              <option value="disabled">{t('status.disabled')}</option>
            </select>
          </div>
          {type && type.settings.length > 0 ? (
            <fieldset className="flex flex-col gap-3">
              <legend className="text-sm font-medium">{t('settings')}</legend>
              <div className="flex items-center gap-2">
                <Checkbox
                  id={`${base}-replace`}
                  checked={replace}
                  onCheckedChange={(c) => setReplace(c === true)}
                />
                <Label htmlFor={`${base}-replace`}>{t('replaceSettings')}</Label>
              </div>
              <p className="text-xs text-muted-foreground">{t('replaceSettingsHelp')}</p>
              {replace
                ? type.settings.map((f) => (
                    <SettingInput
                      key={`${type.key}.${f.name}`}
                      field={f}
                      value={values[f.name] ?? (f.type === 'boolean' ? false : '')}
                      issue={local[f.name] ?? settingIssues[f.name]}
                      onChange={(v) => setValues((s) => ({ ...s, [f.name]: v }))}
                    />
                  ))
                : null}
            </fieldset>
          ) : null}
          {type ? (
            <SecretInputs
              type={type}
              state={connection.secrets}
              edits={secrets}
              issues={secretIssues}
              onChange={(n, e) => setSecrets((s) => ({ ...s, [n]: e }))}
            />
          ) : null}
          <ProblemAlert error={update.error} shown={formPaths(type)} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('cancel')}
            </Button>
            <Button type="submit" disabled={update.isPending || !hasChanges(input)}>
              {update.isPending ? t('saving') : t('save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------- recent calls ----------

function CallsSheet({ connection, onClose }: { connection: Connection; onClose: () => void }) {
  const { t, i18n } = useTranslation('connectors');
  const calls = useInfiniteQuery({
    queryKey: [...KEY, 'calls', connection.id],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.connections.calls({ id: connection.id, ...(pageParam ? { cursor: pageParam } : {}) }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const rows = (calls.data?.pages ?? [])
    .flatMap((p) => p.items)
    .map((c) => callRow(c, i18n.language));
  return (
    <Sheet open onOpenChange={(open) => (open ? null : onClose())}>
      <SheetContent
        closeLabel={t('common:close')}
        className="w-full overflow-y-auto sm:max-w-3xl"
        aria-describedby="connection-calls-description"
      >
        <SheetHeader>
          <SheetTitle>{t('callsTitle', { name: connection.name })}</SheetTitle>
          <SheetDescription id="connection-calls-description">
            {t('callsDescription')}
          </SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-3 px-4 pb-4">
          {calls.isError ? (
            <Alert variant="destructive">
              <AlertDescription>{t('callsFailed')}</AlertDescription>
            </Alert>
          ) : null}
          {calls.isPending ? (
            <p className="text-sm text-muted-foreground">{t('callsLoading')}</p>
          ) : null}
          {calls.data && rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('callsEmpty')}</p>
          ) : null}
          {rows.length > 0 ? (
            <Table aria-label={t('calls')}>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('columns.time')}</TableHead>
                  <TableHead>{t('columns.source')}</TableHead>
                  <TableHead>{t('columns.method')}</TableHead>
                  <TableHead>{t('columns.path')}</TableHead>
                  <TableHead>{t('columns.status')}</TableHead>
                  <TableHead>{t('columns.code')}</TableHead>
                  <TableHead>{t('columns.ms')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.id} data-call={r.id}>
                    <TableCell>{r.at}</TableCell>
                    <TableCell>{t(`source.${r.source}`, { defaultValue: r.source })}</TableCell>
                    <TableCell dir="ltr">{r.method}</TableCell>
                    <TableCell dir="ltr" className="break-all">
                      {r.path}
                    </TableCell>
                    <TableCell dir="ltr">{r.status}</TableCell>
                    <TableCell dir="ltr">{r.code}</TableCell>
                    <TableCell dir="ltr">{r.ms}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : null}
          {calls.hasNextPage ? (
            <div>
              <Button
                type="button"
                variant="outline"
                disabled={calls.isFetchingNextPage}
                onClick={() => calls.fetchNextPage()}
              >
                {t('more')}
              </Button>
            </div>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}

// ---------- the page ----------

type Notice =
  | { kind: 'error'; error: unknown }
  | { kind: 'added' | 'saved' | 'removed'; name: string }
  | { kind: 'test'; name: string; result: TestResult }
  | null;

function TestNotice({ name, result }: { name: string; result: TestResult }) {
  const { t } = useTranslation('connectors');
  const ms = result.ms;
  const text = result.ok
    ? result.status !== undefined
      ? t('testOk', { name, status: result.status, ms })
      : t('testOkNoStatus', { name, ms })
    : t('testFailed', { name, code: result.code ?? result.status ?? '', ms });
  return (
    <p role="status" className="text-sm" data-slot="test-result" data-ok={result.ok}>
      {text}
    </p>
  );
}

export function ConnectionsPage() {
  const { t, i18n } = useTranslation('connectors');
  const me = useQuery(meQuery());
  const allowed =
    me.data?.features.includes('connectors.core') === true &&
    me.data.grants['config.edit.workflows'] === true;
  const client = useQueryClient();
  // The shell's page runtime has a query client of its own: the connections and the types are
  // read from the app's client, where the loader put them (no second request; an error it met is
  // drawn as it is).
  const listing = useQuery(
    { ...listQuery(), enabled: allowed, refetchOnMount: false, retryOnMount: false },
    queryClient,
  );
  const typesQuery = useQuery(
    { ...typesOptions(), enabled: allowed, refetchOnMount: false, retryOnMount: false },
    queryClient,
  );
  const [notice, setNotice] = useState<Notice>(null);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Connection | null>(null);
  const [viewing, setViewing] = useState<Connection | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);

  const refresh = () => refreshConnections(client);
  const test = useMutation({
    mutationFn: (c: Connection) => api.connections.test({ id: c.id }),
    onMutate: (c) => setTestingId(c.id),
    onSuccess: (result, c) => setNotice({ kind: 'test', name: c.name, result }),
    onError: (error) => setNotice({ kind: 'error', error }),
    onSettled: () => {
      setTestingId(null);
      return refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (c: Connection) => api.connections.remove({ id: c.id }),
    onSuccess: (_result, c) => setNotice({ kind: 'removed', name: c.name }),
    onError: (error) => setNotice({ kind: 'error', error }),
    onSettled: refresh,
  });

  if (!me.data) return null;
  if (!allowed) return <NotFound />;

  const items = listing.data?.items;
  const editing = editTarget(items, editingId);
  const types = typesQuery.data?.types ?? [];
  const typeOf = (key: string) => types.find((x) => x.key === key);
  const available = types.filter((x) => x.enabled);

  return (
    <section className="flex max-w-6xl flex-col gap-6" aria-labelledby="connections-title">
      <div className="flex flex-col gap-1">
        <h1 id="connections-title" className="text-xl font-semibold">
          {t('title')}
        </h1>
        <p className="text-sm text-muted-foreground">{t('intro')}</p>
      </div>

      {notice?.kind === 'error' ? (
        <Alert variant="destructive">
          <AlertDescription>{t(`errors.${problemOf(notice.error)}`)}</AlertDescription>
        </Alert>
      ) : null}
      {notice?.kind === 'test' ? <TestNotice name={notice.name} result={notice.result} /> : null}
      {notice &&
      (notice.kind === 'added' || notice.kind === 'saved' || notice.kind === 'removed') ? (
        <p role="status" className="text-sm">
          {t(notice.kind, { name: notice.name })}
        </p>
      ) : null}
      {listing.isError || typesQuery.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{t('loadFailed')}</AlertDescription>
        </Alert>
      ) : null}
      {!items && !listing.isError ? (
        <p className="text-sm text-muted-foreground">{t('loading')}</p>
      ) : null}

      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-medium">{t('listHeading')}</h2>
        <Button
          type="button"
          disabled={!typesQuery.data || available.length === 0}
          onClick={() => {
            setNotice(null);
            setAdding(true);
          }}
        >
          {t('add')}
        </Button>
      </div>
      {typesQuery.data && available.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('noTypes')}</p>
      ) : null}

      {items ? (
        items.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('empty')}</p>
        ) : (
          <Table aria-label={t('listHeading')}>
            <TableHeader>
              <TableRow>
                <TableHead>{t('columns.name')}</TableHead>
                <TableHead>{t('columns.key')}</TableHead>
                <TableHead>{t('columns.connector')}</TableHead>
                <TableHead>{t('columns.host')}</TableHead>
                <TableHead>{t('columns.status')}</TableHead>
                <TableHead>{t('columns.secrets')}</TableHead>
                <TableHead>{t('columns.lastTest')}</TableHead>
                <TableHead>{t('columns.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((c) => {
                const kind = typeOf(c.connector);
                const set = c.secrets.filter((s) => s.set).length;
                return (
                  <TableRow key={c.id} data-connection={c.key}>
                    <TableCell>{c.name}</TableCell>
                    <TableCell dir="ltr">{c.key}</TableCell>
                    <TableCell>{kind ? t(kind.nameKey) : c.connector}</TableCell>
                    <TableCell dir="ltr" className="break-all">
                      {c.host}
                    </TableCell>
                    <TableCell data-slot="connection-status" data-status={c.status}>
                      {t(`status.${c.status}`)}
                    </TableCell>
                    <TableCell data-slot="connection-secrets">
                      {c.secrets.length === 0
                        ? '–'
                        : t('secretsSummary', { set, total: c.secrets.length })}
                    </TableCell>
                    <TableCell data-slot="connection-last-test">
                      {c.lastTest === null
                        ? t('lastTestNone')
                        : c.lastTest.ok
                          ? t('lastTestOk', { when: formatWhen(c.lastTest.at, i18n.language) })
                          : t('lastTestFailed', {
                              code: c.lastTest.code ?? '',
                              when: formatWhen(c.lastTest.at, i18n.language),
                            })}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={`${t('edit')}: ${c.name}`}
                          onClick={() => {
                            setNotice(null);
                            setEditingId(c.id);
                          }}
                        >
                          {t('edit')}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={`${t('test')}: ${c.name}`}
                          disabled={testingId !== null}
                          onClick={() => {
                            setNotice(null);
                            test.mutate(c);
                          }}
                        >
                          {testingId === c.id ? t('testing') : t('test')}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={`${t('calls')}: ${c.name}`}
                          onClick={() => setViewing(c)}
                        >
                          {t('calls')}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={`${t('remove')}: ${c.name}`}
                          onClick={() => {
                            setNotice(null);
                            setRemoving(c);
                          }}
                        >
                          {t('remove')}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )
      ) : null}

      {adding ? (
        <AddDialog
          types={available}
          onClose={() => setAdding(false)}
          onDone={(name) => {
            setAdding(false);
            setNotice({ kind: 'added', name });
          }}
        />
      ) : null}
      {editing ? (
        <EditDialog
          key={editing.id}
          connection={editing}
          type={typeOf(editing.connector)}
          onClose={() => setEditingId(null)}
          onDone={(name) => {
            setEditingId(null);
            setNotice({ kind: 'saved', name });
          }}
        />
      ) : null}
      {viewing ? <CallsSheet connection={viewing} onClose={() => setViewing(null)} /> : null}

      <Dialog open={removing !== null} onOpenChange={(open) => (open ? null : setRemoving(null))}>
        <DialogContent closeLabel={t('common:close')}>
          <DialogHeader>
            <DialogTitle>{t('removeTitle', { name: removing?.name })}</DialogTitle>
            <DialogDescription>{t('removeText')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRemoving(null)}>
              {t('cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                if (!removing) return;
                remove.mutate(removing);
                setRemoving(null);
              }}
            >
              {t('remove')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
