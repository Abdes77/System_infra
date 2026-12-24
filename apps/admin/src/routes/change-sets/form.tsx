// The form of a new change set (QU19.6): a name and one list of operations, pasted as JSON or built
// one at a time. It draws what it is handed and asks nothing. `checkForm` finds what is wrong before
// anything is sent, `serverErrors` puts the server's refusal at its operation.
import { newId } from '@erp/db/id';
import { useTranslation } from '@erp/i18n';
import { Button, Input, Textarea } from '@erp/ui';
import { useEffect, useRef } from 'react';
import { Field, FormDrawer, issueKeys } from '../../views/page-parts';
import {
  type Builder,
  type BuilderField,
  buildOp,
  KINDS,
  NAME_MAX,
  OP_TYPES,
  OPS_MAX,
  type Op,
  parsePasted,
} from './ops';
import { OpList } from './parts';

export interface FormValues {
  name: string;
  items: { uid: string; op: Op }[];
  paste: string;
  builder: Builder;
}

export const formDefaults = (): FormValues => ({
  name: '',
  items: [],
  paste: '',
  builder: { op: 'add', kind: 'field', key: '', id: '', newId: newId(), body: '' },
});

/** A refusal as catalog keys that `t()` tries in turn, and what it takes. */
export interface Refusal {
  keys: string[];
  values?: Record<string, unknown>;
}
/** By `name`, `paste`, `key`, `id`, `body`, `ops` and `op:<uid>`. */
export type FormErrors = Record<string, Refusal>;

const own = (code: string, values?: Record<string, unknown>): Refusal => ({
  keys: [`changeSets.form.issue.${code}`, `pageParts.issue.${code}`, 'pageParts.issue.unknown'],
  ...(values ? { values } : {}),
});

/** The fields that the builder draws for each operation. */
const DRAWN: Record<Builder['op'], readonly BuilderField[]> = {
  add: ['key', 'body'],
  update: ['id', 'body'],
  remove: ['id'],
};

/**
 * The field with something typed that is not yet in the list: it would be left out silently. Only
 * a field that is drawn: nobody could clear one that the chosen operation does not show.
 */
const notAdded = ({ paste, builder }: FormValues): 'paste' | BuilderField | null =>
  paste.trim() !== ''
    ? 'paste'
    : (DRAWN[builder.op].find((field) => builder[field].trim() !== '') ?? null);

export function checkForm(values: FormValues): FormErrors {
  const errors: FormErrors = {};
  const name = values.name.trim();
  if (name === '') errors.name = own('required');
  else if (name.length > NAME_MAX) errors.name = own('too_long');
  const left = notAdded(values);
  if (left) errors[left] = own('not_added');
  else if (values.items.length === 0) errors.ops = own('no_ops');
  return errors;
}

export const formInput = (values: FormValues) => ({
  name: values.name.trim(),
  ops: values.items.map((item) => item.op),
});

/** The issues of a `VALIDATION` answer; `sent` is the list that was refused, in its order. */
export function serverErrors(
  issues: readonly { path: string; code: string }[],
  sent: FormValues['items'],
): FormErrors {
  const errors: FormErrors = {};
  for (const { path, code } of issues) {
    const uid = sent[Number(/^ops\.(\d+)(\.|$)/.exec(path)?.[1] ?? Number.NaN)]?.uid;
    const at = uid ? `op:${uid}` : path === 'name' ? 'name' : path === 'ops' ? 'ops' : null;
    if (at) errors[at] ??= { keys: issueKeys('changeSets', code, uid ? 'op' : at) };
  }
  return errors;
}

export interface ChangeSetFormProps {
  open: boolean;
  values: FormValues;
  errors: FormErrors;
  /** `fields` are the errors that a change makes outdated; `raised` the ones it brings. */
  onChange: (
    patch: (values: FormValues) => Partial<FormValues>,
    fields: readonly string[],
    raised?: FormErrors,
  ) => void;
  /** Why the whole form was refused, in words. */
  problem: string | null;
  busy: boolean;
  dirty: boolean;
  onSubmit: () => void;
  onClose: () => void;
}

