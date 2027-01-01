// The one form of every operation (design part 60, 4.3 and 4.9), drawn from the description of its
// args with `SettingField`, in a `Dialog`, on a phone as the whole screen. `OperationForm` knows no
// run: it is given args, the names to ask, starting values and problems, and answers with values.
// `askForm` below it is what the runtime gives a run as `parts.form`. A chunk of its own, loaded with
// its first use.
//
// What was typed stays for as long as the form is open: a refusal comes as `problems`, and the fields
// are never given their values again.
import { useNamespacesOf, useTranslation } from '@erp/i18n';
import type { CatalogueField } from '@erp/module-registry/catalogue';
import { currencyDigits } from '@erp/money';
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
  Label,
} from '@erp/ui';
import {
  draftOf,
  valueOf as readValue,
  SettingField,
  type SettingFieldTexts,
  type SettingProblem,
} from '@erp/ui/setting-field';
import { type FormEvent, type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import { type OwnCache, onClientLeft, onRuntimeCacheCleared } from '../data/cache.ts';
import type { FormRefusal, RunParts } from '../data/modules-run.ts';
import { WINDOW_CLASS } from './window-class.ts';

type Values = Readonly<Record<string, unknown>>;
type Args = Readonly<Record<string, CatalogueField>>;

/** True when `value` has the shape of the field, so that the field shows all of it. */
function fits(field: CatalogueField['field'], value: unknown): boolean {
  const isRecord = (one: unknown): one is Record<string, unknown> =>
    typeof one === 'object' && one !== null && !Array.isArray(one);
  switch (field.kind) {
    case 'nullable':
      return value === null || fits(field.inner, value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'text':
      // A line of one line drops a break without a word.
      return typeof value === 'string' && (field.multiline || !/[\r\n]/.test(value));
    case 'number':
      return Number.isFinite(value);
    case 'duration':
      return Number.isSafeInteger(value);
    case 'time':
      return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
    case 'choice': {
      const isOption = (one: unknown) => field.options.some((option) => option.value === one);
      return field.multiple ? Array.isArray(value) && value.every(isOption) : isOption(value);
    }
    case 'list':
      return Array.isArray(value) && value.every((one) => fits(field.item, one));
    case 'object':
      return (
        isRecord(value) &&
        Object.keys(value).every((key) => field.properties.some((p) => p.name === key)) &&
        field.properties.every((p) =>
          value[p.name] === undefined ? p.field.kind === 'nullable' : fits(p.field, value[p.name]),
        )
      );
    case 'money':
      return (
        isRecord(value) &&
        Number.isSafeInteger(value.amount) &&
        typeof value.currency === 'string' &&
        /^[A-Z]{3}$/.test(value.currency) &&
        (field.currencies === null || field.currencies.includes(value.currency))
      );
  }
}

/** The texts of the fields: those of the module settings, no second set. */
function useFieldTexts(): { texts: SettingFieldTexts; lang: string } {
  const { t, i18n } = useTranslation('shell');
  const at = (key: string) => t(`moduleSettings.field.${key}`);
  return {
    lang: i18n.language,
    texts: {
      label: (key) => t(key),
      problem: (code) => t(`moduleSettings.problems.${code}`),
      add: (item) => t('moduleSettings.field.add', { item }),
      remove: (n) => t('moduleSettings.field.remove', { n }),
      moveUp: (n) => t('moduleSettings.field.moveUp', { n }),
      moveDown: (n) => t('moduleSettings.field.moveDown', { n }),
      entry: (n) => t('moduleSettings.field.entry', { n }),
      emptyList: at('emptyList'),
      currency: at('currency'),
      amount: at('amount'),
      on: at('on'),
      off: at('off'),
      unit: at('unit'),
      seconds: at('seconds'),
      minutes: at('minutes'),
      hours: at('hours'),
      days: at('days'),
    },
  };
}

const CONTROL = ':is(input, textarea, button, [tabindex]):not([disabled], [tabindex="-1"])';

export interface OperationFormProps {
  /** The operation's label, which is the title and the button, and its help text. */
  labelKey: string;
  helpKey?: string | undefined;
  args: Args;
  /** The args that are asked, in the order they are drawn. */
  names: readonly string[];
  /** The starting values; those of args that are not asked are handed back as they are. */
  values: Values;
  /** What was refused of what was sent: a new object for each refusal. */
  problems?: FormRefusal | undefined;
  /** What was sent is under way: nothing is sent again, and the form does not close. */
  busy: boolean;
  onSubmit(values: Values): void;
  /** The person leaves the form. */
  onClose(): void;
  onCloseAutoFocus?: ((event: Event) => void) | undefined;
}

export function OperationForm(props: OperationFormProps) {
  const { args, names, values, problems, busy, labelKey, helpKey } = props;
  const { t } = useTranslation();
  const { texts, lang } = useFieldTexts();
  const needed = useMemo(
    () => [args, { labelKey, helpKey }, { textKey: 'shell:x' }, { textKey: 'modules:x' }],
    [args, labelKey, helpKey],
  );
  const ready = useNamespacesOf(needed);
  const uid = useId();

  /** What the fields have read of what was typed, by arg. */
  const typed = useRef(new Map<string, unknown>());
  /** The args whose typed text cannot be read; their fields say so themselves. */
  const unreadable = useRef(new Set<string>());
  const dirty = useRef(false);
  const sent = useRef(false);
  /** What could not be read of a value that nobody typed. */
  const [unread, setUnread] = useState<Readonly<Record<string, SettingProblem[]>>>({});
  const [refusal, setRefusal] = useState(problems);
  const [seen, setSeen] = useState(problems);
  if (problems !== seen) {
    setSeen(problems);
    setRefusal(problems);
  }
  const [asking, setAsking] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  /**
   * Where the person is in the form. Noted as it happens: a press outside has already taken the focus
   * from the page when the question about leaving opens.
   */
  const place = useRef<HTMLElement | null>(null);

  /** To the first of the args that was refused. */
  const [focusAt, setFocusAt] = useState<{ name: string } | null>(null);
  useEffect(() => {
    if (!focusAt) return;
    const field = [...(form.current?.querySelectorAll<HTMLElement>('[data-arg]') ?? [])].find(
      (one) => one.dataset.arg === focusAt.name,
    );
    const target =
      field?.querySelector<HTMLElement>(`${CONTROL}[aria-invalid="true"]`) ??
      field?.querySelector<HTMLElement>(CONTROL);
    target?.focus();
  }, [focusAt]);
  useEffect(() => {
    sent.current = false;
    const first = names.find((name) => problems && Object.hasOwn(problems.args, name));
    if (first !== undefined) setFocusAt({ name: first });
  }, [problems, names]);

  const changed = (name: string) => {
    dirty.current = true;
    setUnread(({ [name]: _, ...rest }) => rest);
    setRefusal((now) => {
      if (!now || !Object.hasOwn(now.args, name)) return now;
      const { [name]: _, ...rest } = now.args;
      return { ...now, args: rest };
    });
  };

  const close = () => {
    if (busy) return;
    if (!dirty.current) return props.onClose();
    setAsking(true);
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    if (busy || sent.current) return;
    const answer: Record<string, unknown> = { ...values };
    const failed: Record<string, SettingProblem[]> = {};
    for (const name of names) {
      const { field } = args[name] as CatalogueField;
      if (typed.current.has(name)) {
        answer[name] = typed.current.get(name);
        continue;
      }
      const start = Object.hasOwn(values, name) ? values[name] : undefined;
      const read = readValue(field, draftOf(field, start, currencyDigits), currencyDigits);
      if (read.ok) answer[name] = read.value;
      else failed[name] = read.problems;
    }
    // A field whose text cannot be read says so already; nothing of it is taken for its value.
    for (const name of unreadable.current) delete failed[name];
    const first = names.find((n) => unreadable.current.has(n) || Object.hasOwn(failed, n));
    setUnread(failed);
    setRefusal(undefined);
    if (first !== undefined) {
      setFocusAt({ name: first });
      return;
    }
    sent.current = true;
    // The fields are closed while it is sent, and the focus must not be lost with them.
    button.current?.focus();
    props.onSubmit(answer);
  };

  if (!ready) return null;
  const help = helpKey === undefined ? undefined : t(helpKey);
  return (
    <>
      <Dialog open onOpenChange={(open) => (open ? undefined : close())}>
        <DialogContent
          closeLabel={t('common:close')}
          showCloseButton={!busy}
          className={WINDOW_CLASS}
          data-slot="operation-form"
          {...(help === undefined ? { 'aria-describedby': undefined } : {})}
          onCloseAutoFocus={props.onCloseAutoFocus}
          onFocus={(event) => {
            if (event.currentTarget.contains(event.target)) place.current = event.target;
          }}
        >
          <DialogHeader>
            <DialogTitle>{t(labelKey)}</DialogTitle>
            {help === undefined ? null : <DialogDescription>{help}</DialogDescription>}
          </DialogHeader>
          <form ref={form} noValidate onSubmit={submit} className="flex min-w-0 flex-col gap-4">
            {names.map((name) => {
              const arg = args[name] as CatalogueField;
              const id = `${uid}${name}`;
              const said = refusal && Object.hasOwn(refusal.args, name) && refusal.args[name];
              const own = said
                ? [{ path: [], code: 'invalid_value' }]
                : Object.hasOwn(unread, name)
                  ? unread[name]
                  : undefined;
              return (
                <fieldset
                  key={name}
                  data-arg={name}
                  className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0"
                  aria-labelledby={`${id}-label`}
                  aria-describedby={arg.helpKey === undefined ? undefined : `${id}-help`}
                >
                  <Label id={`${id}-label`} htmlFor={id}>
                    {t(arg.labelKey)}
                  </Label>
                  {arg.helpKey === undefined ? null : (
                    <p id={`${id}-help`} className="m-0 text-sm text-muted-foreground">
                      {t(arg.helpKey)}
                    </p>
                  )}
                  <SettingField
                    id={id}
                    field={arg.field}
                    value={Object.hasOwn(values, name) ? values[name] : undefined}
                    disabled={busy}
                    {...(own ? { problems: own } : {})}
                    texts={said ? { ...texts, problem: () => said } : texts}
                    lang={lang}
                    currencyDigits={currencyDigits}
                    onChange={(value) => {
                      typed.current.set(name, value);
                      changed(name);
                    }}
                    onShapeChange={(found) => {
                      if (found.length === 0) unreadable.current.delete(name);
                      else unreadable.current.add(name);
                      changed(name);
                    }}
                  />
                </fieldset>
              );
            })}
            {refusal && refusal.other.length > 0 ? (
              <Alert variant="destructive">
                <AlertDescription>
                  {refusal.other.map((text) => (
                    <p key={text} className="m-0">
                      {text}
                    </p>
                  ))}
                </AlertDescription>
              </Alert>
            ) : null}
            <output className="sr-only">{busy ? t('modules:form.sending') : ''}</output>
            <DialogFooter>
              <Button
                ref={button}
                type="submit"
                aria-disabled={busy || undefined}
                className="aria-disabled:opacity-50 max-md:min-h-11"
              >
                {busy ? t('modules:form.sending') : t(labelKey)}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent
          closeLabel={t('common:close')}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            place.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('modules:form.leaveTitle')}</DialogTitle>
            <DialogDescription>{t('modules:form.leaveText')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAsking(false)}>
              {t('modules:form.keep')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                setAsking(false);
                props.onClose();
              }}
            >
              {t('modules:form.leave')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Calls `gone` once the form is no longer drawn, after its window has given the focus back. */
function Watched({ gone, children }: { gone(): void; children: ReactNode }) {
  const drawn = useRef(false);
  const told = useRef(gone);
  told.current = gone;
  useEffect(() => {
    drawn.current = true;
    return () => {
      drawn.current = false;
      // A timer, so that it comes after the one with which the window gives the focus back.
      setTimeout(() => {
        if (!drawn.current) told.current();
      }, 0);
    };
  }, []);
  return children;
}

/** The forms that are open, each by the place it is drawn in: one for a person at a time. */
const forms = new Map<(window: ReactNode) => void, { own: OwnCache; drop(): void }>();
/** Counts the forms: each is drawn anew, so that none begins with what was typed in the one before. */
let count = 0;
onClientLeft(() => {
  for (const { own, drop } of [...forms.values()]) if (!own.mine()) drop();
});
// At sign-out: what was typed goes with the caches.
onRuntimeCacheCleared(() => {
  for (const { drop } of [...forms.values()]) drop();
});

/**
 * `parts.form` of a run: draws the form with `show` for the person of `own` and answers what was
 * sent, or null when they leave it. It stays until the run says that it is over. A value that does not
 * fit its field would be sent unseen, so nothing is asked then.
 */
export function askForm(
  { entry, names, values, link }: Parameters<NonNullable<RunParts['form']>>[0],
  own: OwnCache,
  show: (window: ReactNode) => void,
  onCloseAutoFocus: (event: Event) => void,
): Promise<Values | null> {
  const unfit = Object.keys(values).find(
    (name) =>
      values[name] !== undefined && !fits((entry.args[name] as CatalogueField).field, values[name]),
  );
  // Names the arg and never the value.
  if (unfit !== undefined) throw new Error(`the value of "${unfit}" does not fit its field`);
  if (!own.mine() || forms.has(show)) return Promise.resolve(null);

  let answer: (values: Values | null) => void = () => {};
  let gone: () => void = () => {};
  let problems: FormRefusal | undefined;
  let busy = false;
  let closed: Promise<void> | undefined;
  const nth = ++count;

  const settle = (given: Values | null) => {
    const to = answer;
    answer = () => {};
    to(given);
  };
  const next = () =>
    new Promise<Values | null>((resolve) => {
      answer = resolve;
    });
  const close = () => {
    closed ??= new Promise<void>((resolve) => {
      forms.delete(show);
      // The second way is for a form that is not drawn any more, so that no run waits for it.
      const late = setTimeout(resolve, 200);
      gone = () => {
        clearTimeout(late);
        resolve();
      };
      show(null);
    });
    return closed;
  };
  const leave = () => settle(null);
  const draw = () =>
    show(
      <Watched
        key={nth}
        gone={() => {
          // Taken away with what it was drawn in: nobody can be told a refusal there any more.
          if (!closed) {
            closed = Promise.resolve();
            forms.delete(show);
          }
          settle(null);
          gone();
        }}
      >
        <OperationForm
          labelKey={entry.labelKey}
          helpKey={entry.helpKey}
          args={entry.args}
          names={names}
          values={values}
          problems={problems}
          busy={busy}
          onSubmit={(given) => {
            busy = true;
            draw();
            settle(given);
          }}
          onClose={leave}
          onCloseAutoFocus={onCloseAutoFocus}
        />
      </Watched>,
    );

  forms.set(show, {
    own,
    drop: () => {
      leave();
      void close();
    },
  });
  link.stays = {
    refused(refusal) {
      if (closed) return Promise.resolve(null);
      problems = refusal;
      busy = false;
      const given = next();
      draw();
      return given;
    },
    close,
  };
  const first = next();
  draw();
  return first;
}
