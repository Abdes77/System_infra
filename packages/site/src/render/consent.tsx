// The question whether the visits of this browser may be kept (track TWS3; autobuild/SPEC.md Q45.302
// and "Contracts"), and the page of its own at `/_s/c`, which `renderConsentPage` (page.tsx) makes of
// `ConsentPageBody`. One markup for both, and no text in the script: what it says stands here, hidden.
//
// The question stands hidden in every page of a site that keeps visits, the same for everybody; only
// the script shows it. Nothing in it comes from the document, so no tenant can word it otherwise.
//
// What the script (`data-module="visits"`) finds: the heading `#visits-title`, which may take the
// focus; `[data-say]`, the sentences it shows; the link `#visits-link` in the footer; and the forms,
// whose fields are those of the contract, so that they can also be sent the ordinary way.
import type { ReactElement, ReactNode } from 'react';
import type { SiteTextKey } from '../text.ts';
import { ANSWER_SECTION, type Answer, standing } from '../words.ts';
import { CatalogText, type KitInput } from './kit.tsx';

/** What the door gave with a question of its own (`Confirm` of packages/server/src/sites/door). */
export interface DoorAsks {
  /**
   * `confirm`: show what was sent, with one button. `again`: other words came with a ticket that was
   * used, so the whole question once more.
   */
  why: 'confirm' | 'again';
  ticket: string;
  place: Place;
  /** The fields as they were sent: a stranger's. */
  body: Readonly<Record<string, readonly string[]>>;
}

/** Where a sending belongs; the door wants it in the form. */
interface Place {
  versionId: string;
  pageKey: string;
  sectionId: string;
}

export interface ConsentState {
  /**
   * What the two cookies of the browser say together, null without an answer. Whether it still holds
   * is worked out here.
   */
  answer: Answer | null;
  /** Today, `YYYYMMDD` in UTC. */
  today: string;
  /** The browser asks websites not to track its owner (`Sec-GPC`). */
  signal: boolean;
  /** What became of the answer just sent. */
  said?: 'saved' | 'later' | undefined;
  asks?: DoorAsks | undefined;
}

/** The fields of an answer, as they come back in the door's question: the same words, no other. */
const ANSWER_FIELDS = ['what', 'stats', 'ads', 'signal', 'language', 'fresh', 'from', 'ref'];

/** The address of `/_s/c`; in another language than the site's first one it says which. */
export function consentAddress({ base, site }: KitInput, language: string): string {
  const own = base.own('c');
  return language === site.languages[0] ? own : `${own}?language=${encodeURIComponent(language)}`;
}

const Hidden = ({ name, value }: { name: string; value: string }): ReactElement => (
  <input type="hidden" name={name} value={value} />
);

/** What the door reads of a form (`DOOR_FIELDS`), the empty trap among it: nobody sees that one. */
const DoorFields = ({ place, ticket }: { place: Place; ticket?: string | undefined }) => (
  <>
    {ticket !== undefined && <Hidden name="_ticket" value={ticket} />}
    {place.versionId !== '' && <Hidden name="_version" value={place.versionId} />}
    <Hidden name="_page" value={place.pageKey} />
    <Hidden name="_section" value={place.sectionId} />
    <input type="text" name="_more" hidden autoComplete="off" />
  </>
);

/** A button of the question. All have one look; only the words tell them apart. */
const Send = (props: { input: KitInput; what: string; name: SiteTextKey }): ReactElement => (
  <button type="submit" className="action" name="what" value={props.what}>
    <CatalogText input={props.input} name={props.name} />
  </button>
);

const Box = (props: { input: KitInput; field: string; name: SiteTextKey; ticked: boolean }) => (
  <label>
    <input type="checkbox" name={props.field} value="1" defaultChecked={props.ticked} />
    <span>
      <CatalogText input={props.input} name={props.name} />
    </span>
  </label>
);

/**
 * The question with its buttons. Where the site keeps nothing new (`visits` is not `on`) a yes is
 * refused by the server, so only the refusal is offered.
 *
 * Two forms: the Enter key in a box presses the first button of its form, and that must be the
 * button of the boxes, never "Accept".
 */
export function ConsentForm(props: {
  input: KitInput;
  /** The answer that holds, which ticks the boxes; only what somebody said, never "not asked". */
  answer: Answer | null;
  /** The key of the page with the privacy text. */
  privacy?: string | null;
  /** The key of the page an answer belongs to, when it is not the one shown. */
  pageKey?: string | undefined;
  ticket?: string | undefined;
}): ReactElement {
  const { input, answer, privacy = null, pageKey = input.page.key, ticket } = props;
  const { base, language } = input;
  const place = { versionId: base.version ?? '', pageKey, sectionId: ANSWER_SECTION };
  const said = answer?.basis === 'yes' || answer?.basis === 'over' ? answer.what : 'none';
  const form = (children: ReactNode) => (
    <form method="post" action={base.own('c')}>
      {children}
      <Hidden name="language" value={language} />
      <DoorFields place={place} ticket={ticket} />
    </form>
  );
  const refuse = <Send input={input} what="none" name="visits.refuse" />;
  const text = (name: SiteTextKey) => (
    <p>
      <CatalogText input={input} name={name} />
    </p>
  );
  if (base.visits !== 'on') {
    return (
      <div className="visits-form">
        {text('visits.closed')}
        <div className="visits-buttons">{form(refuse)}</div>
      </div>
    );
  }
  return (
    <div className="visits-form">
      {text('visits.stats')}
      {text('visits.ads')}
      <p>
        <CatalogText input={input} name="visits.time" />{' '}
        <CatalogText input={input} name="visits.change" />
        {privacy !== null && (
          <>
            {' '}
            <a href={base.page(privacy, language)}>
              <CatalogText input={input} name="visits.more" />
            </a>
          </>
        )}
      </p>
      <div className="visits-buttons">
        {form(
          <>
            <Send input={input} what="all" name="visits.accept" />
            {refuse}
          </>,
        )}
        <details>
          <summary className="action">
            <CatalogText input={input} name="visits.choose" />
          </summary>
          <div className="visits-choice">
            {form(
              <>
                <Box input={input} field="stats" name="visits.boxStats" ticked={said !== 'none'} />
                <Box input={input} field="ads" name="visits.boxAds" ticked={said === 'all'} />
                <Send input={input} what="chosen" name="visits.save" />
              </>,
            )}
          </div>
        </details>
      </div>
    </div>
  );
}

