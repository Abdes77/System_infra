// "Report this site" as a visitor sees it (autobuild/SPEC.md Q45.1205, step TWS12S07a): the link in
// the footer of every website, and the page `/_s/report` in each of its states. The page has the
// style of the site and our words, and works without script: what is wrong stands at its field, the
// first wrong one has the focus, and what was typed is never lost. Whatever a stranger typed is text
// that React escapes; nothing of it becomes markup or an address. What decides which state is shown
// is report.ts.
import { createHash } from 'node:crypto';
import type { SiteReportReason } from '@erp/db';
import { dirOf, type SiteBase, type SiteDoc, siteCss, siteText } from '@erp/site';
import type { ReactElement, ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DOOR_FIELDS, type TicketPlace } from './door/index.ts';
import { contentPolicy } from './headers.ts';

export const REPORT_PATH = '/_s/report';

/** The place a ticket of a report names beside the version and the page. */
export const REPORT_SECTION = 'report';

/** The most characters of a report and of an e-mail address, as `platform.site_reports` has them. */
export const REPORT_TEXT_MAX = 2_000;
export const REPORT_EMAIL_MAX = 254;

type Key = Parameters<typeof siteText>[0];

/** The words of each reason, in the order they are offered. */
const REASONS = {
  false_identity: 'report.reasonIdentity',
  asks_for_secrets: 'report.reasonSecrets',
  fraud: 'report.reasonFraud',
  illegal: 'report.reasonIllegal',
  harmful: 'report.reasonHarmful',
  copied: 'report.reasonCopied',
  other: 'report.reasonOther',
} as const satisfies Record<SiteReportReason, Key>;
export const REPORT_REASONS = Object.keys(REASONS) as readonly SiteReportReason[];

/**
 * The address of the page; `versionId` for the version behind a private link, never its token. Both
 * are a stranger's words when the site could not be read, so neither adds a field to the address.
 */
export const reportAddress = (language: string, versionId: string | null): string =>
  `${REPORT_PATH}?lang=${encodeURIComponent(language)}${versionId === null ? '' : `&version=${encodeURIComponent(versionId)}`}`;

/** The link in the footer of a page that is shown with `base`. */
export function reportLink(language: string, base: SiteBase): ReactElement {
  const { text, lang } = siteText('report.link', language);
  return (
    <p className="links">
      <a
        href={reportAddress(language, base.preview ? base.version : null)}
        rel="nofollow"
        {...(lang === null ? {} : { lang, dir: 'ltr' })}
      >
        {text}
      </a>
    </p>
  );
}

/** What was typed, as it was typed. */
export interface Typed {
  reason: string;
  text: string;
  email: string;
}
export const NOTHING: Typed = { reason: '', text: '', email: '' };

/** What is wrong at a field. */
export interface ReportErrors {
  reason?: 'missing';
  text?: 'missing' | 'too_long';
  email?: 'bad';
}

/** What stands above the form or the question: why nothing came of it, or what is asked. */
export type ReportNotice =
  | 'again'
  | 'repeat'
  | 'too_many'
  | 'unavailable'
  | 'refused'
  | 'too_large';

export type ReportState =
  | { kind: 'form'; typed: Typed; errors?: ReportErrors; notice?: ReportNotice }
  | { kind: 'confirm'; typed: Typed; ticket: string; notice?: ReportNotice }
  | { kind: 'thanks' };

export interface ReportView {
  /** The language that was asked for, one of the site. */
  language: string;
  host: string;
  /** Null: the site could not be read, and the page has the plain look. */
  doc: SiteDoc | null;
  /** The version when the report is made from a private link. */
  linked: string | null;
  /** Null: nothing can be sent from here. */
  place: TicketPlace | null;
  /** The way back to the page the visitor came from; a private link is not known here. */
  back: string | null;
  state: ReportState;
}

