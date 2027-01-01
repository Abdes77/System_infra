// The one question before an operation runs (design part 60, 4.1, 4.3 and section 5): what will happen,
// to whom, and with which values. All of it comes from the declaration of the operation, from what is
// sent and from what is read here for it. Nothing comes from the page, whose author may not be the one
// who presses: neither the label of its button nor what an event or a variable says. `askQuestion` below
// is what the runtime gives a run as `parts.question`. A chunk of its own, loaded with its first use.
import {
  FieldValue,
  formatMoney,
  type ModuleRow,
  useBlockRuntime,
  useModuleRow,
  type ViewInfo,
} from '@erp/blocks';
import { text as pickText, useNamespacesOf, useTranslation } from '@erp/i18n';
import type { CatalogueField } from '@erp/module-registry/catalogue';
import { currencyDigits } from '@erp/money';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
} from '@erp/ui';
import { draftOf } from '@erp/ui/setting-field';
import { useQuery } from '@tanstack/react-query';
import {
  Fragment,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { type OwnCache, onClientLeft, onRuntimeCacheCleared } from '../data/cache.ts';
import type { RuntimeApi } from '../data/index.ts';
import { ME_KEY } from '../data/keys.ts';
import type { PersonRights } from '../data/modules-operations.ts';
import type { RunParts } from '../data/modules-run.ts';
import { askFor } from '../data/own.ts';
import { useRuntime } from './context.tsx';
import { Watched } from './Watched.tsx';
import { WINDOW_CLASS } from './window-class.ts';

type Values = Readonly<Record<string, unknown>>;
type Field = CatalogueField['field'];
type T = (key: string, values?: Record<string, string>) => string;
type Asked = Parameters<NonNullable<RunParts['question']>>[0];

// ---------- texts that somebody else wrote ----------

/** The most of one value that is shown, so that a long one pushes nothing out of sight. */
const SHOWN = 200;
/** Characters that turn the direction of what follows: an address could be made to read as another. */
const TURNS = /[\u202a-\u202e\u2066-\u2069]/g;

const shownOf = (value: string): string => {
  const characters = Array.from(value.slice(0, 2 * SHOWN + 2));
  const cut = characters.length > SHOWN ? `${characters.slice(0, SHOWN).join('')}…` : value;
  return cut.replace(TURNS, '\ufffd');
};

/** True for a text in which there is nothing to see. */
const isBlank = (value: string): boolean =>
  /^[\s\p{Cc}\p{Default_Ignorable_Code_Point}\u2800]*$/u.test(value);

/** What is left of a name for the eye: two that are alike in this look the same. */
const looks = (value: string): string =>
  value
    .normalize('NFKC')
    .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Whether a person can type the text from seeing it. */
const isTypable = (value: string): boolean =>
  Array.from(value).length <= SHOWN && !/\p{C}|[^\S ]/u.test(value);

function Foreign({ children }: { children: string }) {
  return <bdi className="wrap-anywhere">{shownOf(children)}</bdi>;
}

/**
 * A text of the catalog with `parts` in the place of its values. They are put in after the text is made,
 * so nothing in a name is read as a part of the text.
 */
function Words({
  textKey,
  parts,
}: {
  textKey: string;
  parts: Readonly<Record<string, ReactNode>>;
}) {
  const { t } = useTranslation();
  const names = Object.keys(parts);
  const marks = Object.fromEntries(names.map((name, at) => [name, `\ue000${at}\ue001`]));
  // Every second piece is the number of a part.
  const pieces = t(textKey, marks).split(/\ue000(\d+)\ue001/);
  return pieces.map((piece, at) => (
    <Fragment key={at}>{at % 2 === 0 ? piece : parts[names[Number(piece)] as string]}</Fragment>
  ));
}

// ---------- the values ----------

/** One value, or one entry of a value that holds several. */
interface Line {
  /** The names of the properties it stands in. */
  readonly of: readonly string[];
  readonly text: string;
}

/** How a value is shown that no field describes. */
const TEXT: Field = {
  kind: 'text',
  format: 'plain',
  multiline: true,
  minLength: 0,
  maxLength: 0,
};

/** Every digit of it: what is shown is what is sent. */
const digits = (value: number, lang: string): string =>
  new Intl.NumberFormat(lang, { maximumFractionDigits: 20 }).format(value);

/**
 * What a value says, each entry of it for itself. One that does not have the shape of its field is
 * shown as it is: it is sent as it is, too.
 */
function linesOf(field: Field, value: unknown, t: T, lang: string, of: string[] = []): Line[] {
  const line = (text: string): Line[] => [
    { of, text: isBlank(text) ? t('modules:question.blank') : text },
  ];
  const within = (inner: Field, one: unknown, name?: string) =>
    linesOf(inner, one, t, lang, name === undefined ? of : [...of, name]);
  const isRecord = typeof value === 'object' && value !== null && !Array.isArray(value);
  const raw = () => line(typeof value === 'string' ? value : (JSON.stringify(value) ?? ''));

  switch (field.kind) {
    case 'nullable':
      return value === null ? line(t(field.nullLabelKey)) : within(field.inner, value);
    case 'boolean':
      if (typeof value !== 'boolean') return raw();
      return line(t(value ? 'records:field.yes' : 'records:field.no'));
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return raw();
      const unit = field.unitKey === null ? '' : ` ${t(field.unitKey)}`;
      return line(`${digits(value, lang)}${unit}`);
    }
    case 'choice': {
      const labelOf = (one: unknown): Line[] => {
        const option = field.options.find((known) => known.value === one);
        return option ? line(t(option.labelKey)) : within(TEXT, one);
      };
      if (!Array.isArray(value)) return labelOf(value);
      return value.length === 0 ? line('') : value.flatMap(labelOf);
    }
    case 'list':
      if (!Array.isArray(value)) return raw();
      return value.length === 0 ? line('') : value.flatMap((one) => within(field.item, one));
    case 'object': {
      if (!isRecord) return raw();
      const known = field.properties.filter(({ name }) => Object.hasOwn(value, name));
      const others = Object.entries(value).filter(
        ([name]) => !known.some((property) => property.name === name),
      );
      const lines = [
        ...known.flatMap(({ name, labelKey, field: inner }) => {
          const one = (value as Values)[name];
          return one === undefined ? [] : within(inner, one, t(labelKey));
        }),
        ...others.flatMap(([name, one]) => (one === undefined ? [] : within(TEXT, one, name))),
      ];
      return lines.length === 0 ? line('') : lines;
    }
    case 'money': {
      const { amount, currency } = (isRecord ? value : {}) as Values;
      const isMoney =
        Number.isSafeInteger(amount) &&
        typeof currency === 'string' &&
        /^[A-Z]{3}$/.test(currency) &&
        Object.keys(value as object).length === 2;
      return isMoney ? line(formatMoney({ amount: amount as number, currency }, lang)) : raw();
    }
    case 'duration': {
      if (!Number.isSafeInteger(value)) return raw();
      const { amount, unit } = draftOf(field, value, currencyDigits) as Record<string, string>;
      return line(`${amount} ${t(`shell:moduleSettings.field.${unit}`)}`);
    }
    default:
      return raw();
  }
}

