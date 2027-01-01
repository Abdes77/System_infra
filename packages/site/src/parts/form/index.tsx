// A form: name, e-mail or telephone, and a message. The same part draws the page that answers a
// sending without script: what was typed once more, the errors, the refusal, the thanks.
import type { ReactNode } from 'react';
import { z } from 'zod';
import type { Text } from '../../doc.ts';
import { textField } from '../../fields.ts';
import { definePart, type PartRenderInput } from '../../part.ts';
import { cleanText } from '../../render/clean.ts';
import { CatalogText, Link, SectionTitle, shownText, T } from '../../render/kit.tsx';
import type { SiteTextKey } from '../../text.ts';
import { currentProfile } from '../profile.ts';
import { choicesOf, type FormQuestion, questionSchema } from './questions.ts';
import { css } from './style.ts';
import {
  ERROR_WORDS,
  FIELD_WORDS,
  FORM_EITHER,
  FORM_ERROR_CODES,
  FORM_FIELDS,
  FORM_HIDDEN,
  FORM_LIMITS,
  FORM_REQUIRED,
  type FormErrorCode,
  type FormField,
  QUESTION_FIELDS,
  QUESTION_LIMITS,
  type QuestionField,
} from './texts.ts';

export type FormContent = {
  title: Text;
  intro: Text | null;
  /** Whether there is a field for a message. */
  message: boolean;
  /** The company's own, at most 8: the fields `q1` to `q8` in this order. */
  questions: FormQuestion[];
  button: Text;
  /** What the person reads once the form is sent; null: words of our catalog. */
  thanks: Text | null;
};

type Shape = { message: boolean; questions?: readonly FormQuestion[] };

const isQuestion = (field: FormField): field is QuestionField =>
  (QUESTION_FIELDS as readonly string[]).includes(field);

/** The question behind a field; none for the fields of every form. */
export const questionOf = (content: Shape, field: FormField): FormQuestion | undefined =>
  isQuestion(field) ? content.questions?.[QUESTION_FIELDS.indexOf(field)] : undefined;

/** The fields the form of a section has; the server takes no other. */
export const formFieldsOf = (content: Shape): readonly FormField[] =>
  FORM_FIELDS.filter((field) => {
    if (isQuestion(field)) return questionOf(content, field) !== undefined;
    return field !== 'message' || content.message;
  });

/** The longest value of a field of this form, in UTF-16 units. */
export const formLimit = (content: Shape, field: FormField): number =>
  isQuestion(field)
    ? QUESTION_LIMITS[questionOf(content, field)?.kind ?? 'text']
    : FORM_LIMITS[field];

/** The name of a `FormAnswer` in the data of its section. */
export const FORM_ANSWER = 'form.answer';

/**
 * What the page says that answers a sending; only the server gives it, and never to a page that
 * others may get too, since it holds the words of a person.
 */
export interface FormAnswer {
  /**
   * `confirm`: the same once more, to be sent with a press on the button. `errors`: the same with
   * the errors beside the fields. `too_many`: refused for now. `no_answer`: nobody knows whether
   * it arrived, and loading the page again sends the same once more. `sent`: the thanks.
   */
  state: 'confirm' | 'errors' | 'too_many' | 'no_answer' | 'sent';
  /** What was typed, as it was typed. */
  values?: { readonly [F in FormField]?: string | undefined } | undefined;
  /** Of several for one field the first is shown. */
  errors?: readonly { field: FormField; code: FormErrorCode }[] | undefined;
  ticket?: string | null | undefined;
  /** Where the form stands that was sent; without it the place of this page. */
  place?: { versionId: string; pageKey: string; sectionId: string } | null | undefined;
  /** The address the form was first sent from. */
  from?: string | null | undefined;
}

const answerSchema: z.ZodType<FormAnswer> = z.object({
  state: z.enum(['confirm', 'errors', 'too_many', 'no_answer', 'sent']),
  values: z.partialRecord(z.enum(FORM_FIELDS), z.string()).optional(),
  errors: z
    .array(z.object({ field: z.enum(FORM_FIELDS), code: z.enum(FORM_ERROR_CODES) }))
    .optional(),
  ticket: z.string().nullish(),
  place: z.object({ versionId: z.string(), pageKey: z.string(), sectionId: z.string() }).nullish(),
  from: z.string().nullish(),
});

/** Null when there is none or it does not fit: then the page has the ordinary form. */
function answerOf(data: Readonly<Record<string, unknown>>): FormAnswer | null {
  const read = answerSchema.safeParse(data[FORM_ANSWER]);
  return read.success ? read.data : null;
}