/** The question as it stands in a page, hidden, for the script to show. */
export function Question(props: { input: KitInput; privacy: string | null }): ReactElement {
  const { input, privacy } = props;
  const say = (what: string, name: SiteTextKey) => (
    <p hidden data-say={what}>
      <CatalogText input={input} name={name} />
    </p>
  );
  return (
    <section
      className="visits on-surface"
      hidden
      data-module="visits"
      // biome-ignore lint/a11y/noRedundantRoles: named by the contract, also for older readers
      role="region"
      aria-labelledby="visits-title"
    >
      <h2 id="visits-title" tabIndex={-1}>
        <CatalogText input={input} name="visits.title" />
      </h2>
      {say('signal', 'visits.signal')}
      <ConsentForm input={input} answer={null} privacy={privacy} />
      <div role="status">
        {say('saving', 'visits.saving')}
        {say('saved', 'visits.saved')}
        {say('later', 'visits.later')}
      </div>
    </section>
  );
}

/**
 * The sentences on the present answer. That of the signal offers a yes, so it stands only where one
 * can be given (`open`).
 */
function presentOf({ answer, today, signal }: ConsentState, open: boolean): SiteTextKey[] {
  const signalled: SiteTextKey[] = signal && open ? ['visits.signal'] : [];
  if (answer?.what === 'none') return ['visits.nowNone', ...signalled];
  if (answer === null || standing(answer, today, signal) !== 'track') {
    return signal ? signalled : ['visits.nowOpen'];
  }
  if (answer.basis === 'unasked') return ['visits.nowUnasked'];
  const allowed = answer.what === 'all' ? 'visits.nowAll' : 'visits.nowStats';
  return signal ? [allowed, 'visits.nowOver'] : [allowed];
}

/** What was sent, in the words of the buttons. Advertising without statistics counts as neither. */
function sentWords(body: DoorAsks['body']): SiteTextKey | null {
  const only = (name: string) => (body[name]?.length === 1 ? body[name][0] : undefined);
  const what = only('what');
  if (what === 'all') return 'visits.accept';
  if (what === 'none') return 'visits.refuse';
  if (what !== 'chosen') return null;
  if (only('stats') !== '1') return 'visits.refuse';
  return only('ads') === '1' ? 'visits.accept' : 'visits.boxStats';
}

/**
 * The page `/_s/c` below its title. `pageKey`: the page of the document an answer belongs to. The
 * script (`data-module="answers"`) adds the signal only it can see to the forms; they work without it.
 */
export function ConsentPageBody(
  props: ConsentState & { input: KitInput; privacy: string | null; pageKey: string },
): ReactElement {
  const { input, privacy, pageKey, answer, today, signal, said, asks } = props;
  const text = (name: SiteTextKey, values?: Readonly<Record<string, ReactNode>>) => (
    <p key={name}>
      <CatalogText input={input} name={name} {...(values ? { values } : {})} />
    </p>
  );
  const sent = asks?.why === 'confirm' ? sentWords(asks.body) : null;
  if (asks && sent !== null) {
    const fields = ANSWER_FIELDS.flatMap((name) =>
      (asks.body[name] ?? []).map((value, at) => (
        <Hidden key={`${name}-${at}`} name={name} value={value} />
      )),
    );
    return (
      <div className="part visits-page" data-module="answers">
        {text('visits.confirm', {
          answer: (
            <strong>
              <CatalogText input={input} name={sent} />
            </strong>
          ),
        })}
        <form method="post" action={input.base.own('c')}>
          {fields}
          <DoorFields place={asks.place} ticket={asks.ticket} />
          <button type="submit" className="action">
            <CatalogText input={input} name="visits.confirmed" />
          </button>
        </form>
        <p>
          <a href={consentAddress(input, input.language)}>
            <CatalogText input={input} name="visits.other" />
          </a>
        </p>
      </div>
    );
  }
  const holds = answer !== null && standing(answer, today, signal) === 'track';
  return (
    <div className="part visits-page" data-module="answers">
      {said === 'saved' && text('visits.saved')}
      {said === 'later' && text('visits.later')}
      {asks?.why === 'again' && text('visits.again')}
      {presentOf(props, input.base.visits === 'on').map((name) => text(name))}
      <ConsentForm
        input={input}
        answer={holds ? answer : null}
        privacy={privacy}
        pageKey={pageKey}
        ticket={asks?.ticket}
      />
    </div>
  );
}