// ---------- who or what an id is ----------

/** What is known of the thing an id belongs to. */
interface Known {
  /** What it is called; absent when nothing is, or nobody could say. */
  readonly name?: string | undefined;
  /** Beside the name of a person, who chose it: the address, else the id, which nobody chooses. */
  readonly sure?: string | undefined;
  /** What stands for all this: it is an id, which nobody needs to type. */
  readonly id: string;
  readonly isUnread?: boolean;
  readonly isLoading?: boolean;
}

/** The tenant API as far as this question asks it; a client may have no `members`. */
type AskedApi = RuntimeApi & {
  readonly members?: {
    list(): Promise<{
      readonly members: readonly { readonly userId: string; readonly email: string }[];
      readonly invitations: readonly { readonly id: string; readonly email: string }[];
    }>;
  };
};

/** User ids in one `people.list`, `PEOPLE_IDS_MAX` of the contract. */
const IDS_MAX = 100;

const idsIn = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [value]).filter(
    (one): one is string => typeof one === 'string' && one !== '',
  );

/** Read once, for this question alone, and forgotten with it: it says what is true now. */
const ONCE = {
  gcTime: 0,
  staleTime: Number.POSITIVE_INFINITY,
  retry: false,
  refetchInterval: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
  // Without a connection it fails at once; else the question would wait for one.
  networkMode: 'always',
} as const;