// Colours only in the pairs of `SITE_COLOR_PAIRS`.
const CSS = `
.report{display:grid;gap:calc(var(--space)*1.5)}
.report>*{max-inline-size:44rem;margin:0}
.report form{display:grid;gap:calc(var(--space)*1.5)}
.report .field{display:grid;gap:.5rem;min-inline-size:0;margin:0;padding:0;border:0}
.report label,.report legend,.report dt{padding:0;font-weight:600}
.report legend{margin-block-end:.5rem}
.report .choice{display:flex;align-items:center;gap:.75rem;min-block-size:44px;font-weight:400}
.report .choice input{flex:none;inline-size:1.5rem;block-size:1.5rem;margin:0;accent-color:var(--link)}
.report textarea,.report input[type=email]{inline-size:100%;min-block-size:44px;padding:.625rem .75rem;
border:1px solid var(--line);border-radius:var(--radius);background:var(--page);color:var(--text);font:inherit}
.report textarea{min-block-size:10rem;resize:vertical}
.report .hint{color:var(--muted)}
.report .wrong{padding-inline-start:.75rem;border-inline-start:.25rem solid var(--ring);font-weight:600}
.report .notice{padding:1rem;border-inline-start:.375rem solid var(--ring);border-radius:var(--radius)}
.report .notice h2{font-size:1.25rem}
.report .notice ul{margin:0;padding-inline-start:1.5rem}
.report .notice li a{display:inline-flex;align-items:center;min-block-size:44px}
.report dl{display:grid;gap:var(--space)}
.report .typed{white-space:pre-wrap;unicode-bidi:plaintext}
.report .buttons{display:flex;flex-wrap:wrap;gap:var(--space)}
.report button{font:inherit;font-weight:600;cursor:pointer}
`.replaceAll('\n', '');

/**
 * The style stands in the page: the style sheet of a site that is not live lies behind its private
 * link, whose token nobody knows here. A live one takes its fonts from where its pages do.
 */
function styleOf({ doc, linked }: ReportView): string {
  const design = doc?.design ?? ({} as SiteDoc['design']);
  const css = siteCss(linked === null ? design : { ...design, font: 'system' });
  return css.replaceAll('url("fonts/', 'url("/_s/style/fonts/') + CSS;
}

/** The page with its content policy, which names the style by its hash. */
export function renderReportPage(view: ReportView): { html: string; policy: string } {
  const css = styleOf(view);
  const hash = createHash('sha256').update(css, 'utf8').digest('base64');
  return {
    html: `<!DOCTYPE html>${renderToStaticMarkup(<Page view={view} css={css} />)}`,
    policy: contentPolicy(['report'], {
      report: { directive: 'style-src', source: `'sha256-${hash}'` },
    }),
  };
}

const TITLES = {
  form: 'report.title',
  confirm: 'report.confirm',
  thanks: 'report.thanks',
} as const satisfies Record<ReportState['kind'], Key>;

function Page({ view, css }: { view: ReportView; css: string }): ReactElement {
  const { state, host, doc, back } = view;
  // The page is ours: in a language without a catalog all of it is English, and says so.
  const title = siteText(TITLES[state.kind], view.language);
  const language = title.lang ?? view.language;
  const t = (key: Key, values?: Record<string, string>) => siteText(key, language, values).text;
  const name = doc?.name || host;
  const heading = hasErrors(state) ? `${t('report.errors')}: ${title.text}` : title.text;
  return (
    <html lang={language} dir={dirOf(language)}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{`${heading} – ${name}`}</title>
        <meta name="robots" content="noindex" />
        <style>{css}</style>
      </head>
      <body>
        <header className="site-header">
          <div className="site-bar">
            {back === null ? (
              <span className="site-name">{name}</span>
            ) : (
              <a className="site-name" href={back}>
                {name}
              </a>
            )}
          </div>
        </header>
        <main id="main">
          <div className="part report">
            <h1>{title.text}</h1>
            <p>
              {t('report.site')} <bdi dir="ltr">{host}</bdi>
            </p>
            <State view={view} t={t} />
            {back !== null && (
              <p className="links">
                <a href={back}>{t('report.back')}</a>
              </p>
            )}
          </div>
        </main>
      </body>
    </html>
  );
}

