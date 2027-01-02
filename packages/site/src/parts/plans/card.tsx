// One plan, and what signup says of it (`offer-terms.tsx` of the client app): the same cases are told
// apart and the same is said, so that nobody reads other terms there than here.
import { currencyDigits } from '@erp/money';
import type { ReactElement, ReactNode } from 'react';
import type { Text } from '../../doc.ts';
import { isBlank } from '../../limits.ts';
import { CatalogText, type KitInput, marks, shownText, T } from '../../render/kit.tsx';
import { type SiteTextKey, siteText } from '../../text.ts';
import type { PlanCard } from './current.ts';

type Price = NonNullable<PlanCard['price']>;
type Offer = NonNullable<PlanCard['offer']>;
type Input = KitInput & { sectionId: string };

/** The exact amount, in the digits of our own list: those `Intl` knows can be others. */
function moneyOf({ amount, currency }: Price, language: string): string {
  const digits = currencyDigits(currency);
  const minor = String(amount).padStart(digits + 1, '0');
  const at = minor.length - digits;
  // As a string: divided, a large amount would be rounded.
  const major = digits === 0 ? minor : `${minor.slice(0, at)}.${minor.slice(at)}`;
  return new Intl.NumberFormat(language, {
    style: 'currency',
    currency: currency.toUpperCase(),
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(major as Intl.StringNumericLiteral);
}

/** The language a sentence of ours is in: English where the catalog lacks that of the page. */
const languageOf = (input: KitInput, name: SiteTextKey): string =>
  siteText(name, input.language).lang ?? input.language;

/** A number in a sentence of ours, in the language that sentence is in. */
function numberIn(
  input: KitInput,
  name: SiteTextKey,
  value: number,
  options?: Intl.NumberFormatOptions,
): string {
  return new Intl.NumberFormat(languageOf(input, name), options).format(value);
}

/** `14 days`, with the plural of the language. */
const DAYS = { style: 'unit', unit: 'day', unitDisplay: 'long' } as const;

/**
 * Words of staff: in the language of the page, else in its first part, else in English. They know
 * nothing of the languages of the site, so its default language is not asked (`T` does that).
 * `around`: the language of the sentence they stand in, when it is not that of the page.
 */
function staffWords(
  input: KitInput,
  text: Text | null,
  around: string = input.language,
): ReactElement | null {
  const { language } = input;
  for (const one of [language, language.split('-')[0] ?? '', 'en']) {
    const words = text?.[one] ?? '';
    if (!isBlank(words)) {
      return <span {...marks({ ...input, language: around }, one)}>{words}</span>;
    }
  }
  return null;
}

/**
 * The way to signup, to an address the server made; without one the label alone, as `Action` shows
 * it. `about`: the ids of what tells it from the links of the other plans.
 */
export function SignupLink(props: {
  input: KitInput;
  label: Text;
  href: string | null;
  named?: { id: string; about: string };
}): ReactNode {
  const { input, label, href, named } = props;
  if (shownText(input, label) === null) return null;
  const words = <T input={input} text={label} />;
  return (
    <p className="start">
      {href === null ? (
        <span>{words}</span>
      ) : (
        <a
          className="action"
          href={href}
          {...(named ? { id: named.id, 'aria-labelledby': `${named.id} ${named.about}` } : {})}
        >
          {words}
        </a>
      )}
    </p>
  );
}

function OfferFacts({ input, offer }: { input: KitInput; offer: Offer }): ReactElement {
  const say = (name: SiteTextKey, values?: Record<string, ReactNode>) => (
    <li key={name}>
      <CatalogText input={input} name={name} {...(values ? { values } : {})} />
    </li>
  );
  const most = (name: 'plans.users' | 'plans.records', count: number | null) =>
    count !== null && say(name, { count: numberIn(input, name, count) });
  return (
    <ul className="facts">
      {offer.days === null
        ? say('plans.noEnd')
        : say('plans.freeFor', { days: numberIn(input, 'plans.freeFor', offer.days, DAYS) })}
      {say(offer.cardRequired ? 'plans.cardNeeded' : 'plans.cardNotNeeded')}
      {most('plans.users', offer.seats)}
      {most('plans.records', offer.records)}
      {offer.someKinds && say('plans.someKinds')}
      {offer.leavesOut && say('plans.leavesOut')}
    </ul>
  );
}

/** What follows the offer; `next_offer` without a title in words is a rule we cannot describe. */
function After(props: {
  input: KitInput;
  offer: Offer;
  after: NonNullable<PlanCard['after']>;
}): ReactElement {
  const { input, offer, after } = props;
  const title = staffWords(input, after.title, languageOf(input, 'plans.afterNext'));
  if (after.kind === 'next_offer' && title !== null) {
    return <CatalogText input={input} name="plans.afterNext" values={{ title }} />;
  }
  if (after.kind === 'read_only') return <CatalogText input={input} name="plans.afterReadOnly" />;
  if (after.kind === 'charged') {
    const name = offer.days === null ? 'plans.charged' : 'plans.afterCharged';
    return <CatalogText input={input} name={name} />;
  }
  return <CatalogText input={input} name="plans.afterOther" />;
}

export function Plan(props: {
  input: Input;
  card: PlanCard;
  at: number;
  look: string;
  label: Text;
}): ReactElement {
  const { input, card, at, look, label } = props;
  const { price, offer, after, seller } = card;
  const id = `plan-${input.sectionId}-${at}`;
  const description = staffWords(input, card.description);
  const title = offer && staffWords(input, offer.title);
  const text = offer && staffWords(input, offer.description);
  // No end and no card: nothing is charged and nothing follows, so a price is that of a later choice.
  const endless = offer !== null && offer.days === null && !offer.cardRequired;
  // Without a price nothing is said of what is charged.
  const charged = offer !== null && (offer.cardRequired || after?.kind === 'charged');
  const follows = offer !== null && after !== null && !endless && !(price === null && charged);
  const seats = numberIn(input, 'plans.seats', card.seats);
  return (
    <li className={look}>
      <div className="about">
        <h3 id={id}>
          <bdi>{isBlank(card.name) ? card.key : card.name}</bdi>
        </h3>
        {description && <p>{description}</p>}
        {title && <h4 id={`${id}-offer`}>{title}</h4>}
        {text && <p>{text}</p>}
        {offer && <OfferFacts input={input} offer={offer} />}
      </div>
      <div className="terms">
        {price === null ? (
          <p>
            <CatalogText input={input} name="plans.priceAtSignup" />
          </p>
        ) : (
          <>
            {endless && (
              <p>
                <CatalogText input={input} name="plans.priceLater" />
              </p>
            )}
            <p className="price">
              <span className="amount">{moneyOf(price, input.language)}</span>{' '}
              <CatalogText
                input={input}
                name={price.interval === 'year' ? 'plans.perYear' : 'plans.perMonth'}
              />
            </p>
            <p className="fine">
              <CatalogText
                input={input}
                name={price.tax === 'inclusive' ? 'plans.taxIncluded' : 'plans.taxAdded'}
              />
            </p>
            {offer === null && (
              <p>
                <CatalogText input={input} name="plans.noFreeDays" />
              </p>
            )}
          </>
        )}
        {card.seats > 1 && (
          <p className="fine">
            <CatalogText input={input} name="plans.seats" values={{ count: seats }} />
          </p>
        )}
        {follows && (
          <p className="fine">
            <After input={input} offer={offer} after={after} />
          </p>
        )}
        {seller !== null && !isBlank(seller) && (
          <p className="fine">
            <CatalogText
              input={input}
              name="plans.seller"
              values={{ seller: <bdi>{seller}</bdi> }}
            />
          </p>
        )}
        <SignupLink
          input={input}
          label={label}
          href={input.base.signup(card.link)}
          named={{ id: `${id}-start`, about: title ? `${id} ${id}-offer` : id }}
        />
      </div>
    </li>
  );
}