/**
 * Names the ids in the args that say what theirs belong to. `titled`: an arg that has its name from
 * the title of its row; of a person the address is read all the same.
 */
function useKnown({ entry, values }: Asked, own: OwnCache, nth: number, titled?: string) {
  const { config } = useRuntime('OperationQuestion');
  const api = useRuntime('OperationQuestion').api as AskedApi;
  const { i18n } = useTranslation();
  const ask = askFor(own);
  const idsOf = (thing: CatalogueField['names']) => [
    ...new Set(
      Object.entries(entry.args).flatMap(([name, { names }]) =>
        names === thing && name !== titled && Object.hasOwn(values, name)
          ? idsIn(values[name])
          : [],
      ),
    ),
  ];
  const personIds = idsOf('person');
  const isPersonTitled = titled !== undefined && entry.args[titled]?.names === 'person';
  const grants = own.getQueryData<PersonRights>(ME_KEY)?.grants;
  const mayList = grants?.manageMembers === true && api.members !== undefined;

  const people = useQuery({
    ...ONCE,
    queryKey: ['operationQuestion', nth, 'people'],
    enabled: personIds.length > 0,
    queryFn: async () => {
      const names = new Map<string, string>();
      for (let from = 0; from < personIds.length; from += IDS_MAX) {
        const ids = personIds.slice(from, from + IDS_MAX);
        const answer = await ask(async () => api.people?.list({ ids }));
        if (!answer) throw new Error('this client reads no people');
        for (const { id, name } of answer.people) names.set(id, name);
      }
      return names;
    },
  });
  const members = useQuery({
    ...ONCE,
    queryKey: ['operationQuestion', nth, 'members'],
    enabled: mayList && (isPersonTitled || personIds.length > 0 || idsOf('invitation').length > 0),
    queryFn: async () => {
      const answer = await ask(async () => api.members?.list());
      if (!answer) throw new Error('this client reads no members');
      return {
        person: new Map(answer.members.map(({ userId, email }) => [userId, email])),
        invitation: new Map(answer.invitations.map(({ id, email }) => [id, email])),
      };
    },
  });

  return (thing: NonNullable<CatalogueField['names']>, id: string, title?: string): Known => {
    const unread: Known = { id, isUnread: true };
    if (thing === 'role') {
      const nameOf = ({ name }: (typeof config.roles)[number]) => pickText(name, i18n.language);
      const role = config.roles.find((one) => one.id === id);
      const name = role && nameOf(role);
      if (!name || isBlank(name)) return unread;
      // Two roles may bear one name, or two that look the same; then the id tells which.
      const isAlone = config.roles.filter((one) => looks(nameOf(one)) === looks(name)).length === 1;
      return { id, name, sure: isAlone ? undefined : id };
    }
    // Who may not read the members is told no address, and nothing is waited for.
    if (members.isLoading || (thing === 'person' && title === undefined && people.isLoading)) {
      return { id, isLoading: true };
    }
    const address = members.data?.[thing].get(id);
    const email = address === undefined || isBlank(address) ? undefined : address;
    if (thing === 'invitation') return email === undefined ? unread : { id, name: email };
    const name = title ?? people.data?.get(id);
    if (name === undefined) return unread;
    return isBlank(name) ? { id, name: email } : { id, name, sure: email ?? id };
  };
}

/** The title of the row the operation runs on: only of that very row, by the view it came from. */
function titleOf(row: ModuleRow | undefined, view: ViewInfo | null, id: unknown) {
  if (!row || !view || typeof id !== 'string' || row.id !== id) return undefined;
  const value = row.values[view.title];
  return typeof value === 'string' &&
    ['text', 'longText', 'email', 'phone', 'url'].includes(view.columns[view.title]?.type ?? '') &&
    !isBlank(value)
    ? value
    : undefined;
}

function KnownThing({ known: { id, name, sure, isUnread, isLoading } }: { known: Known }) {
  if (isLoading) return '…';
  if (isUnread) {
    return <Words textKey="modules:question.unread" parts={{ id: <Foreign>{id}</Foreign> }} />;
  }
  if (name === undefined || sure === undefined) return <Foreign>{name ?? id}</Foreign>;
  const parts = { name: <Foreign>{name}</Foreign>, sure: <Foreign>{sure}</Foreign> };
  return <Words textKey="modules:question.beside" parts={parts} />;
}