type T = (key: Key, values?: Record<string, string>) => string;

const hasErrors = (state: ReportState): boolean =>
  state.kind === 'form' && Object.keys(state.errors ?? {}).length > 0;

function State({ view, t }: { view: ReportView; t: T }): ReactElement {
  const { state } = view;
  if (state.kind === 'thanks') return <p>{t('report.thanksText')}</p>;
  if (state.kind === 'confirm') return <Question view={view} state={state} t={t} />;
  return <Form view={view} state={state} t={t} />;
}

const NOTICES = {
  again: 'report.again',
  repeat: 'report.repeat',
  too_many: 'report.tooMany',
  unavailable: 'report.unavailable',
  refused: 'report.refused',
  too_large: 'report.tooLarge',
} as const satisfies Record<ReportNotice, Key>;

const Notice = ({ notice, t }: { notice: ReportNotice | undefined; t: T }): ReactNode =>
  notice !== undefined && (
    <p className="notice on-surface" role="alert">
      {t(NOTICES[notice])}
    </p>
  );

const Hidden = ({ name, value }: { name: string; value: string }) => (
  <input type="hidden" name={name} value={value} />
);

/** Where the door finds out what a sending belongs to. */
const Place = ({ place }: { place: TicketPlace }) => (
  <>
    <Hidden name={DOOR_FIELDS.version} value={place.versionId} />
    <Hidden name={DOOR_FIELDS.page} value={place.pageKey} />
    <Hidden name={DOOR_FIELDS.section} value={place.sectionId} />
  </>
);

type StateOf<K extends ReportState['kind']> = Extract<ReportState, { kind: K }>;

/** What was typed once more, with a button to send it and one to change it. */
function Question(props: { view: ReportView; state: StateOf<'confirm'>; t: T }): ReactElement {
  const { view, state, t } = props;
  const { typed, ticket, notice } = state;
  const action = reportAddress(view.language, view.linked);
  const reason = REPORT_REASONS.find((one) => one === typed.reason) ?? 'other';
  const again = (
    <>
      {view.place && <Place place={view.place} />}
      <Hidden name="reason" value={typed.reason} />
      <Hidden name="text" value={typed.text} />
      <Hidden name="email" value={typed.email} />
    </>
  );
  return (
    <>
      <Notice notice={notice} t={t} />
      {notice === undefined && <p>{t('report.confirmText')}</p>}
      <dl>
        <div>
          <dt>{t('report.reason')}</dt>
          <dd>{t(REASONS[reason])}</dd>
        </div>
        <div>
          <dt>{t('report.text')}</dt>
          <dd className="typed">{typed.text}</dd>
        </div>
        {typed.email !== '' && (
          <div>
            <dt>{t('report.emailGiven')}</dt>
            <dd className="typed">{typed.email}</dd>
          </div>
        )}
      </dl>
      <div className="buttons">
        <form method="post" action={action}>
          {again}
          <Hidden name={DOOR_FIELDS.ticket} value={ticket} />
          <Hidden name="step" value="send" />
          <button type="submit" className="action">
            {t('report.send')}
          </button>
        </form>
        <form method="post" action={action}>
          {again}
          <Hidden name="step" value="change" />
          <button type="submit" className="action action-quiet">
            {t('report.change')}
          </button>
        </form>
      </div>
    </>
  );
}

