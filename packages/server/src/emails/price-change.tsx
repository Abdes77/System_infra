// The mail about another price of its plan for one company (Q42.304, track TOF3), sent by the job
// `billing.price-notice` before anything changes at Stripe. Texts come from the catalog namespace `priceMail`.
// It says the price per user now and the new one, what that comes to for the users of now, the tax in the
// words of the signup, and from when it is charged:
//   `next_bill`   one that is not higher: from the next bill on
//   `later`       a higher one: from the first billing period that begins on or after a day (UTC)
//   `buy`         a company without a subscription: from the day it buys
//   `back`        a price it was told of does not come; the price that holds
// Why staff gave it is theirs, and is never in it. Amounts are in the minor units of their currency and are
// shown with its own decimals.
import { formatMoney } from '@erp/print/format';
import { Button, Text } from 'react-email';
import { EmailLayout, mutedStyle, textStyle } from './layout.tsx';
import { emailText } from './text.ts';

export type PriceChangeMailKind = 'next_bill' | 'later' | 'buy' | 'back';

/** A price per user. */
export interface MailPrice {
  amountMinor: number;
  /** Three letters. */
  currency: string;
  interval: 'month' | 'year';
  tax: 'exclusive' | 'inclusive' | 'unspecified';
}

export interface PriceChangeEmailProps {
  kind: PriceChangeMailKind;
  /** The workspace's name. */
  workspace: string;
  /** The billing page on the workspace's host; null when the mail goes without a link. */
  link: string | null;
  /** The price now; null when it cannot be said. Of `back` the one that holds. */
  now: MailPrice | null;
  /** The new one; null for `back` alone. */
  next: MailPrice | null;
  /** The users it pays for now; null: not said. */
  users: number | null;
  /** `later`: the day. */
  from: Date | null;
  /** When it was told of another price that does not come; of `back` the one it is about. Absent: not said. */
  replaces?: Date | null;
  lang?: string;
  dir?: 'ltr' | 'rtl';
}

const button = {
  backgroundColor: '#111827',
  borderRadius: '6px',
  color: '#ffffff',
  display: 'inline-block',
  fontSize: '15px',
  margin: '16px 0',
  padding: '12px 20px',
  textDecoration: 'none',
};

/** `2026-12-08`: a UTC day, as every time in the product. */
const dayText = (at: Date): string => at.toISOString().slice(0, 10);

const amountText = (price: MailPrice, lang: string, times = 1): string =>
  formatMoney({ amount: price.amountMinor * times, currency: price.currency.toUpperCase() }, lang);

/** "€9.00 per user and month". */
function perUser(price: MailPrice, lang: string): string {
  const amount = amountText(price, lang);
  return price.interval === 'year'
    ? emailText('priceMail.userYear', lang, { amount })
    : emailText('priceMail.userMonth', lang, { amount });
}

/** What the new price comes to for the users of now; the form of the text is the language's for that number. */
function usersText(price: MailPrice, users: number, lang: string): string {
  const amount = amountText(price, lang, users);
  const total =
    price.interval === 'year'
      ? emailText('priceMail.perYear', lang, { amount })
      : emailText('priceMail.perMonth', lang, { amount });
  const values = { count: users, total };
  switch (new Intl.PluralRules(lang).select(users)) {
    case 'zero':
      return emailText('priceMail.users_zero', lang, values);
    case 'one':
      return emailText('priceMail.users_one', lang, values);
    case 'two':
      return emailText('priceMail.users_two', lang, values);
    case 'few':
      return emailText('priceMail.users_few', lang, values);
    case 'many':
      return emailText('priceMail.users_many', lang, values);
    default:
      return emailText('priceMail.users_other', lang, values);
  }
}

/** The price now, with its tax where the new one treats it otherwise. */
function nowText({ now, next }: PriceChangeEmailProps, lang: string): string | null {
  if (!now) return null;
  const price = perUser(now, lang);
  return now.tax === 'inclusive' && next?.tax !== 'inclusive'
    ? emailText('priceMail.nowWithTax', lang, { price })
    : emailText('priceMail.now', lang, { price });
}

function whenText({ kind, from }: PriceChangeEmailProps, lang: string): string | null {
  if (kind === 'next_bill') return emailText('priceMail.fromNextBill', lang);
  if (kind === 'buy') return emailText('priceMail.fromBuying', lang);
  return kind === 'later' && from
    ? emailText('priceMail.fromDay', lang, { date: dayText(from) })
    : null;
}

/** The sentences of the mail, in their order. */
function sentencesOf(props: PriceChangeEmailProps): string[] {
  const lang = props.lang ?? 'en';
  const { kind, now, next, users, replaces, workspace } = props;
  const told = replaces ? dayText(replaces) : null;
  const said =
    kind === 'back'
      ? [
          told && emailText('priceMail.toldBefore', lang, { date: told }),
          emailText('priceMail.notComing', lang),
          now
            ? emailText('priceMail.holds', lang, { price: perUser(now, lang) })
            : emailText('priceMail.seePage', lang),
        ]
      : [
          kind === 'buy'
            ? emailText('priceMail.introBuy', lang, { workspace })
            : emailText('priceMail.intro', lang, { workspace }),
          nowText(props, lang),
          next && emailText('priceMail.next', lang, { price: perUser(next, lang) }),
          next && users !== null && usersText(next, users, lang),
          next && next.tax === 'inclusive'
            ? emailText('priceMail.taxIncluded', lang)
            : emailText('priceMail.taxAdded', lang),
          whenText(props, lang),
          told && emailText('priceMail.replaces', lang, { date: told }),
        ];
  return said.filter((text): text is string => Boolean(text));
}

export function PriceChangeEmail(props: PriceChangeEmailProps) {
  const { link, workspace, lang = 'en', dir = 'ltr' } = props;
  const back = props.kind === 'back';
  return (
    <EmailLayout
      lang={lang}
      dir={dir}
      preview={
        back
          ? emailText('priceMail.previewBack', lang, { workspace })
          : emailText('priceMail.preview', lang, { workspace })
      }
      heading={
        back ? emailText('priceMail.headingBack', lang) : emailText('priceMail.heading', lang)
      }
    >
      {sentencesOf(props).map((text) => (
        <Text key={text} style={textStyle}>
          {text}
        </Text>
      ))}
      {link ? (
        <Button href={link} style={button}>
          {emailText('priceMail.button', lang)}
        </Button>
      ) : null}
      <Text style={mutedStyle}>
        {link
          ? emailText('priceMail.linkHint', lang, { link })
          : emailText('priceMail.noLink', lang, { workspace })}
      </Text>
      <Text style={mutedStyle}>{emailText('priceMail.note', lang, { workspace })}</Text>
    </EmailLayout>
  );
}

export function priceChangeSubject({
  kind,
  workspace,
  lang = 'en',
}: PriceChangeEmailProps): string {
  return kind === 'back'
    ? emailText('priceMail.subjectBack', lang, { workspace })
    : emailText('priceMail.subject', lang, { workspace });
}