// ---------- the preview ----------

interface Preview {
  readonly drawn: ReactNode;
  /** The button waits for it. */
  readonly waits?: string;
}

/** The row of `confirm.preview` for these args, or why there is none. */
function usePreview(name: string | undefined, values: Values): Preview {
  const { t, i18n } = useTranslation();
  const { modules } = useBlockRuntime('OperationQuestion');
  const query = useMemo(() => (name ? { view: name, params: values } : null), [name, values]);
  const { status, row, hidden, refetch } = useModuleRow(query);
  const view = name ? (modules?.view(name) ?? null) : null;
  const isReady = useNamespacesOf(view);
  if (!name) return { drawn: null };
  if (status === 'pending' || (view && !isReady)) {
    return { drawn: null, waits: 'modules:question.waitPreview' };
  }
  if (status === 'error') {
    return {
      waits: 'modules:question.previewFailed',
      drawn: (
        <Button type="button" variant="outline" className="self-start" onClick={refetch}>
          {t('modules:run.tryAgain')}
        </Button>
      ),
    };
  }
  if (!view || !row) {
    return { drawn: <p className="m-0 text-sm">{t('modules:question.noPreview')}</p> };
  }
  const columns = Object.entries(view.columns).filter(([column]) => !hidden.includes(column));
  return {
    drawn: (
      <section aria-label={t(view.labelKey)} className="flex min-w-0 flex-col gap-2">
        <h3 className="m-0 text-sm font-semibold">{t(view.labelKey)}</h3>
        <dl data-slot="operation-preview" className={ROWS}>
          {columns.map(([column, { type, labelKey, options }]) => {
            const value = row.values[column];
            const field = {
              id: column,
              key: column,
              type,
              ...(options && {
                options: options.map((option) => ({
                  id: option.value,
                  label: { [i18n.language]: t(option.labelKey) },
                })),
              }),
            };
            const shown = typeof value === 'string' ? shownOf(value) : value;
            return (
              <Row key={column} label={t(labelKey)}>
                <bdi className="wrap-anywhere">
                  <FieldValue field={field} value={shown} converted={false} />
                </bdi>
              </Row>
            );
          })}
        </dl>
      </section>
    ),
  };
}

// ---------- the window ----------

const ROWS = 'm-0 flex min-w-0 flex-col gap-3';

function Row({ name, label, help, children }: RowProps) {
  return (
    <div data-arg={name} className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="m-0 min-w-0 text-sm font-medium text-foreground">{children}</dd>
      {help === undefined ? null : <dd className="m-0 text-xs text-muted-foreground">{help}</dd>}
    </div>
  );
}
interface RowProps {
  name?: string;
  label: string;
  help?: string | undefined;
  children: ReactNode;
}

/** One after the other, each for itself. */
function Several({ each }: { each: readonly ReactNode[] }) {
  if (each.length === 1) return each[0];
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0">
      {each.map((child, at) => (
        <li key={at}>{child}</li>
      ))}
    </ul>
  );
}

/** A key held down since the press on the page comes again: that is no answer. */
const noRepeat = (event: KeyboardEvent) => {
  if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault();
};

/** Nobody reads the question in less: a key pressed before that was meant for the page. */
const UNREAD_MS = 500;

interface QuestionProps {
  asked: Asked;
  own: OwnCache;
  nth: number;
  onAnswer(isSure: boolean): void;
  onCloseAutoFocus(event: Event): void;
}