/**
 * Whether the site takes what is sent. The server says its mode on every page it makes; where a
 * document is drawn without a server (the examples, a measurement) there is none.
 */
const takesSendings = (mode: unknown): boolean =>
  mode === undefined || mode === 'open' || mode === 'presentation';

type Input = PartRenderInput<FormContent>;

/** How else the company is reached: as the site says, or newer. */
function Ways({ input }: { input: Input }): ReactNode {
  const { legal } = input.site;
  const now = currentProfile(input.data);
  const ways: [SiteTextKey, string, string | null][] = [
    ['contact.phone', 'tel:', legal.phone && (now.phone ?? legal.phone)],
    ['contact.email', 'mailto:', legal.email && (now.email ?? legal.email)],
  ];
  const shown = ways.filter(([, , value]) => value);
  if (shown.length === 0) return null;
  return (
    <dl className="ways">
      {shown.map(([name, scheme, value]) => (
        <div key={name}>
          <dt>
            <CatalogText input={input} name={name} />
          </dt>
          <dd>
            <Link input={input} to={`${scheme}${value}`}>
              <bdi dir="ltr">{value}</bdi>
            </Link>
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Head({ input }: { input: Input }): ReactNode {
  const { title, intro } = input.content;
  return (
    <div className="words">
      <SectionTitle input={input} text={title} />
      {shownText(input, intro) && (
        <p className="lead">
          <T input={input} text={intro} />
        </p>
      )}
    </div>
  );
}

const Notice = ({ input, name }: { input: Input; name: SiteTextKey }): ReactNode => (
  <p className="notice on-surface">
    <CatalogText input={input} name={name} />
  </p>
);

/** `hidden`: nobody sees or hears them until a script shows them in place of the form. */
const Thanks = ({ input, hidden }: { input: Input; hidden?: boolean }): ReactNode => (
  <p className="notice thanks on-surface" role="status" hidden={hidden}>
    {shownText(input, input.content.thanks) ? (
      <T input={input} text={input.content.thanks} />
    ) : (
      <CatalogText input={input} name="form.sent" />
    )}
  </p>
);

const Back = ({ input }: { input: Input }): ReactNode => (
  <p>
    <a className="back" href={input.base.page(input.page.key, input.language)}>
      <CatalogText input={input} name="form.back" />
    </a>
  </p>
);

const ErrorText = (props: { input: Input; field: FormField; code: FormErrorCode }): ReactNode => (
  <CatalogText
    input={props.input}
    name={ERROR_WORDS[props.code]}
    values={{ max: formLimit(props.input.content, props.field) }}
  />
);

/** The names of the sections begin with `s-`, so a field never has the id of one. */
const idOf = (input: Input, field: string): string => `f-${input.sectionId}-${field}`;

type PersonField = Exclude<FormField, QuestionField>;

const LOOKS: Readonly<
  Record<Exclude<PersonField, 'message'>, { type: string; dir?: 'ltr'; autoComplete: string }>
> = {
  name: { type: 'text', autoComplete: 'name' },
  email: { type: 'email', dir: 'ltr', autoComplete: 'email' },
  phone: { type: 'tel', dir: 'ltr', autoComplete: 'tel' },
};

/** What the label of a field says. */
function labelOf(input: Input, field: FormField): ReactNode {
  if (!isQuestion(field)) return <CatalogText input={input} name={FIELD_WORDS[field]} />;
  const label = questionOf(input.content, field)?.label;
  if (shownText(input, label)) return <T input={input} text={label} />;
  return <CatalogText input={input} name="form.question" />;
}

/** The codes a script may have to show beside a field: those the server can give for it. */
function codesOf(content: FormContent, field: FormField): FormErrorCode[] {
  const kind = questionOf(content, field)?.kind;
  const needed = FORM_REQUIRED.includes(field) || questionOf(content, field)?.required === true;
  const own: FormErrorCode[] =
    kind === 'choice' || kind === 'yesNo'
      ? ['bad_choice']
      : kind === 'date'
        ? ['bad_date']
        : ['too_long', 'bad_text'];
  if (needed) own.push('required');
  if (field === FORM_EITHER[0]) own.push('one_of_two');
  if (field === 'email') own.push('bad_email');
  if (field === 'phone') own.push('bad_phone');
  return own;
}

type ControlProps = {
  id: string;
  name: FormField;
  required: boolean;
  defaultValue: string | undefined;
  'aria-invalid'?: true;
  'aria-describedby'?: string;
};

function Control(props: { input: Input; common: ControlProps }): ReactNode {
  const { input, common } = props;
  const question = questionOf(input.content, common.name);
  if (question === undefined) {
    // No `autoComplete="off"`: a browser that goes back to the form would show it without this text.
    if (common.name === 'message') return <textarea {...common} rows={6} />;
    return <input {...common} {...LOOKS[common.name as keyof typeof LOOKS]} />;
  }
  switch (question.kind) {
    case 'text':
      return <input {...common} type="text" />;
    case 'longText':
      return <textarea {...common} rows={4} />;
    case 'date':
      return <input {...common} type="date" dir="ltr" />;
    default: {
      const { defaultValue, ...rest } = common;
      const fallback = input.site.languages[0] ?? input.language;
      return (
        <select {...rest} defaultValue={defaultValue ?? ''}>
          <option value="">
            <CatalogText input={input} name="form.choose" />
          </option>
          {question.kind === 'yesNo' ? (
            <>
              <option value="yes">
                <CatalogText input={input} name="form.yes" />
              </option>
              <option value="no">
                <CatalogText input={input} name="form.no" />
              </option>
            </>
          ) : (
            choicesOf(question.options, input.language, fallback).map(({ key, words }) => (
              <option key={key} value={key}>
                {words}
              </option>
            ))
          )}
        </select>
      );
    }
  }
}

/** `waiting`: the script of the page may show an error here, so each one stands there unseen. */
function Field(props: {
  input: Input;
  field: FormField;
  value: string;
  error: FormErrorCode | undefined;
  waiting: boolean;
}): ReactNode {
  const { input, field, value, error, waiting } = props;
  const id = idOf(input, field);
  const label = labelOf(input, field);
  const needed =
    FORM_REQUIRED.includes(field) || questionOf(input.content, field)?.required === true;
  const common: ControlProps = {
    id,
    name: field,
    required: needed,
    defaultValue: value === '' ? undefined : value,
    ...(error === undefined
      ? {}
      : { 'aria-invalid': true as const, 'aria-describedby': `${id}-error` }),
  };
  return (
    <div>
      <label htmlFor={id}>
        {needed || FORM_EITHER.includes(field) ? (
          label
        ) : (
          <CatalogText input={input} name="form.optional" values={{ label }} />
        )}
      </label>
      <Control input={input} common={common} />
      {error !== undefined && (
        <p className="wrong" id={`${id}-error`}>
          <ErrorText input={input} field={field} code={error} />
        </p>
      )}
      {waiting && (
        <p className="wrong" id={`${id}-error`} hidden>
          {codesOf(input.content, field).map((code) => (
            <span key={code} data-code={code} hidden>
              <ErrorText input={input} field={field} code={code} />
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

/** What the script may say after a sending, by the name it asks for it with. */
const NOTES: readonly [string, SiteTextKey][] = [
  ['too_many', 'form.wait'],
  ['closed', 'form.closed'],
  ['failed', 'form.failed'],
  ['no_answer', 'form.noAnswer'],
];

const Notes = ({ input }: { input: Input }): ReactNode =>
  NOTES.map(([note, name]) => (
    <p key={note} className="notice on-surface" data-note={note} role="alert" tabIndex={-1} hidden>
      <CatalogText input={input} name={name} />
    </p>
  ));

const Hidden = ({ name, value }: { name: string; value: string | null | undefined }): ReactNode =>
  value === null || value === undefined ? null : (
    <input type="hidden" name={name} value={cleanText(value)} />
  );

/** Everything between `<form>` and `</form>`; `idle`: nothing of it can be used or sent. */
function Fields(props: {
  input: Input;
  answer: FormAnswer | null;
  errors: ReadonlyMap<FormField, FormErrorCode>;
  idle: boolean;
}): ReactNode {
  const { input, answer, errors, idle } = props;
  const { base, content, page, sectionId, site } = input;
  const waiting = answer === null && !idle;
  const field = (name: FormField) => (
    <Field
      key={name}
      input={input}
      field={name}
      value={cleanText(answer?.values?.[name])}
      error={errors.get(name)}
      waiting={waiting}
    />
  );
  const place = answer?.place ?? {
    versionId: base.version,
    pageKey: page.key,
    sectionId,
  };
  const trap = idOf(input, 'more');
  const inner = (
    <>
      <Hidden name={FORM_HIDDEN.version} value={place.versionId} />
      <Hidden name={FORM_HIDDEN.page} value={place.pageKey} />
      <Hidden name={FORM_HIDDEN.section} value={place.sectionId} />
      <Hidden name={FORM_HIDDEN.ticket} value={answer?.ticket} />
      <Hidden name={FORM_HIDDEN.from} value={answer?.from} />
      <div className="more">
        <label htmlFor={trap}>
          <CatalogText input={input} name="form.trap" />
        </label>
        <input id={trap} name={FORM_HIDDEN.trap} type="text" tabIndex={-1} autoComplete="off" />
      </div>
      {field('name')}
      <fieldset>
        <legend>
          <CatalogText input={input} name="form.either" />
        </legend>
        <div className="both">{FORM_EITHER.map(field)}</div>
      </fieldset>
      {formFieldsOf(content).filter(isQuestion).map(field)}
      {content.message && field('message')}
      <div className="send">
        <button className="action" type="submit">
          {shownText(input, content.button) ? (
            <T input={input} text={content.button} />
          ) : (
            <CatalogText input={input} name="form.send" />
          )}
        </button>
        {site.privacy && (
          <a className="privacy" href={base.page(site.privacy, input.language)}>
            <CatalogText input={input} name="frame.privacy" />
          </a>
        )}
      </div>
      {waiting && <Notes input={input} />}
    </>
  );
  return idle ? (
    <fieldset className="fields" disabled>
      {inner}
    </fieldset>
  ) : (
    <div className="fields">{inner}</div>
  );
}

/** What is wrong, above the form; each line leads to its field, the first to the first wrong one. */
function Summary(props: {
  input: Input;
  errors: ReadonlyMap<FormField, FormErrorCode>;
}): ReactNode {
  const { input, errors } = props;
  return (
    <div className="notice on-surface">
      <p>
        <CatalogText input={input} name="form.errors" />
      </p>
      <ul>
        {[...errors].map(([field, code]) => (
          <li key={field}>
            <a href={`#${idOf(input, field)}`}>
              <span>
                {labelOf(input, field)}
                {': '}
                <ErrorText input={input} field={field} code={code} />
              </span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The errors of the fields this form has, in the order of the fields. */
function errorsOf(content: FormContent, answer: FormAnswer | null) {
  const errors = new Map<FormField, FormErrorCode>();
  if (answer?.state !== 'errors') return errors;
  for (const field of formFieldsOf(content)) {
    const found = answer.errors?.find((error) => error.field === field);
    if (found) errors.set(field, found.code);
  }
  return errors;
}

export const form = definePart<FormContent>({
  key: 'form',
  feature: 'sites.forms',
  entitlement: null,
  variants: ['simple', 'card'],
  schema: z.strictObject({
    title: textField(120),
    intro: textField(300).nullable(),
    message: z.boolean(),
    questions: z.array(questionSchema).max(QUESTION_FIELDS.length),
    button: textField(60),
    thanks: textField(300).nullable(),
  }),
  // Not the mode of the site nor `FORM_ANSWER`: no loader gives them, and a page whose parts name a
  // loader that is not there is never kept.
  data: ['profile.current'],
  script: 'form',
  css,
  render(input) {
    const { base, content, data } = input;
    const answer = answerOf(data);
    if (!takesSendings(data['site.mode'])) {
      return (
        <>
          <Head input={input} />
          <Notice input={input} name="form.closed" />
          <Ways input={input} />
          {answer !== null && <Back input={input} />}
        </>
      );
    }
    if (answer?.state === 'sent') {
      return (
        <>
          <Thanks input={input} />
          <Back input={input} />
        </>
      );
    }
    if (answer?.state === 'too_many' || answer?.state === 'no_answer') {
      return (
        <>
          <Head input={input} />
          <Notice
            input={input}
            name={answer.state === 'too_many' ? 'form.tooMany' : 'form.reload'}
          />
          <Ways input={input} />
        </>
      );
    }
    const errors = errorsOf(content, answer);
    // Without the id of a version the server could not find the form again.
    const idle = base.preview || (answer?.place?.versionId ?? base.version) === null;
    return (
      <>
        <Head input={input} />
        {idle && <Notice input={input} name="form.preview" />}
        {errors.size > 0 && <Summary input={input} errors={errors} />}
        {answer !== null && errors.size === 0 && <Notice input={input} name="form.confirm" />}
        <form
          method="post"
          action={idle ? undefined : base.own('form')}
          className={input.variant === 'card' ? 'on-surface' : undefined}
        >
          <Fields input={input} answer={answer} errors={errors} idle={idle} />
        </form>
        {answer === null && <Thanks input={input} hidden />}
      </>
    );
  },
});