const SELECT =
  'h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function ChangeSetForm(props: ChangeSetFormProps) {
  const { t } = useTranslation('admin');
  const { values, errors, onChange } = props;
  const { builder } = values;
  const say = (id: string): string | undefined => {
    const refusal = errors[id];
    return refusal ? t(refusal.keys, { max: NAME_MAX, ...refusal.values }) : undefined;
  };
  const build = (patch: Partial<Builder>, ...fields: BuilderField[]) =>
    onChange((now) => ({ builder: { ...now.builder, ...patch } }), fields);

  const addPasted = () => {
    const parsed = parsePasted(values.paste, values.items.length);
    if ('ops' in parsed) {
      onChange(
        (now) => ({
          items: [...now.items, ...parsed.ops.map((op) => ({ uid: newId(), op }))],
          paste: '',
        }),
        ['paste', 'ops'],
      );
      return;
    }
    const refusal =
      parsed.problem === 'shape'
        ? own(parsed.at === '' ? 'shape_whole' : 'shape', { number: parsed.number, at: parsed.at })
        : parsed.problem === 'restore'
          ? own('restore', { number: parsed.number })
          : own(parsed.problem, { max: OPS_MAX });
    onChange(() => ({}), [], { paste: refusal });
  };

  const addBuilt = () => {
    if (values.items.length >= OPS_MAX) {
      onChange(() => ({}), [], { body: own('too_many', { max: OPS_MAX }) });
      return;
    }
    const built = buildOp(builder);
    if ('op' in built) {
      onChange(
        (now) => ({
          items: [...now.items, { uid: newId(), op: built.op }],
          builder: { ...now.builder, key: '', id: '', body: '', newId: newId() },
        }),
        ['key', 'id', 'body', 'ops'],
      );
      return;
    }
    const refusal =
      built.problem === 'shape'
        ? own(built.at === '' ? 'wrong' : 'wrong_at', { at: built.at })
        : own(built.problem);
    onChange(() => ({}), ['key', 'id', 'body'], { [built.field]: refusal });
  };

  // A moved or removed row would lose the focus: it goes to the same button, or to the next row's.
  const list = useRef<HTMLDivElement>(null);
  const refocus = useRef<{ uid: string | null; act: string } | null>(null);
  useEffect(() => {
    const wanted = refocus.current;
    if (!wanted) return;
    refocus.current = null;
    const target =
      wanted.uid === null
        ? document.getElementById('change-set-paste')
        : list.current?.querySelector<HTMLElement>(
            `[data-op="${wanted.uid}"] [data-act="${wanted.act}"]`,
          );
    target?.focus();
  }, [values.items]);

  const edit = {
    move: (uid: string, by: -1 | 1) => {
      refocus.current = { uid, act: by < 0 ? 'up' : 'down' };
      onChange((now) => {
        const items = [...now.items];
        const from = items.findIndex((item) => item.uid === uid);
        const [moved] = items.splice(from, 1);
        if (moved) items.splice(from + by, 0, moved);
        return { items };
      }, []);
    },
    remove: (uid: string) => {
      const at = values.items.findIndex((item) => item.uid === uid);
      const next = values.items[at + 1] ?? values.items[at - 1];
      refocus.current = { uid: next?.uid ?? null, act: 'remove' };
      onChange(
        (now) => ({ items: now.items.filter((item) => item.uid !== uid) }),
        [`op:${uid}`, 'ops', 'paste'],
      );
    },
  };

  const textInput = (id: 'key' | 'id', label: string) => (
    <Field id={`change-set-${id}`} label={label} required error={say(id)}>
      {(control) => (
        <Input
          {...control}
          value={builder[id]}
          onChange={(e) => build({ [id]: e.target.value }, id)}
          // Enter adds the operation; it does not send the whole form.
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            addBuilt();
          }}
        />
      )}
    </Field>
  );

  const opsError = say('ops');
  return (
    <FormDrawer
      open={props.open}
      title={t('changeSets.new')}
      onSubmit={props.onSubmit}
      onClose={props.onClose}
      dirty={props.dirty}
      busy={props.busy}
      problem={props.problem}
    >
      <p className="m-0 text-sm font-semibold">{t('changeSets.form.nothingChanges')}</p>
      <Field id="change-set-name" label={t('changeSets.form.name')} required error={say('name')}>
        {(control) => (
          <Input
            {...control}
            value={values.name}
            onChange={(e) => onChange(() => ({ name: e.target.value }), ['name'])}
          />
        )}
      </Field>

      <Field
        id="change-set-paste"
        label={t('changeSets.form.paste')}
        help={t('changeSets.form.pasteHelp')}
        error={say('paste')}
      >
        {(control) => (
          <Textarea
            {...control}
            rows={4}
            spellCheck={false}
            value={values.paste}
            onChange={(e) => onChange(() => ({ paste: e.target.value }), ['paste'])}
          />
        )}
      </Field>
      <Button type="button" variant="outline" className="self-start" onClick={addPasted}>
        {t('changeSets.form.addPasted')}
      </Button>

      <fieldset className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
        <legend className="mb-1.5 p-0 text-sm font-semibold">{t('changeSets.form.build')}</legend>
        <Field id="change-set-op" label={t('changeSets.form.op')}>
          {(control) => (
            <select
              {...control}
              className={SELECT}
              value={builder.op}
              onChange={(e) => {
                const op = OP_TYPES.find((known) => known === e.target.value);
                if (op) build({ op }, 'key', 'id', 'body');
              }}
            >
              {OP_TYPES.map((op) => (
                <option key={op} value={op}>
                  {t(`changeSets.opType.${op}`)}
                </option>
              ))}
            </select>
          )}
        </Field>
        {builder.op === 'add' ? (
          <>
            <Field id="change-set-kind" label={t('changeSets.form.kind')}>
              {(control) => (
                <select
                  {...control}
                  className={SELECT}
                  value={builder.kind}
                  onChange={(e) => {
                    const kind = KINDS.find((known) => known === e.target.value);
                    if (kind) build({ kind }, 'body');
                  }}
                >
                  {KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {t(`changeSets.kind.${kind}`)}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            {textInput('key', t('changeSets.form.key'))}
            <p data-slot="new-id" className="m-0 text-[13px] break-all text-muted-foreground">
              {t('changeSets.form.newId', { id: builder.newId })}
            </p>
          </>
        ) : (
          textInput('id', t('changeSets.form.id'))
        )}
        {builder.op === 'add' || builder.op === 'update' ? (
          <Field
            id="change-set-body"
            label={t('changeSets.form.body')}
            required
            help={t('changeSets.form.bodyHelp')}
            error={say('body')}
          >
            {(control) => (
              <Textarea
                {...control}
                rows={4}
                spellCheck={false}
                value={builder.body}
                onChange={(e) => build({ body: e.target.value }, 'body')}
              />
            )}
          </Field>
        ) : // A refusal that stands at the body while there is no body field.
        say('body') ? (
          <p role="alert" className="m-0 text-[13px] text-destructive">
            {say('body')}
          </p>
        ) : null}
        <Button type="button" variant="outline" className="self-start" onClick={addBuilt}>
          {t('changeSets.form.addBuilt')}
        </Button>
      </fieldset>

      <div ref={list} className="flex min-w-0 flex-col gap-2">
        <p role="status" className="m-0 text-sm font-semibold">
          {t('changeSets.ops.count', { count: values.items.length })}
        </p>
        {opsError ? (
          <p
            role="alert"
            data-invalid="true"
            tabIndex={-1}
            className="m-0 text-sm text-destructive"
          >
            {opsError}
          </p>
        ) : null}
        <OpList
          items={values.items.map((item) => ({ ...item, refused: say(`op:${item.uid}`) }))}
          edit={edit}
        />
      </div>
    </FormDrawer>
  );
}