function OperationQuestion({ asked, own, nth, onAnswer, onCloseAutoFocus }: QuestionProps) {
  const { entry, values, row } = asked;
  const { args, confirm, labelKey } = entry;
  const { t: translate, i18n } = useTranslation();
  const t: T = (key, parts) => translate(key, parts ?? {});
  const { modules } = useBlockRuntime('OperationQuestion');
  const needed = useMemo(
    () => [args, confirm, { labelKey, textKey: 'modules:x' }, { textKey: 'shell:x' }],
    [args, confirm, labelKey],
  );
  const ready = useNamespacesOf(needed);
  const uid = useId();
  const cancel = useRef<HTMLButtonElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [typed, setTyped] = useState('');
  /** Since when all of it can be read. */
  const readableAt = useRef<number | undefined>(undefined);

  const idArg = entry.row?.idArg;
  const idOfRow = idArg !== undefined && Object.hasOwn(values, idArg) ? values[idArg] : undefined;
  // Decided once: the name does not change under the eyes of who reads it.
  const [title] = useState(() =>
    titleOf(row, asked.view === undefined ? null : (modules?.view(asked.view) ?? null), idOfRow),
  );
  const known = useKnown(asked, own, nth, title === undefined ? undefined : idArg);
  const preview = usePreview(confirm?.preview, values);

  if (!ready) return null;

  /** Everything that is sent, each thing in it by its name where it has one. */
  const sent = Object.entries(args).flatMap(([name, arg]) => {
    const value = Object.hasOwn(values, name) ? values[name] : undefined;
    if (value === undefined) return [];
    const lines = (one: unknown, field = arg.field) =>
      linesOf(field, one, t, i18n.language).map(({ of, text }) => (
        <Fragment key={text}>
          {of.map((label, at) => (
            <Fragment key={at}>
              <Foreign>{label}</Foreign>
              {': '}
            </Fragment>
          ))}
          <Foreign>{text}</Foreign>
        </Fragment>
      ));
    let things: Known[] = [];
    let drawn: ReactNode[];
    if (name === idArg && title !== undefined) {
      const id = value as string;
      // A person chose the name, and a colleague may bear it, too.
      things = [
        arg.names === 'person' ? known('person', id, title) : { id, name: title, sure: id },
      ];
      drawn = things.map((thing) => <KnownThing key={thing.id} known={thing} />);
    } else if (arg.names && value !== null && !(Array.isArray(value) && value.length === 0)) {
      const thing = arg.names;
      drawn = (Array.isArray(value) ? value : [value]).flatMap((one) => {
        // No id: shown as it is.
        if (typeof one !== 'string' || one === '') return lines(one, TEXT);
        const found = known(thing, one);
        things.push(found);
        return [<KnownThing key={one} known={found} />];
      });
    } else {
      drawn = lines(value);
    }
    return [{ name, arg, things, drawn }];
  });

  const ofRow = sent.find(({ name }) => name === idArg);
  const named = ofRow?.things.length === 1 ? ofRow.things[0] : undefined;
  const who = !ofRow ? null : title !== undefined && ofRow.arg.names !== 'person' ? (
    <Foreign>{title}</Foreign>
  ) : named ? (
    <KnownThing known={named} />
  ) : (
    <Words
      textKey="modules:question.labelled"
      parts={{ label: t(ofRow.arg.labelKey), value: <Several each={ofRow.drawn} /> }}
    />
  );

  const label = t(labelKey);
  const nameToType = named?.name?.trim();
  const toType = nameToType && isTypable(nameToType) ? nameToType : label.trim();
  const isTyped = !confirm?.typed || typed.trim().normalize('NFC') === toType.normalize('NFC');
  const isReading = sent.some(({ things }) => things.some(({ isLoading }) => isLoading));
  /** Why the button does not work yet. */
  const waits = isReading
    ? 'modules:question.waitNames'
    : (preview.waits ?? (isTyped ? undefined : 'modules:question.typeFirst'));

  const isDanger = confirm?.tone === 'danger';
  if (isReading || preview.waits !== undefined) readableAt.current = undefined;
  else readableAt.current ??= performance.now();
  const answer = (event: MouseEvent) => {
    if (waits !== undefined) return;
    // No answer either: the second click of a double click on the page's button, and a key (a click
    // without a count) pressed twice in the page, as in a form that runs this once it is saved.
    const isOfPage =
      event.detail === 0
        ? performance.now() - (readableAt.current ?? Number.POSITIVE_INFINITY) < UNREAD_MS
        : event.detail > 1;
    if (!isOfPage) onAnswer(true);
  };
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onAnswer(false))}>
      <DialogContent
        closeLabel={t('common:close')}
        className={WINDOW_CLASS}
        data-slot="operation-question"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          // Without scrolling: what is asked stands at the top.
          (isDanger ? cancel : button).current?.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DialogHeader>
          <DialogTitle className="leading-snug wrap-anywhere">
            {confirm ? <Words textKey={confirm.titleKey} parts={{ name: who }} /> : label}
          </DialogTitle>
        </DialogHeader>
        {/* All of it describes the window, so that a screen reader says the values, too. */}
        <DialogDescription asChild>
          <div className="flex min-w-0 flex-col gap-4">
            <p className="m-0 text-foreground wrap-anywhere">
              <Words
                textKey={
                  confirm?.textKey ?? (who ? 'modules:question.text' : 'modules:question.plain')
                }
                parts={{ name: who }}
              />
            </p>
            {sent.length === 0 ? null : (
              <dl data-slot="operation-values" className={ROWS}>
                {sent.map(({ name, arg, drawn }) => (
                  <Row
                    key={name}
                    name={name}
                    label={t(arg.labelKey)}
                    help={arg.helpKey === undefined ? undefined : t(arg.helpKey)}
                  >
                    <Several each={drawn} />
                  </Row>
                ))}
              </dl>
            )}
          </div>
        </DialogDescription>
        {preview.drawn}
        {confirm?.typed && !isReading ? (
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor={`${uid}-typed`} className="block leading-snug wrap-anywhere">
              <Words
                textKey="modules:question.type"
                // Two spaces in a row are seen as two: they have to be typed.
                parts={{ name: <bdi className="whitespace-pre-wrap">{toType}</bdi> }}
              />
            </Label>
            <Input
              id={`${uid}-typed`}
              value={typed}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              onChange={(event) => setTyped(event.target.value)}
            />
          </div>
        ) : null}
        <p id={`${uid}-waits`} role="status" className="m-0 text-sm text-muted-foreground">
          {waits === undefined ? '' : t(waits)}
        </p>
        <DialogFooter>
          <Button
            ref={cancel}
            type="button"
            variant="outline"
            className="max-md:min-h-11"
            onClick={() => onAnswer(false)}
          >
            {t('common:cancel')}
          </Button>
          <Button
            ref={button}
            type="button"
            variant={isDanger ? 'destructive' : 'default'}
            aria-disabled={waits !== undefined || undefined}
            aria-describedby={`${uid}-waits`}
            className="aria-disabled:opacity-50 max-md:min-h-11"
            onKeyDown={noRepeat}
            onClick={answer}
          >
            {label}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------- asking ----------