function Form(props: { view: ReportView; state: StateOf<'form'>; t: T }): ReactElement {
  const { view, state, t } = props;
  const { typed, errors = {}, notice } = state;
  const count = String([...typed.text].length);
  const wrong = {
    reason: errors.reason && t('report.reasonMissing'),
    text:
      errors.text &&
      t(errors.text === 'missing' ? 'report.textMissing' : 'report.textTooLong', { count }),
    email: errors.email && t('report.emailWrong'),
  };
  const fields = ['reason', 'text', 'email'] as const;
  const first = fields.find((field) => wrong[field] !== undefined);
  const target = { reason: 'reason-0', text: 'text', email: 'email' };
  /** What tells a screen reader about a field: its hint, and first what is wrong. */
  const told = (field: (typeof fields)[number], hint?: string) => {
    const ids = [...(wrong[field] ? [`${field}-wrong`] : []), ...(hint ? [hint] : [])];
    return ids.length === 0 ? {} : { 'aria-describedby': ids.join(' ') };
  };
  const invalid = (field: (typeof fields)[number]) =>
    wrong[field] === undefined ? {} : { 'aria-invalid': true as const };
  const Wrong = ({ field }: { field: (typeof fields)[number] }) =>
    wrong[field] !== undefined && (
      <p id={`${field}-wrong`} className="wrong">
        {wrong[field]}
      </p>
    );
  return (
    <>
      <Notice notice={notice} t={t} />
      {first !== undefined && (
        <div className="notice on-surface">
          <h2>{t('report.errors')}</h2>
          <ul>
            {fields.map(
              (field) =>
                wrong[field] !== undefined && (
                  <li key={field}>
                    <a href={`#${target[field]}`}>{wrong[field]}</a>
                  </li>
                ),
            )}
          </ul>
        </div>
      )}
      <p>{t('report.who')}</p>
      <form method="post" action={reportAddress(view.language, view.linked)} noValidate>
        {view.place && <Place place={view.place} />}
        {/* For programs that fill in every field: whoever fills this one is refused. */}
        <div hidden>
          <label htmlFor="more">{t('report.trap')}</label>
          <input id="more" name={DOOR_FIELDS.trap} tabIndex={-1} autoComplete="off" />
        </div>
        <fieldset className="field" {...told('reason')}>
          <legend>{t('report.reason')}</legend>
          <Wrong field="reason" />
          {REPORT_REASONS.map((reason, i) => (
            <label key={reason} className="choice">
              <input
                id={`reason-${i}`}
                type="radio"
                name="reason"
                value={reason}
                required
                defaultChecked={typed.reason === reason}
                // biome-ignore lint/a11y/noAutofocus: the first wrong field, and no script leads there
                autoFocus={i === 0 && first === 'reason'}
              />
              <span>{t(REASONS[reason])}</span>
            </label>
          ))}
        </fieldset>
        <div className="field">
          <label htmlFor="text">{t('report.text')}</label>
          <p id="text-hint" className="hint">
            {t('report.textHint')}
          </p>
          <Wrong field="text" />
          <textarea
            id="text"
            name="text"
            rows={8}
            dir="auto"
            required
            defaultValue={typed.text}
            // biome-ignore lint/a11y/noAutofocus: the first wrong field, and no script leads there
            autoFocus={first === 'text'}
            {...told('text', 'text-hint')}
            {...invalid('text')}
          />
        </div>
        <div className="field">
          <label htmlFor="email">{t('report.email')}</label>
          <p id="email-hint" className="hint">
            {t('report.emailHint')}
          </p>
          <Wrong field="email" />
          <input
            id="email"
            name="email"
            type="email"
            dir="ltr"
            autoComplete="email"
            defaultValue={typed.email}
            // biome-ignore lint/a11y/noAutofocus: the first wrong field, and no script leads there
            autoFocus={first === 'email'}
            {...told('email', 'email-hint')}
            {...invalid('email')}
          />
        </div>
        <div className="buttons">
          <button type="submit" className="action">
            {t('report.next')}
          </button>
        </div>
      </form>
    </>
  );
}