/** The questions that stand, each by the place it is drawn in: one for a person at a time. */
const questions = new Map<(window: ReactNode) => void, { own: OwnCache; drop(): void }>();
/** Counts the questions: none begins with what was typed or read for the one before. */
let count = 0;
onClientLeft(() => {
  for (const { own, drop } of [...questions.values()]) if (!own.mine()) drop();
});
onRuntimeCacheCleared(() => {
  for (const { drop } of [...questions.values()]) drop();
});

/**
 * `parts.question` of a run: draws the question with `show` for the person of `own`, and answers once
 * the window is gone and the focus is back. Everything but a press of the operation's button is a no,
 * as is a second question while one stands.
 */
export function askQuestion(
  asked: Asked,
  own: OwnCache,
  show: (window: ReactNode) => void,
  onCloseAutoFocus: (event: Event) => void,
): Promise<boolean> {
  if (!own.mine() || questions.has(show)) return Promise.resolve(false);
  const nth = ++count;
  // Over a form the focus goes back into it, and not to what opened the form.
  const place = document.activeElement;
  const inForm =
    place instanceof HTMLElement && place.closest('[data-slot="operation-form"]') ? place : null;
  return new Promise((resolve) => {
    let isSure = false;
    let late: ReturnType<typeof setTimeout> | undefined;
    const gone = () => {
      clearTimeout(late);
      if (questions.get(show) === standing) questions.delete(show);
      resolve(isSure);
    };
    const answer = (given: boolean) => {
      if (late !== undefined) return;
      isSure = given;
      // For a question that is not drawn any more, so that no run waits for it.
      late = setTimeout(gone, 200);
      show(null);
    };
    const standing = { own, drop: () => answer(false) };
    questions.set(show, standing);
    show(
      <Watched key={nth} gone={gone}>
        <OperationQuestion
          asked={asked}
          own={own}
          nth={nth}
          onAnswer={answer}
          onCloseAutoFocus={(event) => {
            if (!inForm?.isConnected) return onCloseAutoFocus(event);
            event.preventDefault();
            inForm.focus();
          }}
        />
      </Watched>,
    );
  });
}
